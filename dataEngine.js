import { apiFetch } from './staticApi.js';
const CLIENT_CACHE_PREFIX = 'astra_x_cache_v1:';
const MISSING_SENTINEL = -999;
export function sanitizeNumber(value) {
    if (value === null || value === undefined || value === '')
        return null;
    const num = Number(value);
    if (!Number.isFinite(num) || num <= -990 || num === MISSING_SENTINEL) {
        return null;
    }
    return num;
}
export function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) *
            Math.cos((lat2 * Math.PI) / 180) *
            Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function readLocalCache(key) {
    try {
        const raw = localStorage.getItem(CLIENT_CACHE_PREFIX + key);
        if (!raw)
            return null;
        return JSON.parse(raw);
    }
    catch {
        return null;
    }
}
function writeLocalCache(key, value) {
    try {
        localStorage.setItem(CLIENT_CACHE_PREFIX + key, JSON.stringify({ value, savedAt: new Date().toISOString() }));
    }
    catch {
        // Ignore storage quota errors cleanly
    }
}
async function fetchJsonWithCacheFallback(cacheKey, url) {
    try {
        const response = await apiFetch(url);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const json = (await response.json());
        writeLocalCache(cacheKey, json);
        return { json, fromLocalFallback: false };
    }
    catch (err) {
        const cached = readLocalCache(cacheKey);
        if (cached) {
            return {
                json: cached.value,
                fromLocalFallback: true,
                localSavedAt: cached.savedAt,
            };
        }
        throw err;
    }
}
function makeMetadata(params) {
    return {
        ...params,
        missing_value: MISSING_SENTINEL,
    };
}
/**
 * Adapter 1: Open-Meteo Forecast (Current + 48h Hourly + 16-day Daily)
 */
export async function fetchWeatherAdapter(region) {
    const key = `weather:${region.lat}:${region.lon}`;
    const url = `/api/weather?lat=${region.lat}&lon=${region.lon}`;
    const { json, fromLocalFallback, localSavedAt } = await fetchJsonWithCacheFallback(key, url);
    const raw = json.data ?? {};
    const cur = raw.current ?? {};
    const hourly = raw.hourly ?? {};
    const daily = raw.daily ?? {};
    const isStale = Boolean(json.stale || fromLocalFallback);
    const hourlyTimes = (hourly.time ?? []);
    const hourly48h = hourlyTimes.slice(0, 48).map((time, idx) => {
        const temp = sanitizeNumber(hourly.temperature_2m?.[idx]);
        return {
            time,
            temperatureC: temp,
            correctedTemperatureC: temp,
            uncertaintyLowC: temp !== null ? Number((temp - 1.5).toFixed(2)) : null,
            uncertaintyHighC: temp !== null ? Number((temp + 1.5).toFixed(2)) : null,
            apparentTemperatureC: sanitizeNumber(hourly.apparent_temperature?.[idx]),
            humidityPct: sanitizeNumber(hourly.relative_humidity_2m?.[idx]),
            precipitationMm: sanitizeNumber(hourly.precipitation?.[idx]),
            precipitationProbPct: sanitizeNumber(hourly.precipitation_probability?.[idx]),
            windSpeedKmh: sanitizeNumber(hourly.wind_speed_10m?.[idx]),
            windDirectionDeg: sanitizeNumber(hourly.wind_direction_10m?.[idx]),
            cloudCoverPct: sanitizeNumber(hourly.cloud_cover?.[idx]),
            weatherCode: sanitizeNumber(hourly.weather_code?.[idx]),
            soilTemp0cmC: sanitizeNumber(hourly.soil_temperature_0cm?.[idx]),
            soilMoisture0to7: sanitizeNumber(hourly.soil_moisture_0_to_7cm?.[idx]),
            soilMoisture7to28: sanitizeNumber(hourly.soil_moisture_7_to_28cm?.[idx]),
            soilMoisture28to100: sanitizeNumber(hourly.soil_moisture_28_to_100cm?.[idx]),
            shortwaveRadiationWm2: sanitizeNumber(hourly.shortwave_radiation?.[idx]),
            et0Mm: sanitizeNumber(hourly.et0_fao_evapotranspiration?.[idx]),
        };
    });
    const dailyTimes = (daily.time ?? []);
    const daily16d = dailyTimes.slice(0, 16).map((date, idx) => ({
        date,
        tempMaxC: sanitizeNumber(daily.temperature_2m_max?.[idx]),
        tempMinC: sanitizeNumber(daily.temperature_2m_min?.[idx]),
        correctedMaxC: sanitizeNumber(daily.temperature_2m_max?.[idx]),
        correctedMinC: sanitizeNumber(daily.temperature_2m_min?.[idx]),
        uncertaintyMaxBandC: 1.8,
        precipitationSumMm: sanitizeNumber(daily.precipitation_sum?.[idx]),
        precipitationProbMaxPct: sanitizeNumber(daily.precipitation_probability_max?.[idx]),
        windSpeedMaxKmh: sanitizeNumber(daily.wind_speed_10m_max?.[idx]),
        uvIndexMax: sanitizeNumber(daily.uv_index_max?.[idx]),
        et0Mm: sanitizeNumber(daily.et0_fao_evapotranspiration?.[idx]),
        shortwaveRadiationSumMjM2: sanitizeNumber(daily.shortwave_radiation_sum?.[idx]),
        rhMeanPct: sanitizeNumber(daily.relative_humidity_2m_mean?.[idx]),
        weatherCode: sanitizeNumber(daily.weather_code?.[idx]),
        sunrise: typeof daily.sunrise?.[idx] === 'string' ? daily.sunrise[idx] : null,
        sunset: typeof daily.sunset?.[idx] === 'string' ? daily.sunset[idx] : null,
    }));
    const currentTimestamp = typeof cur.time === 'string' ? cur.time : new Date().toISOString();
    const retrievalTime = fromLocalFallback
        ? localSavedAt ?? json.retrieval_time
        : json.retrieval_time;
    return {
        region,
        current: {
            temperatureC: sanitizeNumber(cur.temperature_2m),
            apparentTemperatureC: sanitizeNumber(cur.apparent_temperature),
            humidityPct: sanitizeNumber(cur.relative_humidity_2m),
            windSpeedKmh: sanitizeNumber(cur.wind_speed_10m),
            windDirectionDeg: sanitizeNumber(cur.wind_direction_10m),
            surfacePressureHpa: sanitizeNumber(cur.surface_pressure),
            precipitationMm: sanitizeNumber(cur.precipitation),
            cloudCoverPct: sanitizeNumber(cur.cloud_cover),
            uvIndex: sanitizeNumber(cur.uv_index),
            weatherCode: sanitizeNumber(cur.weather_code),
            sunrise: daily16d[0]?.sunrise ?? null,
            sunset: daily16d[0]?.sunset ?? null,
            todayMaxC: daily16d[0]?.tempMaxC ?? null,
            todayMinC: daily16d[0]?.tempMinC ?? null,
            todayRainProbPct: daily16d[0]?.precipitationProbMaxPct ?? null,
            timestamp: currentTimestamp,
        },
        hourly48h,
        daily16d,
        isStale,
        apiStatus: isStale ? 'CACHED' : 'LIVE',
        errorMessage: json.upstream_error ?? undefined,
        metadata: makeMetadata({
            provider: json.provider,
            dataset: json.dataset,
            variable: 'Multi-variable meteorological observations & forecast',
            unit: '°C, %, km/h, hPa, mm',
            latitude: region.lat,
            longitude: region.lon,
            timestamp: currentTimestamp,
            retrieval_time: retrievalTime,
            spatial_resolution: '~9–14 km (IFS/GFS grid)',
            temporal_resolution: 'Hourly (48h) & Daily (16d)',
            quality_flag: isStale ? 'STALE_CACHE' : 'VALID',
            source_url: json.source_url,
        }),
    };
}
/**
 * Adapter 2: Open-Meteo / CAMS Air Quality, Dust & Aerosol Optical Depth
 */
export async function fetchAirQualityAdapter(region) {
    const key = `air:${region.lat}:${region.lon}`;
    const url = `/api/air-quality?lat=${region.lat}&lon=${region.lon}`;
    const { json, fromLocalFallback, localSavedAt } = await fetchJsonWithCacheFallback(key, url);
    const cur = json.data?.current ?? {};
    const hourly = json.data?.hourly ?? {};
    const times = (hourly.time ?? []);
    const isStale = Boolean(json.stale || fromLocalFallback);
    return {
        current: {
            pm25: sanitizeNumber(cur.pm2_5),
            pm10: sanitizeNumber(cur.pm10),
            dust: sanitizeNumber(cur.dust),
            aod: sanitizeNumber(cur.aerosol_optical_depth),
            uvIndex: sanitizeNumber(cur.uv_index),
            timestamp: typeof cur.time === 'string' ? cur.time : new Date().toISOString(),
        },
        hourly: times.slice(0, 72).map((time, idx) => ({
            time,
            pm25: sanitizeNumber(hourly.pm2_5?.[idx]),
            pm10: sanitizeNumber(hourly.pm10?.[idx]),
            dust: sanitizeNumber(hourly.dust?.[idx]),
            aod: sanitizeNumber(hourly.aerosol_optical_depth?.[idx]),
        })),
        isStale,
        metadata: makeMetadata({
            provider: json.provider,
            dataset: json.dataset,
            variable: 'Dust, PM2.5, PM10, Aerosol Optical Depth (550nm)',
            unit: 'µg/m³, dimensionless AOD',
            latitude: region.lat,
            longitude: region.lon,
            timestamp: typeof cur.time === 'string' ? cur.time : new Date().toISOString(),
            retrieval_time: fromLocalFallback ? localSavedAt ?? json.retrieval_time : json.retrieval_time,
            spatial_resolution: '~40 km (CAMS Global)',
            temporal_resolution: 'Hourly',
            quality_flag: isStale ? 'STALE_CACHE' : 'VALID',
            source_url: json.source_url,
        }),
    };
}
/**
 * Adapter 3: Open-Meteo ERA5 Historical 5-Year Daily Archive
 */
export async function fetchHistoricalAdapter(region) {
    const key = `history:${region.lat}:${region.lon}`;
    const url = `/api/climate-history?lat=${region.lat}&lon=${region.lon}`;
    const { json, fromLocalFallback, localSavedAt } = await fetchJsonWithCacheFallback(key, url);
    const daily = json.data?.daily ?? {};
    const dates = (daily.time ?? []);
    const records = dates.map((date, idx) => ({
        date,
        tempMaxC: sanitizeNumber(daily.temperature_2m_max?.[idx]),
        tempMinC: sanitizeNumber(daily.temperature_2m_min?.[idx]),
        tempMeanC: sanitizeNumber(daily.temperature_2m_mean?.[idx]),
        precipitationMm: sanitizeNumber(daily.precipitation_sum?.[idx]),
        et0Mm: sanitizeNumber(daily.et0_fao_evapotranspiration?.[idx]),
        windMaxKmh: sanitizeNumber(daily.wind_speed_10m_max?.[idx]),
    }));
    const isStale = Boolean(json.stale || fromLocalFallback);
    return {
        records,
        isStale,
        metadata: makeMetadata({
            provider: json.provider,
            dataset: json.dataset,
            variable: '5-Year Daily Reanalysis (Tmax, Tmin, Tmean, Precip, ET0)',
            unit: '°C, mm/day, km/h',
            latitude: region.lat,
            longitude: region.lon,
            timestamp: dates[dates.length - 1] ?? new Date().toISOString(),
            retrieval_time: fromLocalFallback ? localSavedAt ?? json.retrieval_time : json.retrieval_time,
            spatial_resolution: '~25 km (ERA5)',
            temporal_resolution: 'Daily (5 Years)',
            quality_flag: isStale ? 'STALE_CACHE' : 'VALID',
            source_url: json.source_url,
        }),
    };
}
/**
 * Adapter 4: NASA POWER Daily Agroclimatology (Air T2M vs Skin TS + Soil Wetness + Radiation)
 */
export async function fetchNasaPowerAdapter(region) {
    const key = `nasapower:${region.lat}:${region.lon}`;
    const url = `/api/nasa/power?lat=${region.lat}&lon=${region.lon}`;
    const { json, fromLocalFallback, localSavedAt } = await fetchJsonWithCacheFallback(key, url);
    const param = json.data?.properties?.parameter ?? {};
    const dates = Object.keys(param.T2M ?? {}).sort();
    const records = dates.map((rawDate) => {
        const isoDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
        return {
            date: isoDate,
            t2mC: sanitizeNumber(param.T2M?.[rawDate]),
            skinTempC: sanitizeNumber(param.TS?.[rawDate]),
            precipMm: sanitizeNumber(param.PRECTOTCORR?.[rawDate]),
            surfaceSoilWetness: sanitizeNumber(param.GWETTOP?.[rawDate]),
            rootZoneWetness: sanitizeNumber(param.GWETROOT?.[rawDate]),
            solarRadiationKwhM2: sanitizeNumber(param.ALLSKY_SFC_SW_DWN?.[rawDate]),
            rh2mPct: sanitizeNumber(param.RH2M?.[rawDate]),
            wind10mMs: sanitizeNumber(param.WS10M?.[rawDate]),
        };
    });
    const isStale = Boolean(json.stale || fromLocalFallback);
    return {
        records,
        isStale,
        metadata: makeMetadata({
            provider: json.provider,
            dataset: json.dataset,
            variable: 'T2M, Skin Temp (TS), Soil Wetness (GWETTOP/ROOT), Solar Irradiance',
            unit: '°C, mm/day, fraction [0-1], kWh/m²/day',
            latitude: region.lat,
            longitude: region.lon,
            timestamp: records[records.length - 1]?.date ?? new Date().toISOString(),
            retrieval_time: fromLocalFallback ? localSavedAt ?? json.retrieval_time : json.retrieval_time,
            spatial_resolution: '0.5° × 0.625° (MERRA-2 / CERES)',
            temporal_resolution: 'Daily (120 Days)',
            quality_flag: isStale ? 'STALE_CACHE' : 'VALID',
            source_url: json.source_url,
        }),
    };
}
/**
 * Adapter 5: NASA EONET Natural Events (Active Wildfires, Dust/Haze, Storms)
 */
export async function fetchNasaEonetAdapter(region) {
    const key = 'nasa:eonet:open';
    const url = '/api/nasa/eonet';
    const { json, fromLocalFallback, localSavedAt } = await fetchJsonWithCacheFallback(key, url);
    const rawEvents = json.data?.events ?? [];
    const events = [];
    for (const ev of rawEvents) {
        const geom = ev.geometry?.[ev.geometry.length - 1];
        if (!geom || !Array.isArray(geom.coordinates) || geom.coordinates.length < 2) {
            continue;
        }
        const [lon, lat] = geom.coordinates;
        if (!Number.isFinite(lat) || !Number.isFinite(lon))
            continue;
        events.push({
            id: ev.id,
            title: ev.title,
            category: ev.categories?.[0]?.title ?? 'Environmental Event',
            categoryId: ev.categories?.[0]?.id ?? 'unknown',
            date: geom.date,
            lat,
            lon,
            distanceKm: Math.round(haversineKm(region.lat, region.lon, lat, lon)),
            link: ev.link,
        });
    }
    events.sort((a, b) => a.distanceKm - b.distanceKm);
    const isStale = Boolean(json.stale || fromLocalFallback);
    return {
        events,
        isStale,
        metadata: makeMetadata({
            provider: json.provider,
            dataset: json.dataset,
            variable: 'Natural Event Locations (Wildfires, Dust/Haze, Storms)',
            unit: 'Geospatial event coordinates + UTC date',
            latitude: region.lat,
            longitude: region.lon,
            timestamp: new Date().toISOString(),
            retrieval_time: fromLocalFallback ? localSavedAt ?? json.retrieval_time : json.retrieval_time,
            spatial_resolution: 'Global Event Feed',
            temporal_resolution: 'Near-Real-Time (60-day window)',
            quality_flag: isStale ? 'STALE_CACHE' : 'VALID',
            source_url: json.source_url,
        }),
    };
}
/**
 * NASA GIBS WMTS Tile URL builder for Khuzestan satellite overlays
 */
export function buildGibsTileUrl(gibsLayer, dateIso, format) {
    const safeDate = dateIso.slice(0, 10);
    return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${gibsLayer}/default/${safeDate}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.${format}`;
}
export async function fetchSoilGridsAdapter(lat, lon) {
    const key = `soilgrids:${lat.toFixed(3)}:${lon.toFixed(3)}`;
    const url = `/api/soilgrids?lat=${lat}&lon=${lon}`;
    try {
        const { json, fromLocalFallback } = await fetchJsonWithCacheFallback(key, url);
        const layers = json.data?.properties?.layers ?? [];
        const readTopMean = (name) => {
            const layer = layers.find((l) => l.name === name);
            if (!layer || !Array.isArray(layer.depths))
                return null;
            const d0 = layer.depths.find((d) => d.label === '0-5cm') ?? layer.depths[0];
            const d1 = layer.depths.find((d) => d.label === '5-15cm');
            const v0 = sanitizeNumber(d0?.values?.mean);
            const v1 = sanitizeNumber(d1?.values?.mean);
            if (v0 !== null && v1 !== null)
                return (v0 + v1) / 2;
            return v0 ?? v1 ?? null;
        };
        const clayRaw = readTopMean('clay');
        const sandRaw = readTopMean('sand');
        const siltRaw = readTopMean('silt');
        const phRaw = readTopMean('phh2o');
        const socRaw = readTopMean('soc');
        const clayPct = clayRaw !== null ? Number((clayRaw / 10).toFixed(1)) : null;
        const sandPct = sandRaw !== null ? Number((sandRaw / 10).toFixed(1)) : null;
        const siltPct = siltRaw !== null ? Number((siltRaw / 10).toFixed(1)) : null;
        const ph = phRaw !== null ? Number((phRaw / 10).toFixed(2)) : null;
        // SoilGrids SOC is dg/kg; multiply by 1.724 for approximate organic matter %
        const organicMatterPct = socRaw !== null ? Number(((socRaw / 100) * 1.724).toFixed(2)) : null;
        let inferredTexture = null;
        if (clayPct !== null && sandPct !== null && siltPct !== null) {
            if (clayPct >= 40)
                inferredTexture = 'clay';
            else if (clayPct >= 27 && sandPct < 45)
                inferredTexture = 'clay_loam';
            else if (sandPct >= 70)
                inferredTexture = 'sandy_loam';
            else if (siltPct >= 50)
                inferredTexture = 'silt_loam';
            else
                inferredTexture = 'loam';
        }
        return {
            available: clayPct !== null || ph !== null,
            clayPct,
            sandPct,
            siltPct,
            ph,
            organicMatterPct,
            inferredTexture,
            source: 'ISRIC SoilGrids v2.0 (250m estimate — verify with lab test)',
            retrievalTime: json.retrieval_time ?? new Date().toISOString(),
            fromCache: fromLocalFallback,
        };
    }
    catch (err) {
        return {
            available: false,
            clayPct: null,
            sandPct: null,
            siltPct: null,
            ph: null,
            organicMatterPct: null,
            inferredTexture: null,
            source: 'ISRIC SoilGrids v2.0 (unavailable)',
            error: err instanceof Error ? err.message : String(err),
            retrievalTime: new Date().toISOString(),
            fromCache: false,
        };
    }
}
export function clearAstraClientCache() {
    try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(CLIENT_CACHE_PREFIX))
                keys.push(k);
        }
        for (const k of keys)
            localStorage.removeItem(k);
    }
    catch {
        // Ignore
    }
}

/**
 * Real MODIS NDVI observations (16-day composites). Returns null when the service is unreachable,
 * so callers fall back to the climatic proxy and label it as such.
 */
export async function fetchModisNdviAdapter(lat, lon) {
    try {
        const resp = await apiFetch(`/api/modis/ndvi?lat=${lat}&lon=${lon}`);
        if (!resp.ok)
            return null;
        const body = await resp.json();
        const pts = Array.isArray(body.data) ? body.data : [];
        return pts.length >= 3 ? { points: pts, retrievalTime: body.retrieval_time } : null;
    }
    catch {
        return null;
    }
}
