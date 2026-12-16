# Frontend

React and Bootstrap interface: home page with your tasks, task board, task details and dependencies, dependency graph, reports, activity feed, and administration.

The interface has a light and a dark theme. It follows the operating system setting until the user picks one with the sun/moon button in the header, and the choice is kept in the browser. Colors carry meaning in the same way on every page: slate for to do, blue for in progress, green for done or ready, red for blocked, orange for overdue, and amber for the critical path. The palette is defined once, for both themes, at the top of [`src/styles.css`](src/styles.css).

```powershell
npm install
npm run dev      # http://localhost:5173, forwards /api to http://127.0.0.1:8000
npm test         # unit tests (vitest)
npm run lint     # ESLint with the React hooks rules
npm run build    # production build in dist/, served by the API at http://127.0.0.1:8000
```

| Path | Purpose |
| --- | --- |
| `src/api.js` | Fetch wrapper with the session token |
| `src/auth.jsx` | Signed-in user context |
| `src/pages/` | Sign-in, home (projects and my tasks), project workspace, administration |
| `src/components/` | Board, task detail modal, dependency graph, reports, activity, members and settings |
| `src/components/feedback.jsx` | Confirmation dialogs and toast notifications |
| `src/lib/graph.js` | Layered graph layout with routed long edges, and reachability |
| `src/lib/format.js` | Labels, dates, and history text |
| `src/i18n/` | Interface text in English (`en.js`, default) and Turkish (`tr.js`), and the language switch |

The interface is in English by default. The EN / TR switch in the top bar and on the sign-in page changes the interface text and date format, and the browser remembers the choice. Messages that come from the API, such as validation errors, stay in English. To add a message, put the same key in both `en.js` and `tr.js`; a test checks that the two files match.

The interface hides actions a user cannot perform, but the API checks every permission itself.

The sign-in page lists the demo accounts in `npm run dev`. Production builds list them only when built with `VITE_DEMO_ACCOUNTS=true`, as in the [demo walkthrough](../docs/demo.md#prepare).
