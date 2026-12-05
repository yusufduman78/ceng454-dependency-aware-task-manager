# Frontend

React and Bootstrap interface for the task manager. The project board, dependency views, reports, and administration screens are added as their API slices land. The setup and visual style start from Ahmet's [prototype interface](https://github.com/yusufduman78/ceng454-dependency-aware-task-manager/pull/14).

## Current screens

- **Sign in and create account** use `POST /api/auth/login` and `POST /api/auth/register`. The session token is kept in `localStorage`. An expired or revoked session returns to the sign-in page.
- **Projects** lists the projects you belong to with `GET /api/projects` and creates one with `POST /api/projects`. You become the owner and first member.
- **Project details** reads `GET /api/projects/{project_id}`. Only the owner sees **Edit**, which calls `PATCH /api/projects/{project_id}`. A non-member sees the API's "Project membership required" message.

## Run locally

Use Node.js 20 or newer. Start the API on port 8000 as described in the [backend README](../backend/README.md), then run the following from this directory.

```sh
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite forwards `/api` requests to `http://127.0.0.1:8000`.

## Checks

```sh
npm run lint
npm test
npm run build
```
