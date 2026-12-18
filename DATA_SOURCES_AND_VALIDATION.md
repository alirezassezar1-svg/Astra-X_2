# ASTRA-X Agriculture Intelligence — Data Sources, Scientific Methodology & Validation Report

**Focus Region:** Andimeshk, Dezful, Shush, Gotvand & Northern Khuzestan, Iran
**Last Updated:** 2026-12-18

## 1. Integrated vs. Reference-Only Scientific Tools & Data Sources

| Resource | URL | Access / API | License | Spatial / Temporal Res | Update Freq | Status in ASTRA-X | Key Limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **FAO-56 Penman-Monteith** | https://www.fao.org/4/x0490e/x0490e00.htm | Native JS (`fao56Engine.js`) | Open Access | Field / Daily | Real-time | `experimentally_validated` | Needs cultivar-specific Kc calibration |
| **FAO CROPWAT 8.0** | https://www.fao.org/land-water/databases-and-software/cropwat/en/ | Desktop Windows software (no web API); equivalent FAO-56 + USDA-SCS rain + soil water balance implemented | Free non-commercial | Field / Daily–Monthly | Manual | `implemented` (equivalent math) | Not invoking Windows binary |
| **FAO AquaCrop / AquaCrop-OSPy** | https://www.fao.org/aquacrop/en/ | Standalone CLI / Python (`aquacrop-ospy`) | Apache-2.0 / FAO | Field / Daily | On-demand | `reference_only` | Full simulation requires Python microservice; simplified FAO-33 Ky proxy provided |
| **FAO GAEZ v4** | https://gaez.fao.org/ | Raster / GeoTIFF | CC BY-NC-SA 3.0 IGO | ~9 km | Periodic | `reference_only` | Too coarse for farm-scale salinity/drainage |
| **Open-Meteo Forecast & Agro-Met** | https://open-meteo.com/en/docs | Live HTTPS JSON (no key) | CC BY 4.0 | ~9–14 km / Hourly & 16d | 1–6 h | `implemented` | Gridded NWP uncertainty near Zagros foothills |
| **Copernicus ERA5 / ERA5-Land** | https://cds.climate.copernicus.eu/datasets/reanalysis-era5-land | Via Open-Meteo Archive API (5-yr daily) | Copernicus Open | ~9–25 km / Daily | ~5-day lag | `implemented` | Smooths local extremes & unrecorded irrigation |
| **NASA Langley POWER** | https://power.larc.nasa.gov/ | Live HTTPS JSON (`staticApi.js`) | Public Domain | 0.5° × 0.625° / Daily | 2–4d lag | `implemented` | Coarse ~50 km grid |
| **Copernicus CDS / ECMWF SEAS5** | https://cds.climate.copernicus.eu/ | Authenticated REST / NetCDF backend | Copernicus Open | 1° seasonal | Monthly | `reference_only` | Not callable directly from static browser CORS; ERA5 analog scenarios used instead |
| **Sentinel-2 / Sentinel-1 / Landsat / MODIS / NASA GIBS** | https://dataspace.copernicus.eu/ | Live NASA GIBS WMTS tiles (`MODIS_Terra_NDVI_8Day`, `LST`, `TrueColor`, `Aerosol`, `VIIRS_375m`) | Open & Free | 10m (S2), 30m (L8/9), 250m–1km (MODIS) | Daily–16d | `implemented` (MODIS/GIBS live; S2 10m requires CDSE backend) | NDVI alone cannot identify species, yield, or exact stress cause |
| **ISRIC SoilGrids v2.0** | https://soilgrids.org/ | Live HTTPS REST API (`/api/soilgrids`) | CC BY 4.0 | 250 m | Periodic | `implemented` (on-demand) | Prediction map, NOT lab soil EC/pH replacement |
| **IRIMO / AREEO / Safiabad Dezful Center** | https://www.irimo.ir/ \| https://www.areeo.ac.ir/ | Agronomic literature & Khuzestan crop calendars | Institutional | Station / province | Seasonal | `not_yet_validated` | No open public live REST API |

## 2. AquaCrop & Heavy Model Deployment Options
1. **Recommended Production Path:** Separate Python FastAPI microservice running `aquacrop-ospy`, exposing `POST /simulate` with JSON results consumed by ASTRA-X.
2. **Static Hosting Path (GitHub Pages):** Precomputed JSON lookup tables for standard Andimeshk/Dezful wheat, maize, tomato, and rapeseed scenarios.
3. **Experimental Browser Path:** Pyodide WebAssembly (~15–25 MB download, slow on rural mobile connections).

## 3. Crop Suitability Scoring Formula (No Arbitrary AI Scores)
```
Index = 100 × Σ(w_i × s_i) / Σ(w_i over available dimensions)
Weights: Thermal (0.25) + Planting Season (0.25) + Water & Drought (0.20) + Soil Texture/pH/Drainage (0.15) + FAO-29 Salinity (0.15)
```
Unknown/missing soil or water measurements are **never** fabricated; they are excluded from the denominator, reported explicitly as missing fields, and lower the confidence label. No crop is described as profitable without verified local cost, price, and yield data.

## 4. Validation Status Summary
- **Implemented:** Live weather/archive/NASA POWER/NASA GIBS/SoilGrids adapters, 42-crop JSON knowledge base (7 categories), suitability engine, rainfall scenarios, tool-routing AI agent, Persian-first farmer UI.
- **Experimentally Validated (Automated Tests):** Walk-forward forecast verification (zero future leakage), FAO-56 Penman-Monteith ET0 physical benchmarks, USDA-SCS effective rain, root-zone soil-water balance mass conservation, FAO-29 salinity reduction, FAO-33 Ky proxy, Jalali conversion, AI tool-routing traces.
- **Not Yet Regionally / Field Validated:** Cultivar-specific Kc and exact planting dates against Safiabad Dezful station observations, field lysimeter records, soil lab ECe/pH datasets, and actual harvest yield logs.

## 5. Deployment
- **AI Studio / Node.js:** `npm install && npm start` (Express serves static ES modules + JSON on `0.0.0.0:3000`).
- **GitHub Pages (Static):** Push root files including `.nojekyll` and `cropKnowledgeBase.json`. No build step or API key required.
