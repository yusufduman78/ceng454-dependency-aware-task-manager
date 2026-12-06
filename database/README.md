# Database

[schema.sql](schema.sql) creates the six tables in the [relational model draft](../docs/relational-model.md). It adapts Ahmet's [prototype DDL](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/commit/d8f92970d7b45476103a9fb4cb87345ff57e5b20) and includes the archive timestamp used in [#17](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/17).

The task dependency table enforces unique, same-project links between distinct tasks. Cycle handling is tracked in [#8](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/8). The choice of how to enforce project owner membership is documented in the relational model draft. Authentication session storage belongs to [#6](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/issues/6).

## Initialize and review

Run from the repository root with the PostgreSQL command-line tools and a local PostgreSQL 16 server. Create a separate, empty database for the SQL exercises. The prototype backend uses its own database and schema while the authentication work is open.

```sh
createdb ceng454_fixture
psql -X -v ON_ERROR_STOP=1 --single-transaction -d ceng454_fixture -f database/schema.sql
psql -X -v ON_ERROR_STOP=1 -d ceng454_fixture -f database/examples/two-project-fixture.sql
```

The initializer creates all objects in one transaction. On an initialized database it stops at the first existing object and preserves the data.

The [two-project fixture](examples/two-project-fixture.sql) creates one project owned by a regular user and another owned by an admin. It prints three assigned tasks. The `Implement API` row shows `Design schema` in `waits_for`. The fixture captures generated IDs with `RETURNING` and `\gset` and rolls back its sample rows after printing. PostgreSQL identity sequences can still advance. The sample accounts have placeholder password hashes.

On PostgreSQL 16.16, the initializer and fixture ran successfully. Local checks also covered rejected invalid roles, duplicate memberships and dependency links, cross-project assignments and dependencies, and self-dependencies. Reapplying the initializer preserved the existing rows.
