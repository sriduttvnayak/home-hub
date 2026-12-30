# Home Hub — Frontend PWA (`hub/app/static/`)

Zero-CDN, zero-build dashboard using native ES modules and domain-split stylesheets.

## JS Modules (`js/`)

| File | Responsibility |
|---|---|
| `core.js` | Shared `state`, `$`, formatters (`fmtTimeShort`, `fmtEventTimeHtml`, `escapeHtml`, `weatherSvg`), `tickClock`, `switchTab`, `setFamilyView` (sidebar), `setOnlineState` |
| `weather-chart.js` | SVG hourly Temp/UV/Wind chart, weather-tinted bars, living sky-phase gradient, astronomical moon phase |
| `around.js` | Windy.com iframe lifecycle (shown only when wind gusts exceed 25 mph in next 48h; static by default, on-demand Play, unloaded when calm or hidden), AQI, 6-day forecast, secondary city, Get Around tiles |
| `family.js` | Topbar weather strip, Markets/Stocks cards + watchlist pagination, multi-person Family calendar board |
| `pickup.js` | Trash pickup cards on the family calendar, from the private `config/pickup.yaml`: one on pickup day until its hour, and reminders at the top of today. The check button hides a card on every screen (6 s to undo) |
| `ops.js` | Winix + Dyson purifier cards (static fan icon + `OFF`/`SLP`/`LO`/`ME`/`HI`/`MAX`), Lennox thermostat in the top bar (temperature bar, humidity drop), Wyze plug controls, Pond state + inline SVG charts |
| `devices.js` | Ops-Center: the Home Devices / House / Pond Sensor switch, and the device list grouped by type |
| `house3d.js` | The 3D house from `config/house.yaml` with placed devices: walls, HDR studio reflections, lighting, camera. Loaded when first opened; averages 84 pictures (~1.4 s) for soft shadows, keeps dog/fish animations off by default (opt-in `▶ Animate` toggle), caches the finished snapshot across tab switches for zero-GPU re-open, and disposes WebGL on exit/Night Mode |
| `house-shapes.js`, `house-furniture.js` | Procedural surfaces (reused as zero-VRAM bump maps) and rounded shapes; furniture and device models |
| `house-pet.js` | The dog named by `pet` in `house.yaml`: finds his way around the furniture, walks 2–3 rooms, naps 35–75 s in his bed. Drawn over the finished picture; nothing is drawn while he sleeps |
| `todo.js`, `todo-page.js` | Family to-do quadrant (`todo.js`) + standalone bootstrap (`todo-page.js`) for `/todo` (zero inline scripts for strict CSP) |
| `routine.js` | Tap-to-finish routine chart on the personal page; loads the 3D pictures when first opened, emoji from `routine_service.py` until then |
| `routine3d.js` | Draws every card from one hidden WebGL canvas and caches resting card bitmaps across tab switches; animates only for ~3 s on opening or finishing a step |
| `routine-bake.js` | Fuses the still parts of each model so it draws in about a third of the calls |
| `routine-models.js` | Picks the picture style: `STYLE` is `paper`, or `lowpoly`, which also steps in by itself when a paper picture fails |
| `routine-basics.js` | Palette, timing and grouping shared by both styles |
| `routine-paper.js`, `routine-paper-models.js`, `paper/*.js` | The paper cutouts: shared parts, which picture each step uses, and one picture with its six short animations per file; design rules in [`ROUTINE_ART.md`](ROUTINE_ART.md) |
| `routine-lowpoly.js` | The backup style: facets the clay models below. Only downloaded when needed |
| `pictures/*.js` | One clay model per file, for the backup style |
| `routine-kit.js` | Shared parts for the clay models: finishes, faces, bows, stars |
| `routine-clay.js` | Melts simple forms into smooth toy shapes for the clay models |
| `../vendor/three-0.184.0/` | Unmodified three.js build from npm (MIT), served by the hub and cached by the browser |
| `scenes.js` | Original castle and princess drawings used by `themes.js` |
| `themes.js` | Hourly storybook themes for `TODO_PRINCESS_OWNER`; original art, or your own `config/logos/princess-<id>.png` |
| `app.js` | Entry point (`<script type="module">`): initial API fetches, WebSocket with exponential backoff, DOM event wiring, minute-aligned clock timer |

## Sidebar

The left sidebar lists the views of the open page. `data-page="family"` buttons (Home, Tasks) show everywhere except the personal page, which shows the `data-page="member"` ones (Routines, Tasks, Calendar). The personal calendar shows the `Family` calendar's events plus any whose title or calendar owner names that person. `setFamilyView(view)` in `core.js` opens one. To add a personal view: add its button and section in `index.html`, and both names to `MEMBER_VIEWS`.

## CSS Modules (`css/`)

Load order in `index.html`: `base.css` → `family.css` → `around.css` → `ops.css` → `todo.css` → `routine.css`.

## Power & Performance Invariants

- **No infinite CSS animations** (`@keyframes` intentionally omitted so iPad ProMotion drops to low idle Hz).
- **3D house** loads when its tab opens and is removed when it closes or the screen goes black. Pet and pond animations stay off by default (`▶ Animate` opt-in, auto-reset on exit/Night Mode) so re-opens hit the zero-GPU cached snapshot. Device updates change only its labels; the picture is drawn again only if a device is added or moved.
- **Idle return:** after 5 minutes without a touch (checked once a minute) any page goes back to Home with 3 Days, the lightest page: no map, no 3D, no turning watchlist.
- **Windy map** is shown only when wind gusts exceed 25 mph in the next 48 hours (past hours excluded), never auto-plays (`&play=1` only on clicking `▶ Play`), and is reset to `about:blank` when calm, leaving `Around`, or entering Night Mode.
- **3D pictures** request no animation frames at rest, cap at 30 fps, stop when the page is hidden, and stay still with Reduce Motion.
- **Clock timer** aligns to the top of each minute (60s interval, not 1s).
- **Cache busting:** Backend serves static assets with `Cache-Control: no-store`; clients auto-reload when WebSocket `boot_id` changes after deploy.
