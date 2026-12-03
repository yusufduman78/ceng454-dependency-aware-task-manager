# Database

Keep the PostgreSQL schema, integrity constraints, and reporting SQL here. Document the predefined view and index statements used by administrators and the pgAudit configuration steps.

Parameterized SQL used by a specific API operation can live with its psycopg code in the backend.

## Review fixture

The [two-project fixture](examples/two-project-fixture.sql) illustrates the [draft relational model](../docs/relational-model.md). It inserts one project owned by a regular user, one owned by an admin, and three assigned tasks. In the first project, the API task waits for the schema task. The seed accounts are SQL examples with placeholder password hashes.

Run these commands from the repository root with the PostgreSQL command-line tools and a local server. Use a new database because the prototype schema resets existing project tables.

```sh
git fetch origin refs/pull/14/head
createdb ceng454_fixture
git show 37005d0585013cd090a8614f5e8712bb1e849308:database/schema.sql | psql -X -v ON_ERROR_STOP=1 -d ceng454_fixture
psql -X -v ON_ERROR_STOP=1 -d ceng454_fixture -f database/examples/two-project-fixture.sql
```

The result lists three tasks. The `Implement API` row shows `Design schema` in `waits_for`. The script captures generated IDs with `RETURNING` and `\gset` and checks any deferred constraints before printing the result. It rolls back the sample rows, so a second run works with new IDs. PostgreSQL identity sequences can still advance. The fixture shows the stored role values. The prototype's API tests cover authorization.

Local runs on PostgreSQL 16.16 and 18.6 produced the same three results and left no sample rows after rollback. These runs used the pinned prototype schema on native PostgreSQL servers. Verify the agreed schema and fixture in the course Docker setup as part of #5.
