"""Join the slide files into one page that shows each slide with its speaker notes.

Run from the repository root: python docs/presentation/build.py (or python3)
"""

import json
import re
from pathlib import Path

HERE = Path(__file__).parent

PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400..700&family=Inter:wght@400;600&family=JetBrains+Mono:wght@400;600&display=swap">
<link rel="stylesheet" href="deck.css">
<style>
* {{ margin: 0; }}
body {{ background: #2b2a45; font: 32px/1.2 'Inter', sans-serif; counter-reset: page -1; }}
.slide {{ width: 1920px; margin: 48px auto 0; }}
.slide > section {{ width: 1920px; height: 1080px; box-sizing: border-box; overflow: hidden; position: relative; }}
.slide > section > aside {{ display: none; }}
.notes {{ background: #f7f7fb; color: #15133a; font-size: 26px; line-height: 1.45; padding: 24px 40px; border-top: 4px solid #4f46e5; }}
table {{ width: 100%; border-collapse: separate; border-spacing: 0; border: solid #0003; border-width: 2px 0 0 2px; }}
th, td {{ padding: .35em .6em; text-align: left; border: solid #0003; border-width: 0 2px 2px 0; }}
.rise, .fade {{ animation: none !important; }}
@page {{ size: 1920px 1080px; margin: 0; }}
@media print {{
  body {{ background: none; zoom: 1 !important; }}
  .slide {{ margin: 0; break-after: page; }}
  .notes {{ display: none; }}
}}
</style>
<script>
function fit() {{ document.body.style.zoom = Math.min(1, (innerWidth - 32) / 1920); }}
addEventListener('resize', fit); addEventListener('DOMContentLoaded', fit);
</script>
</head>
<body>
{slides}
</body>
</html>
"""


def main():
    deck = json.loads((HERE / "deck.json").read_text(encoding="utf-8"))
    parts = []
    for slide_id in deck["order"]:
        html = (HERE / "slides" / f"{slide_id}.html").read_text(encoding="utf-8")
        notes = re.search(r"<aside>(.*?)</aside>", html, re.S)
        note_html = f'<div class="notes">{notes.group(1).strip()}</div>' if notes else ""
        parts.append(f'<div class="slide">\n{html.strip()}\n{note_html}\n</div>')
    (HERE / "index.html").write_text(
        PAGE.format(title=deck["title"], slides="\n".join(parts)),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
