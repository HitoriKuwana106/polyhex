# PolyHex browser harness

Playwright **1.65.0** driving bundled Chromium **158.0.8127.18**, installed locally in `tools/`.
The static site at the repo root is untouched — this folder is the only place with a `package.json`.

## Quick start

```powershell
cd tools
node smoke-test.mjs     # desktop + mobile render, then create a workspace
node shot.mjs --route / --width 390 --height 844 --out mobile.png
```

Outputs land in `../artifacts/`. Both scripts serve the repo themselves on a random loopback
port, so nothing else needs to be running.

## Regression checks

Each one drives the real UI and prints PASS/FAIL lines:

| Script | Covers |
|---|---|
| `node verify-hologram.mjs [male\|female]` | 3D body renders for both models; screenshots `artifacts/hologram-*.png` |
| `node verify-notes.mjs` | Graph draws, is framed to fit, and animates on desktop, mobile and under reduced motion |
| `node verify-analysis.mjs` | Hours formatting, plus habit add / edit / delete inside a hobby |
| `node verify-history-layout.mjs` | Challenge History cards match the live Challenge card at 1280 / 1100 / 390px |
| `node verify-notes-ui.mjs` | Explorer cleanup, graph drag / wheel-zoom / pan, and node click returning to Files |
| `node verify-batch2.mjs` | Exempted = half credit in the day fraction, and Challenge History navigation + settings |
| `node verify-spaces.mjs` | Spaces are separate vaults, switching works, and sort / auto-reveal / expand behave |
| `node verify-batch4.mjs` | Draft badge, note font independence, quote exit, linked-note auto-create |
| `node verify-batch5.mjs` | Fonts table + localStorage persistence, and the rebuilt tabs modal |
| `node verify-wallpaper.mjs` | A dark wallpaper stays visible in light, dark and system modes |
| `node verify-batch7.mjs` | Pinned profile, core-module honesty/wiring, and the spacing scale |
| `node verify-regression.mjs` | Every page renders on desktop + mobile, no overflow/errors, cover images cannot resize cards |
| `node verify-mobile-fixes.mjs` | Hour carry, Create space on first open, mobile drawer open/close, compact Soon rows, text overflow |
| `node verify-calendar-duration.mjs` | Calendar consistency cards are separate, banner matches card geometry, long-term duration reaches six years |

`verify-analysis.mjs` and `verify-notes.mjs` seed their own data through the app's storage API,
so they work on a fresh browser profile.

## shot.mjs options

| Flag | Default | Meaning |
| --- | --- | --- |
| `--route` | `/` | Path or hash route, e.g. `/#/analysis` |
| `--width` / `--height` | `1440` / `900` | Viewport size |
| `--out` | `shot.png` | File name inside `artifacts/` (absolute paths allowed) |
| `--full` | off | Full-page capture |
| `--wait` | `1200` | Extra settle time in ms |

## Two gotchas this setup already works around

**1. `npm` is blocked in PowerShell here.** The `npm.ps1` shim fails with
"running scripts is disabled on this system". Call `npm.cmd` instead, or use `node` directly.

**2. Chromium needs the DevTools named pipe.** Playwright launches Chromium with
`--remote-debugging-pipe`; the confined Windows sandbox denies that with `spawn EPERM`.
Launching the browser therefore requires the command to run with full access. In a normal
terminal outside the sandbox this is a non-issue.

## Notes

- The first page load in a fresh browser profile can take **~40 s** because `PH.storage.init()`
  creates the OPFS directory tree; later loads boot in under 1 s. Scripts wait for the app's own
  readiness signal (`#welcome`/`#app` unhidden) rather than a fixed delay, so this is absorbed.
- `index.html` loads Google Fonts from `fonts.googleapis.com`. With no outbound access that request
  stalls `load`, so the scripts block third-party requests and serve the app locally instead.
  Fonts fall back to system faces; layout is otherwise unaffected.
- Creating a workspace requires picking a body model first — `create()` bails with a toast
  otherwise. `smoke-test.mjs` clicks `.gender-option[data-gender="male"]` before submitting.
