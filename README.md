# Dependency-Aware Project and Task Management System

A web application for the CENG454 Database Applications course (Fall 2026–2027). Teams create projects, assign tasks, set priorities and deadlines, and define task prerequisites. The application prevents circular dependencies, shows tasks blocked by incomplete prerequisites, and reports the downstream impact of delays.

**Team** — Ahmet Emir Coşkun, İshak Bedir Yorgancı, Yusuf Duman

**Stage** — Prototype 1, feature complete. The database, API, and web interface run end to end with demo data. See [Running locally](#running-locally).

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
- Administration: system overview, role management, and predefined reporting views and indexes (`CREATE/DROP VIEW`, `CREATE/DROP INDEX`). pgAudit logs DDL and data changes.

## Running locally

Requirements: [Docker Desktop](https://www.docker.com/products/docker-desktop/), [uv](https://docs.astral.sh/uv/) (installs Python 3.12 if needed), and Node.js 20 or later. Python and JavaScript dependencies are installed inside the project (`backend/.venv`, `frontend/node_modules`).

For an existing prototype database, [apply the task archive migration](database/README.md#existing-prototype-databases) before starting the updated backend.

### Run the application

```powershell
docker compose up -d --build              # PostgreSQL 16 + pgAudit on localhost:5433
cd frontend; npm install; npm run build; cd ..
cd backend; uv sync; uv run uvicorn app.main:app
```

Open http://127.0.0.1:8000. The API serves the built interface and the API itself (interactive API docs at `/docs`).

### Develop with live reload

```powershell
cd backend; uv run uvicorn app.main:app --reload     # terminal 1: API on :8000
cd frontend; npm run dev                             # terminal 2: interface on http://localhost:5173
```

On its first start the API creates the schema and loads demo data. Demo accounts use the password `1234`: `aec` (Ahmet Emir Coşkun, owner of the course project), `bob`, `carol`, `dave`, and `admin` (administrator).

To reset the database to the demo data: `uv run python -m app.cli reset-db` in `backend/` (add `--empty` for no demo data).

### Tests and linting

```powershell
cd backend; uv run pytest; uv run ruff check app tests; cd ..   # API tests against the dtm_test database in Docker
cd frontend; npm test; npm run lint; cd ..                      # graph layout and formatting tests, ESLint
```

## Project layout

| Directory | Contents |
| --- | --- |
| [`database/`](database/) | PostgreSQL schema, Docker image with pgAudit, and documentation of the predefined views and indexes |
| [`backend/`](backend/) | FastAPI endpoints, database access, and transaction handling |
| [`frontend/`](frontend/) | Task board, dependency views, reports, and administration |
| [`research/`](research/) | Research notes and references |
| [`docs/`](docs/) | [Project scope](docs/project-scope.md), design decisions, and course report |

## Development plan

- [x] Design the relational schema. The ER diagram is still to be drawn.
- [x] Implement the [two application roles and project access rules](docs/project-scope.md#role-based-access-control) in FastAPI.
- [x] Build SQL statements and API endpoints for projects, tasks, memberships, and dependencies.
- [x] Implement cycle detection, blocked-task queries, and delay-impact analysis.
- [x] Build the task board, reports, and administration interface.
- [x] Verify task change history, pgAudit logging, and administrative DDL operations.
- [ ] Draw the ER diagram and prepare the course report.

## Contributing

Start with an issue, work on a branch, and open a focused PR. One teammate with write access reviews the change before it goes into `main`. The full workflow is in [CONTRIBUTING.md](CONTRIBUTING.md).
