# Dependency-Aware Project and Task Management System

A web application for the CENG454 Database Applications course (Fall 2026–2027). Teams create projects, assign tasks, set priorities and deadlines, and define task prerequisites. The application prevents circular dependencies, shows tasks blocked by incomplete prerequisites, and reports the downstream impact of delays.

**Team** — Ahmet Emir Coşkun, İshak Bedir Yorgancı, Yusuf Duman

**Course deliverables** — [Relational model](docs/relational-model.md), [course report](docs/course-report.md), and [demo walkthrough](docs/demo.md).

## Technology

- PostgreSQL 16 for relational data and pgAudit for logging selected database operations. The database runs in Docker.
- Python 3.12, FastAPI, and psycopg 3 for the API. All SQL is written by hand and receives its values as psycopg parameters. No ORM or query builder is used.
- React, JavaScript, HTML, CSS, and Bootstrap 5 for the web interface (built with Vite).

## Features

- Sign in, registration, password change, and the two application roles (`regular` and `admin`) with the [project access rules](docs/project-scope.md#role-based-access-control) enforced by FastAPI on every request.
- Home page with your projects and the open tasks assigned to you across all projects.
- Projects with owners and members, ownership transfer, and tasks with status, priority, assignee (members only), deadline, and estimate.
- Prerequisite links between tasks. Circular links are rejected by a recursive query in the API (which shows the cycle) and by a database trigger.
- Status rules that follow the dependencies: a blocked task cannot be started or completed, a started task cannot get an unfinished prerequisite, and a finished task cannot be reopened while tasks that depend on it are under way.
- Task board with filters and drag-and-drop status changes; task details with direct and transitive prerequisites and dependents.
- Dependency graph, task change history, project activity feed, and delay-impact analysis along the longest dependency chain.
- Project reports: progress, team workload, blocked, overdue, and upcoming tasks, and the critical path.
- Light and dark themes, with one color per task state (blocked, ready, overdue, critical path) used across the board, graph, and reports.
- Administration: system overview, role management, and predefined reporting views and indexes (`CREATE/DROP VIEW`, `CREATE/DROP INDEX`). pgAudit logs DDL and data changes.

## Running locally

Use [Docker Desktop](https://www.docker.com/products/docker-desktop/), [uv](https://docs.astral.sh/uv/), Python 3.12 or later, and Node.js 24.

For existing prototype or staged schema databases, follow the [upgrade instructions](database/README.md#upgrade-an-existing-database) first.

### Configure and run

1. Copy [`.env.example`](.env.example) to `.env` in the repository root. Set distinct local values for `POSTGRES_PASSWORD` and `DTM_APP_PASSWORD`.
2. Copy [`backend/.env.example`](backend/.env.example) to `backend/.env`. Replace `REPLACE_ME` in both URLs with your `DTM_APP_PASSWORD` value. Use URL encoding in these URLs if the password contains reserved characters.
3. Run the following from the repository root. The first API startup creates the schema.

```powershell
docker compose up -d --build --wait
cd frontend
npm ci
npm run build
cd ../backend
uv sync --locked
uv run --locked uvicorn app.main:app
```

Open <http://127.0.0.1:8000>. Interactive API documentation is at [`/docs`](http://127.0.0.1:8000/docs).

To create the first administrator, run `uv run --locked python -m app.cli create-admin course_admin "Course Administrator"` from `backend/` and enter a password of 12 to 200 characters at the prompts. Anyone who registers through the app starts as a regular user.

### Develop with live reload

```powershell
cd backend; uv run uvicorn app.main:app --reload     # terminal 1: API on :8000
cd frontend; npm run dev                             # terminal 2: interface on http://localhost:5173
```

For seeded data and the course presentation, follow the [demo walkthrough](docs/demo.md).

### Tests and linting

```powershell
cd backend
uv run --locked pytest
uv run --locked ruff check app tests
uv run --locked ruff format --check app tests
cd ../frontend
npm test
npm run lint
npm run build
```

The [Checks workflow](.github/workflows/checks.yml) runs the same commands on every pull request and push to `main`. It uses the Docker database from `docker-compose.yml` and also confirms that pgAudit logged DDL and data changes.

## Project layout

| Directory | Contents |
| --- | --- |
| [`database/`](database/) | PostgreSQL schema, Docker image with pgAudit, and documentation of the predefined views and indexes |
| [`backend/`](backend/) | FastAPI endpoints, database access, and transaction handling |
| [`frontend/`](frontend/) | Task board, dependency views, reports, and administration |
| [`research/`](research/) | Research notes and references |
| [`docs/`](docs/) | [Project scope](docs/project-scope.md), design decisions, and course report |

## Development plan

- [x] Design the relational schema and document the ER diagram.
- [x] Implement the [two application roles and project access rules](docs/project-scope.md#role-based-access-control) in FastAPI.
- [x] Build SQL statements and API endpoints for projects, tasks, memberships, and dependencies.
- [x] Implement cycle detection, blocked-task queries, and delay-impact analysis.
- [x] Build the task board, reports, and administration interface.
- [x] Verify task change history, pgAudit logging, and administrative DDL operations.
- [x] Prepare the course report and demo.

## Contributing

Start with an issue, work on a branch, and open a focused PR. Every change goes into `main` through a PR. An approval is optional, but open review conversations and "changes requested" reviews must be resolved before merging. The full workflow is in [CONTRIBUTING.md](CONTRIBUTING.md).
