# Dependency-Aware Project and Task Management System

A web application for the CENG454 Database Applications course. Teams create projects, assign tasks, set priorities and deadlines, and define task prerequisites. The application prevents circular dependencies, shows tasks blocked by incomplete prerequisites, and reports the downstream impact of delays.

**Stage** — Prototype 1. The database, API, and web interface run end to end with demo data. See [Running locally](#running-locally).

## Technology

- PostgreSQL 16 for relational data and pgAudit for logging selected database operations. The database runs in Docker.
- Python 3.12, FastAPI, and psycopg 3 for the API. All SQL is written by hand and receives its values as psycopg parameters.
- React, JavaScript, HTML, CSS, and Bootstrap 5 for the web interface (built with Vite).

## Prototype 1 features

- Sign in, registration, and the two application roles (`regular` and `admin`) with the [project access rules](docs/project-scope.md#role-based-access-control) enforced by FastAPI on every request.
- Projects with owners and members. Tasks with status, priority, assignee (members only), deadline, and estimate.
- Prerequisite links between tasks. Circular links are rejected by a recursive query in the API (which shows the cycle) and by a database trigger.
- Task board with filters and drag-and-drop status changes. Blocked tasks cannot be started or completed.
- Dependency graph, task change history, and delay-impact analysis along the longest dependency chain.
- Project reports: progress, team workload, blocked, overdue, and upcoming tasks, and the critical path.
- Administration: system overview, role management, and predefined reporting views and indexes (`CREATE/DROP VIEW`, `CREATE/DROP INDEX`). pgAudit logs DDL and data changes.

## Running locally

Requirements: [Docker Desktop](https://www.docker.com/products/docker-desktop/), [uv](https://docs.astral.sh/uv/) (installs Python 3.12 if needed), and Node.js 20 or later. Python and JavaScript dependencies are installed inside the project (`backend/.venv`, `frontend/node_modules`).

```powershell
# 1. Database (PostgreSQL 16 + pgAudit on localhost:5433)
docker compose up -d --build

# 2. API on http://127.0.0.1:8000 (interactive docs at /docs)
cd backend
uv sync
uv run uvicorn app.main:app --reload

# 3. Web interface on http://localhost:5173 (in a second terminal)
cd frontend
npm install
npm run dev
```

On its first start the API creates the schema and loads demo data. Demo accounts use the password `demo1234`: `alice` (project owner), `bob`, `carol`, `dave`, and `admin` (administrator).

To reset the database to the demo data: `uv run python -m app.cli reset-db` in `backend/` (add `--empty` for no demo data).

### Tests

```powershell
cd backend; uv run pytest; cd ..    # API tests against the dtm_test database in Docker
cd frontend; npm test; cd ..        # graph layout and formatting tests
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
- [ ] Complete integration, draw the ER diagram, and prepare the course report.

## Contributing

Start with an issue, work on a branch, and open a focused PR. One teammate with write access reviews the change before it goes into `main`. The full workflow is in [CONTRIBUTING.md](CONTRIBUTING.md).
