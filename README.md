# Studio

AJ's YouTube and shorts pipeline as a small home-screen web app. One card per long video, its shorts under it, one next step per card.

Live: https://ajthereal.github.io/studio/ (sample data without connecting: add `?demo`)

## How it works
- Reads the HQ Data sheet through the AJHQ Apps Script that HQ already uses (`?names=studio,pipeline,pipelinestatus,studiostatus`). Read-only.
- Tab `studio`: one row per video, short or reel (reels and shorts also show in the Reels tab, #reels) (key, kind, parent, title, notion, drive, files, ytid, pub, thumb, posts, note). `posts` is JSON: one entry per network with sent/scheduled, time, link and views.
- Tab `pipeline`: the Notion Pipeline cards, kept fresh by `notion-sync.gs` in the hq repo.
- `apps-script/studio-sync.gs` (optional, pasted into the AJHQ project) refreshes links, views and Drive files every hour, reads Buffer every 3 hours (new reels get their own row; needs `BUFFER_API_KEY` in Script Properties, never in the repo) and writes `studiostatus`.
- The script address and secret code are kept on the device only (localStorage). Nothing secret is in this repo.

## Files
- `index.html` app shell, `css/app.css` styles
- `js/model.js` rows to videos and the next-step rules (no DOM)
- `js/view.js` cards
- `js/data.js` loading, caching, plain error messages
- `js/app.js` start-up, connect screen, refresh
- `sw.js` offline shell (bump `V` when shell files change)
- `design/` the three mockup directions and the design notes (`MASTER.md`)
