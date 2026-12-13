# Course presentation

First draft of the slides for the 17 December presentation. The plan is about 7 minutes of slides followed by a 5-minute live demo, because about ten groups present that day.

- [presentation.pdf](presentation.pdf) is the deck as a PDF, ready to present.
- [index.html](index.html) shows every slide with its speaker notes. Open it in a browser.
- [slides/](slides/) holds one HTML file per slide; the speaker notes are in each file's `<aside>`. [deck.css](deck.css) is the shared style and [deck.json](deck.json) sets the slide order.

## Slides and speakers

| # | Slide | Speaker |
|---|---|---|
| 0 | Title | Yusuf |
| 1 | The problem | Ahmet |
| 2 | Architecture | Yusuf |
| 3 | Relational model | İshak |
| 4 | DQL: recursive queries | İshak |
| 5 | DML: cycle prevention | İshak |
| 6 | DDL: administration | Yusuf |
| 7 | Auditing | Yusuf |
| 8 | Access control | Ahmet |
| 9 | Board | Ahmet |
| 10 | Delay impact and critical path | Yusuf |
| 11 | Verification | Yusuf |
| 12 | Team | Everyone |
| 13 | Live demo | Everyone |

The split follows the proposal's work division. Change it if you prefer another order.

## Short demo

This is a 5-minute version of the [demo walkthrough](../demo.md). Build the frontend with `VITE_DEMO_ACCOUNTS=true` so the sign-in page shows the demo quick-login buttons (see [demo.md](../demo.md#prepare)), and reset the database first:

```bash
cd backend
uv run --locked python -m app.cli reset-db --demo
```

1. As `aec`, show the board and the Ready, Blocked and Overdue filters.
2. Window A (`aec`) opens #8. Window B (`bob`, private window) adds #8 as a prerequisite of #4. Back in window A, link #4 as a prerequisite of #8: the link is rejected with the cycle path. Select Show in graph. Before moving to step 3, in window B as `bob`, remove #8 as a prerequisite of #4 so the 19-day critical path and +8d delay-impact numbers match Slide 10.
3. On #3, preview a 10-day delay, then open Reports.
4. As `bob`, open `/admin` (sent back home) and `/projects/2` (not a member).
5. As `admin`, create the Blocked tasks view under Views & indexes, then inspect the pgAudit log:
   - macOS / Linux: `docker compose logs db | grep "AUDIT: SESSION" | tail -n 10`
   - Windows PowerShell: `docker compose logs db | Select-String "AUDIT: SESSION" | Select-Object -Last 10`

If time runs short, show steps 2 and 5 only.

## Editing

Edit the files in `slides/`, then rebuild the viewer page from the repository root:

```bash
python docs/presentation/build.py   # or python3 docs/presentation/build.py
```

To refresh the PDF, open `index.html` in Chrome and print it to PDF with margins set to None and headers and footers turned off; the page size is set to one slide per page. The screenshots in `images/` come from the demo data.
