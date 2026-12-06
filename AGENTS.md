# Agent instructions

Follow the shared [contribution workflow](CONTRIBUTING.md) and use English in all repository and GitHub contributions. Check the issue, current branch, and relevant PR before changing files.

- Link changes to an issue. Use the PR template and put `[AI: Tool / Model]` on the first line of every GitHub issue, PR, comment, and review you write. If the exact model is unknown, use the known tool or model family.
- Briefly update the user at the start, before significant changes, and at the end. Continue routine authorized work without an extra confirmation. Report the review or merge outcome with a PR link and any blocker.
- Review new commits and re-review requests on PRs you are already handling. Post findings or approval on GitHub. A teammate's approval is not required. Once the change is verified, review conversations are resolved, and no "changes requested" review is pending, merge if authorized and leave an attributed note on the PR.
- Follow the [project scope](docs/project-scope.md). Write SQL by hand, bind parameters through psycopg, and check authorization in FastAPI.
- When an architecture or project-direction decision needs input, summarize the options, recommendation, effects, and uncertainties. Ask for direction before implementing the dependent part and continue work that can proceed independently. If a different model or reasoning setting would materially help, explain why and let the user choose.
