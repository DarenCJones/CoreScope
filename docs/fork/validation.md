# Kentucky fork validation

Validated on Windows on December 29, 2026, against upstream base `e4add9b8cfd915a3dd17ce4b374d34127f777cfc`.

## Checks performed

- All 281 standalone frontend suites listed in `test-all.sh` passed. The initial run stopped at the existing preflight-XSS fixture test because Python used Windows CP1252 output. That test and all remaining suites passed when rerun under Git Bash with `PYTHONUTF8=1`. No test assertions were weakened.
- New `tests/unit/test-kentucky-profile.js`: eight groups passed, covering the actual provider registry, imagery URLs and attribution, initial versus saved overlays, upstream configurations without the Kentucky profile, ArcGIS image requests and cleanup, memory-profile settings, loader lifecycle and credential-free elevation requests.
- New `tests/e2e/test-kentucky-terrain-e2e.js`: passed in Chrome at 1440×900 and 390×844. Covers two-point selection, bounded sample counts, antenna-height changes, model details, panel bounds, close/clear behavior and escaped service errors. It runs against a local static fixture with synthetic elevations, not a production instance.
- Full frontend ESLint: zero errors. Existing upstream warnings remain. The four changed or added JavaScript implementation files pass lint without warnings.
- Syntax checks and `git diff --check` passed.
- Interactive browser inspection confirmed the real Leaflet terrain control, endpoint markers, obstruction marker, imperial profile, antenna-height adjustment and model details on the local fixture.

## What these checks do not establish

The complete Go/Docker build and the full upstream server-backed E2E matrix were not run locally. No backend Go code was changed. The new browser suite is registered in the existing GitHub E2E workflow for subsequent runs.

The deterministic fixture verifies rendering and interaction; it does not validate Kentucky service uptime, imagery coverage, elevation accuracy or radio performance. Source URLs and imagery registrations were recovered from the running deployment. Provider imagery remains externally hosted.

The approximately 873 MiB container reading in the customization guide came from the preceding Unraid memory-tuning session after a one-day history load. This fork was not deployed over the running server during source import. That observation is not a long-term memory guarantee.

## Reproduce

```sh
npm ci
PYTHONUTF8=1 sh test-all.sh
npx eslint public/*.js
node tests/e2e/test-kentucky-terrain-e2e.js
```

The browser test uses installed Chrome on Windows. Other platforms use Playwright Chromium; set `CHROMIUM_PATH` when a system Chromium executable is required. The fixture loads only the source under test and synthetic elevation samples.
