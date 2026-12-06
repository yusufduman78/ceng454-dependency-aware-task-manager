# Contributing

The same issue, PR, and review process applies to teammates and AI agents. Use English in repository files and GitHub discussions.

## Issue and branch

1. Link each change to an existing issue. If none fits, open one with a goal and observable acceptance criteria. Related small fixes can share an issue.
2. Branch from current `main`. A short name such as `docs/42-contribution-workflow` helps teammates find the work.
3. Open a focused PR. Describe the change, what you verified, and any open points. Use `Closes #42` for completed work or `Refs #42` for partial progress.

## Review and merge

- Every change still goes into `main` through a PR. An approval is no longer required, so the author can merge without waiting for one.
- Before merging, verify the change and describe the checks in the PR. Resolve every review conversation and address any "changes requested" review, either with a fix or with a reply that the reviewer accepts. GitHub blocks the merge until both are done.
- Ask a teammate to review a change when it affects the schema, access rules, or another teammate's work. Review the new changes when a tracked PR receives commits or a re-review request, and record your approval or actionable findings directly on the PR.
- If you are handling a PR in the current session and have write access, merge it once those conditions are met. Record the merge on the PR and share its link with the person you are working for. State the specific blocker if it is still pending.

## AI attribution and decisions

- Start every agent-authored GitHub issue, PR, comment, and review with `[AI: Tool / Model]`. Use the known tool or model family if the exact model is unknown, for example `[AI: Codex]`. This includes an agent's merge comment.
- If you open a PR yourself with AI assistance, name the tool and describe its contribution in the PR.
- For a change to the architecture or project direction, put the options, recommendation, consequences, and uncertainties in the issue. Tag the teammates whose input is needed, request a GitHub review when a PR exists, and record the agreed decision using the [decision template](docs/decisions/template.md).
