# Dependency-Aware Project and Task Management System

A web application for the CENG454 Database Applications course. Teams will create projects, assign tasks, set priorities and deadlines, and define task prerequisites. The application will prevent circular dependencies, show tasks blocked by incomplete prerequisites, and report the downstream impact of delays.

**Stage** — Early development. The repository contains the project scope and a scaffold for the database, API, and web interface.

## Technology

- PostgreSQL for relational data and pgAudit for logging selected database operations.
- Python, FastAPI, and psycopg for the API. The team will write SQL by hand and pass query parameters through psycopg.
- React, JavaScript, HTML, CSS, and Bootstrap for the web interface.

## Project layout

| Directory | Contents |
| --- | --- |
| [`database/`](database/) | PostgreSQL schema, reporting SQL, and pgAudit configuration |
| [`backend/`](backend/) | FastAPI endpoints, database access, and transaction handling |
| [`frontend/`](frontend/) | Task board, dependency views, reports, and administration |
| [`research/`](research/) | Research notes and references |
| [`docs/`](docs/) | [Project scope](docs/project-scope.md), design decisions, and course report |

## Development plan

- [ ] Design the ER diagram and relational schema.
- [ ] Implement the [two application roles and project access rules](docs/project-scope.md#role-based-access-control) in FastAPI.
- [ ] Build SQL statements and API endpoints for projects, tasks, memberships, and dependencies.
- [ ] Implement cycle detection, blocked-task queries, and delay-impact analysis.
- [ ] Build the task board, reports, and administration interface.
- [ ] Verify task change history, pgAudit logging, and administrative DDL operations.
- [ ] Complete integration, document setup, and prepare the course report.

## Contributing

Start with an issue, work on a branch, and open a focused PR. One teammate with write access reviews the change before it goes into `main`. The full workflow is in [CONTRIBUTING.md](CONTRIBUTING.md).
