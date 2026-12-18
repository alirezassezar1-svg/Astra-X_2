# ASTRA-X — Khuzestan Earth & Weather Intelligence (static web edition)

Runs 100% in the browser — no server, no build step, flat file structure (everything in the repo root). Host it on **GitHub Pages**.

**Founder:** Alireza Yazdi · **Primary region:** Andimeshk, Khuzestan, Iran

## Deploy on GitHub Pages
1. Upload all files in this folder to the root of a repository (keep `.nojekyll`).
2. Settings → Pages → Source: *Deploy from a branch* → Branch: `main`, folder `/ (root)` → Save.
3. Open `https://<username>.github.io/<repo>/` after a minute.

## How it works
- `index.html` loads `index.js` as an ES module. Three.js 0.186 and XR Blocks 0.26 are vendored in this repo (`three.*.js`, `xrblocks.js`, `RoomEnvironment.js`; minified from npm, licences in `LICENSE-*.txt`), so only the data APIs and Google Fonts need the network.
- `staticApi.js` replaces the former Express proxy: the browser calls Open-Meteo (forecast, air quality/CAMS dust, ERA5 archive), NASA POWER and NASA EONET directly, with in-memory caching, retry/timeout, and a localStorage offline fallback.
- ASTRA INTELLIGENCE runs as a deterministic scientific rule engine in the browser (no API key is ever exposed).
- Engines: `dataEngine.js`, `forecastEngine.js` (walk-forward verification, MAE/RMSE/Bias/Brier), `scientificEngine.js` (heat, SPI drought, NDVI proxy, dust, fire, water), `reportGenerator.js` (JSON/CSV/print-PDF), `testSuite.js`.

## Data sources
Open-Meteo (IFS/GFS), Copernicus CAMS, Copernicus ERA5, NASA POWER, NASA GIBS, NASA EONET.

## Notes
- NDVI comes from real MODIS MOD13Q1 observations (NASA/ORNL DAAC) when reachable; otherwise a clearly labelled climatic proxy is used. Other satellite indices are proxies, not ground truth; forecast uncertainty is reported via historical MAE/RMSE.
- If the page is blank, open the browser console: it usually means a CDN script was blocked or the network is offline.

## Local use & tests
- Preview: `python3 -m http.server 3000` (or `npm run dev`), then open http://localhost:3000
- Tests (no browser needed): `node test.mjs` — 18 scientific/software checks, including FAO-56 published reference values (Annex 2 examples)
- Docs: `USER_GUIDE_FA.md` (Persian user guide), `DATA_SOURCES_AND_VALIDATION.md`
