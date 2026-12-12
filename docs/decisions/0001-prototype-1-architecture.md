# Prototype 1 architecture

- Status — Accepted
- Date — 2026-12-01
- Issue — #14, integrated under #13
- Participants — Ahmet Emir Coşkun (@ahmetemircoskun), İshak Bedir Yorgancı, Yusuf Duman (@yusufduman78)

## Context and options

Prototype 1 needs a working database, API, and interface that the whole team can run on their own machines. The open choices were how to run PostgreSQL with pgAudit, how to authenticate users, and where to enforce dependency rules.

- **Database setup.** A local PostgreSQL install needs pgAudit compiled or packaged for each OS. A Docker image based on `postgres:16` can install the `postgresql-16-pgaudit` package once for everyone.
- **Authentication.** JWTs need a signing secret and a third-party library. Random session tokens stored in a table keep sign-out and role changes immediate and use only the standard library and SQL.
- **Dependency rules.** Cycle checks can live only in the API, only in a trigger, or in both.

## Decision and rationale

- PostgreSQL 16 with pgAudit runs in Docker (`docker compose up -d`), on port 5433 so it does not clash with a local PostgreSQL.
- Sessions are 64-character random tokens in `auth_session`; passwords are hashed with PBKDF2-SHA256 (`hashlib`).
- The API checks for cycles with a recursive query so it can show the cycle to the user, and locks the project row while doing so. A `BEFORE INSERT OR UPDATE` trigger runs the same check in the database.
- Task history is written by the API in the same transaction as the change, so it records who made the change.

## Consequences and follow-up

- Team members need Docker Desktop. The API can also point at any PostgreSQL 16 with pgAudit through `DATABASE_URL`.
- The delay-impact analysis assumes each task's deadline was achievable before the delay and propagates the delay along the longest dependency chain using task estimates.
- Recursive SQL with `UNION` finds the affected part of the graph; longest-path results (delay impact, critical path) and the shortest cycle path are computed over that subgraph in Python. Enumerating every path in SQL was exponential on dense graphs.
- Status changes follow the dependencies: blocked tasks cannot start, started tasks cannot gain unfinished prerequisites, and finished tasks cannot be reopened while dependents are under way.
- The API serves the production build of the interface, so the finished product runs as one server next to the database.
- Follow-up, done: the ER diagram is in [relational-model.md](../relational-model.md), and the predefined views and indexes were reviewed and integrated under #13.
