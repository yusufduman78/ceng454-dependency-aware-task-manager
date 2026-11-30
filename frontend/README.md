# Frontend

React and Bootstrap interface: task board, task details and dependencies, dependency graph, reports, and administration.

```powershell
npm install
npm run dev      # http://localhost:5173, forwards /api to http://127.0.0.1:8000
npm test         # unit tests (vitest)
npm run build    # production build in dist/
```

| Path | Purpose |
| --- | --- |
| `src/api.js` | Fetch wrapper with the session token |
| `src/auth.jsx` | Signed-in user context |
| `src/pages/` | Sign-in, project list, project workspace, administration |
| `src/components/` | Board, task detail modal, dependency graph, reports, members and settings |
| `src/lib/graph.js` | Layered layout and reachability for the dependency graph |
| `src/lib/format.js` | Labels, dates, and history text |

The interface hides actions a user cannot perform, but the API checks every permission itself.
