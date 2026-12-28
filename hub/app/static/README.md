# Home Hub — Frontend PWA (`hub/app/static/`)

Zero-CDN, zero-build dashboard using native ES modules and domain-split stylesheets.

## JS Modules (`js/`)

| File | Responsibility |
|---|---|
| `core.js` | Shared `state`, `$`, formatters (`fmtTimeShort`, `fmtEventTimeHtml`, `escapeHtml`, `weatherSvg`), `tickClock`, `switchTab`, `setOnlineState` |
| `weather-chart.js` | SVG hourly Temp/UV/Wind chart, weather-tinted bars, living sky-phase gradient, astronomical moon phase |
| `around.js` | Windy.com iframe lifecycle (static by default, on-demand Play, unloaded when hidden), AQI, 6-day forecast, secondary city, Get Around tiles |
| `family.js` | Topbar weather strip, Markets/Stocks cards + watchlist pagination, multi-person Family calendar board |
| `ops.js` | Winix + Dyson purifier cards (static fan icon + `OFF`/`SLP`/`LO`/`ME`/`HI`/`MAX`), Wyze plug controls, Pond state + inline SVG charts |
| `todo.js` | Family to-do quadrant; standalone, shared by the Today view and the phone page `todo.html` (`/todo`) |
| `routine.js` | Tap-to-finish routine chart on the personal page; pictures are emoji from `routine_service.py` |
| `scenes.js` | Original castle and princess drawings used by `themes.js` |
| `themes.js` | Hourly storybook themes for `TODO_PRINCESS_OWNER`; original art, or your own `config/logos/princess-<id>.png` |
| `app.js` | Entry point (`<script type="module">`): initial API fetches, WebSocket with exponential backoff, DOM event wiring, minute-aligned clock timer |

## CSS Modules (`css/`)

Load order in `index.html`: `base.css` → `family.css` → `around.css` → `ops.css` → `todo.css` → `routine.css`.

## Power & Performance Invariants

- **No infinite CSS animations** (`@keyframes` intentionally omitted so iPad ProMotion drops to low idle Hz).
- **Windy map** never auto-plays (`&play=1` only on clicking `▶ Play`) and is reset to `about:blank` when leaving `Around` or entering Night Mode.
- **Clock timer** aligns to the top of each minute (60s interval, not 1s).
- **Cache busting:** Backend serves static assets with `Cache-Control: no-store`; clients auto-reload when WebSocket `boot_id` changes after deploy.
