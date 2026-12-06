#!/usr/bin/env bash
# Upgrade databases created by earlier versions and compare them with a fresh one.
#
# Run from the repository root while `docker compose up` is running. The script
# needs the full Git history, and it creates and drops databases named upgrade_*.
set -euo pipefail
export MSYS_NO_PATHCONV=1 # keep container paths intact in Git Bash on Windows

# name, commit, and the schema files a database of that version was created from
SOURCES=(
  "prototype 37005d0585013cd090a8614f5e8712bb1e849308 database/schema.sql"
  "archive ce09637cab23e3d29cae47d636a0473787c18365 database/schema.sql"
  "staged bd760e1c4729bb13070827598f8c8f38464212b5 database/schema.sql database/auth-schema.sql"
)
WORK=$(mktemp -d)
DATABASES=(upgrade_fresh)

run_psql() {
  local user=$1 database=$2
  shift 2
  docker compose exec -T -e PGOPTIONS='-c client_min_messages=warning' db \
    psql -X -q -v ON_ERROR_STOP=1 -U "$user" -d "$database" "$@"
}

recreate() {
  run_psql dtm_bootstrap dtm -c "DROP DATABASE IF EXISTS $1" -c "CREATE DATABASE $1 OWNER dtm"
}

cleanup() {
  for database in "${DATABASES[@]}"; do
    run_psql dtm_bootstrap dtm -c "DROP DATABASE IF EXISTS $database" || true
  done
  rm -rf "$WORK"
}
trap cleanup EXIT

# One sorted line per column, constraint, index, trigger, and function.
describe() {
  run_psql dtm "$1" -At -F ' | ' <<'SQL' | LC_ALL=C sort
SELECT 'column', table_name::text, column_name::text, data_type::text,
       is_nullable::text, coalesce(column_default::text, '')
FROM information_schema.columns WHERE table_schema = 'public'
UNION ALL
SELECT 'constraint', conrelid::regclass::text, conname::text, pg_get_constraintdef(oid), '', ''
FROM pg_constraint WHERE connamespace = 'public'::regnamespace
UNION ALL
SELECT 'index', tablename::text, indexname::text, indexdef, '', ''
FROM pg_indexes WHERE schemaname = 'public'
UNION ALL
SELECT 'trigger', tgrelid::regclass::text, tgname::text, pg_get_triggerdef(oid), '', ''
FROM pg_trigger WHERE NOT tgisinternal
UNION ALL
-- Ignore line endings, which depend on how Git checked out the SQL files.
SELECT 'function', proname::text, md5(replace(pg_get_functiondef(oid), E'\r', '')), '', '', ''
FROM pg_proc WHERE pronamespace = 'public'::regnamespace
SQL
}

# Rows an old version could hold: an owner without a membership row, a link,
# history, and a session stored the way that version stored it.
LEGACY_ROWS=$(cat <<'SQL'
INSERT INTO app_user (username, full_name, password_hash)
VALUES ('owner_one', 'Owner One', 'x'), ('member_two', 'Member Two', 'x');
INSERT INTO project (name, owner_id) VALUES ('Legacy', 1);
INSERT INTO project_member (project_id, user_id) VALUES (1, 2);
INSERT INTO task (project_id, title) VALUES (1, 'Schema'), (1, 'API');
INSERT INTO task_dependency (project_id, task_id, depends_on_task_id) VALUES (1, 2, 1);
INSERT INTO task_history (task_id, change_type) VALUES (1, 'created');
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_name = 'auth_session' AND column_name = 'token') THEN
        INSERT INTO auth_session (token, user_id, expires_at)
        VALUES (repeat('ab', 32), 1, now() + interval '1 hour');
    ELSE
        INSERT INTO auth_session (token_digest, user_id, expires_at)
        VALUES (sha256(convert_to(repeat('ab', 32), 'UTF8')), 1, now() + interval '1 hour');
    END IF;
END;
$$;
SQL
)

DATA_CHECKS=$(cat <<'SQL'
DO $$
BEGIN
    ASSERT (SELECT count(*) FROM task_history) = 1, 'task history was not kept';
    ASSERT (SELECT count(*) FROM task_dependency) = 1, 'the dependency link was not kept';
    ASSERT (SELECT count(*) FROM project_member) = 2, 'memberships were not kept';
    ASSERT NOT EXISTS (
        SELECT 1 FROM project p
        WHERE NOT EXISTS (SELECT 1 FROM project_member m
                          WHERE m.project_id = p.project_id AND m.user_id = p.owner_id)
    ), 'a project owner is not a member';
    ASSERT (SELECT token_digest = sha256(convert_to(repeat('ab', 32), 'UTF8')) FROM auth_session),
        'the stored session no longer matches its token';
END;
$$;
SQL
)

# cp would nest the copy inside a directory left by an earlier run.
docker compose exec -T db rm -rf /tmp/upgrade-check
docker compose cp database db:/tmp/upgrade-check > /dev/null

recreate upgrade_fresh
cat database/schema.sql database/auth-schema.sql database/workflow-schema.sql \
  | run_psql dtm upgrade_fresh --single-transaction
describe upgrade_fresh > "$WORK/fresh"

status=0
for source in "${SOURCES[@]}"; do
  read -r name commit files <<< "$source"
  database="upgrade_$name"
  DATABASES+=("$database")
  recreate "$database"
  for file in $files; do git show "$commit:$file"; done | run_psql dtm "$database" --single-transaction
  run_psql dtm "$database" <<< "$LEGACY_ROWS"
  for _ in 1 2; do
    run_psql dtm "$database" -f /tmp/upgrade-check/migrations/002-integrate-prototype.sql > /dev/null
  done
  run_psql dtm "$database" <<< "$DATA_CHECKS"

  describe "$database" > "$WORK/$name"
  missing=$(LC_ALL=C comm -23 "$WORK/fresh" "$WORK/$name")
  extra=$(LC_ALL=C comm -13 "$WORK/fresh" "$WORK/$name")
  if [ -n "$missing" ]; then
    echo "$name (${commit:0:7}): the upgraded schema lacks objects of a fresh schema:"
    echo "$missing"
    status=1
  else
    echo "$name (${commit:0:7}): upgraded twice, data kept, schema matches a fresh database"
  fi
  if [ -n "$extra" ]; then
    echo "  left from the old schema:"
    echo "$extra" | sed 's/^/    /'
  fi
done
exit $status
