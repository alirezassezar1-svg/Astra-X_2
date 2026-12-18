/**
 * staticApi.ts — browser-side replacement for the former Express proxy (server.ts).
 * Lets the whole app run on GitHub Pages (static hosting, no backend).
 * Open-Meteo, NASA POWER and NASA EONET all allow cross-origin browser requests.
 * Public API of this file: apiFetch(path, init) -> Response, same JSON envelope as the old server.
 */
const REQUEST_TIMEOUT_MS = 12_000;
const memCache = new Map();
function parseCoordinate(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num) || num < min || num > max)
        return fallback;
    return Number(num.toFixed(4));
}
async function fetchWithRetry(url, retries = 2) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok)
                throw new Error(`Upstream HTTP ${response.status} ${response.statusText}`);
            return await response.json();
        }
        catch (error) {
            lastError = error;
            if (attempt < retries)
                await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        }
        finally {
            clearTimeout(timer);
        }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
async function cachedUpstreamFetch(cacheKey, url, ttlMs) {
    const existing = memCache.get(cacheKey);
    const now = Date.now();
    if (existing && now < existing.expiresAt) {
        return { payload: existing.data, retrievalTime: existing.retrievalTime, cached: true, stale: false, error: undefined };
    }
    try {
        const payload = await fetchWithRetry(url);
        const retrievalTime = new Date().toISOString();
        memCache.set(cacheKey, { data: payload, retrievalTime, expiresAt: now + ttlMs });
        return { payload, retrievalTime, cached: false, stale: false, error: undefined };
    }
    catch (error) {
        if (existing) {
            return { payload: existing.data, retrievalTime: existing.retrievalTime, cached: true, stale: true, error: error instanceof Error ? error.message : String(error) };
        }
        throw error;
    }
}
function json(body, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
const fmtDash = (d) => d.toISOString().slice(0, 10);
async function envelope(opts) {
    try {
        const r = await cachedUpstreamFetch(opts.key, opts.url, opts.ttl);
        return json({
            provider: opts.provider, dataset: opts.dataset, source_url: opts.url,
            ...(opts.lat !== undefined ? { latitude: opts.lat, longitude: opts.lon } : {}),
            retrieval_time: r.retrievalTime, cached: r.cached, stale: r.stale,
            upstream_error: r.error ?? null, data: r.payload,
        });
    }
    catch (error) {
        return json({ error: opts.failMsg, detail: error instanceof Error ? error.message : String(error) }, 502);
    }
}

// ---- MODIS NDVI (MOD13Q1, 250 m, 16-day) via ORNL DAAC web service — real satellite observations ----
async function fetchModisNdvi(lat, lon) {
    const base = 'https://modis.ornl.gov/rst/api/v1/MOD13Q1';
    const q = `latitude=${lat}&longitude=${lon}`;
    const dates = (await fetchWithRetry(`${base}/dates?${q}`, 1)).dates ?? [];
    const cutoff = new Date(Date.now() - 400 * 86400_000).toISOString().slice(0, 10);
    const recent = dates.filter((d) => d.calendar_date >= cutoff);
    const points = [];
    for (let i = 0; i < recent.length; i += 10) { // service allows max 10 dates per request
        const chunk = recent.slice(i, i + 10);
        const res = await fetchWithRetry(`${base}/subset?${q}&startDate=${chunk[0].modis_date}&endDate=${chunk[chunk.length - 1].modis_date}&kmAboveBelow=0&kmLeftRight=0`, 1);
        for (const row of res.subset ?? []) {
            if (!/NDVI/i.test(row.band ?? ''))
                continue;
            const raw = Number(row.data?.[0]);
            if (Number.isFinite(raw) && raw > -2000) // -3000 = fill value
                points.push({ date: row.calendar_date, ndvi: Number((raw * 0.0001).toFixed(4)) });
        }
    }
    return points;
}
export async function apiFetch(input, init) {
    const u = new URL(input, 'http://local');
    const lat = parseCoordinate(u.searchParams.get('lat'), -90, 90, 32.4535);
    const lon = parseCoordinate(u.searchParams.get('lon'), -180, 180, 48.3522);
    switch (u.pathname) {
        case '/api/health':
            return json({ status: 'ok', mode: 'static-github-pages', timestamp: new Date().toISOString(), cacheEntries: memCache.size, geminiConfigured: false });
        case '/api/weather':
            return envelope({
                key: `weather:${lat}:${lon}`, ttl: 5 * 60_000, lat, lon,
                provider: 'Open-Meteo', dataset: 'IFS/GFS Seamless Forecast + Agro-Meteorology',
                failMsg: 'Failed to fetch weather forecast from Open-Meteo',
                url: `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
                    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,weather_code,uv_index,shortwave_radiation` +
                    `&hourly=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,cloud_cover,wind_speed_10m,wind_direction_10m,weather_code,soil_temperature_0cm,soil_moisture_0_to_7cm,soil_moisture_7_to_28cm,soil_moisture_28_to_100cm,shortwave_radiation,et0_fao_evapotranspiration` +
                    `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,et0_fao_evapotranspiration,shortwave_radiation_sum,relative_humidity_2m_mean` +
                    `&forecast_days=16&timezone=Asia%2FTehran`,
            });
        case '/api/soilgrids':
            return envelope({
                key: `soilgrids:${lat}:${lon}`, ttl: 24 * 60 * 60_000, lat, lon,
                provider: 'ISRIC SoilGrids v2.0', dataset: 'Global Gridded Soil Properties (250m)',
                failMsg: 'ISRIC SoilGrids API unreachable; soil properties must be entered manually or remain unknown',
                url: `https://rest.isric.org/soilgrids/v2.0/properties/query?lon=${lon}&lat=${lat}` +
                    `&property=clay&property=sand&property=silt&property=phh2o&property=soc&property=bdod` +
                    `&depth=0-5cm&depth=5-15cm&depth=15-30cm&depth=30-60cm&value=mean`,
            });
        case '/api/modis/ndvi': {
            const key = `modis:${lat}:${lon}`;
            const hit = memCache.get(key);
            try {
                if (hit && Date.now() < hit.expiresAt)
                    return json(hit.data);
                const points = await fetchModisNdvi(lat, lon);
                const body = { provider: 'NASA MODIS MOD13Q1 v6.1 via ORNL DAAC', dataset: '250m 16-day NDVI (scale 0.0001)', source_url: 'https://modis.ornl.gov/data/modis_webservice.html', retrieval_time: new Date().toISOString(), data: points };
                memCache.set(key, { data: body, retrievalTime: body.retrieval_time, expiresAt: Date.now() + 24 * 3600_000 });
                return json(body);
            }
            catch (error) {
                return json({ error: 'MODIS NDVI service unreachable', detail: error instanceof Error ? error.message : String(error) }, 502);
            }
        }
        case '/api/air-quality':
            return envelope({
                key: `air:${lat}:${lon}`, ttl: 10 * 60_000, lat, lon,
                provider: 'Open-Meteo / CAMS Copernicus', dataset: 'CAMS Global Atmospheric Composition & Dust',
                failMsg: 'Failed to fetch air quality / dust data',
                url: `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
                    `&current=pm10,pm2_5,dust,aerosol_optical_depth,uv_index` +
                    `&hourly=pm10,pm2_5,dust,aerosol_optical_depth` +
                    `&forecast_days=4&timezone=Asia%2FTehran`,
            });
        case '/api/climate-history': {
            const endDate = new Date(Date.now() - 3 * 86400_000);
            const startDate = new Date(endDate.getTime() - 365 * 5 * 86400_000);
            return envelope({
                key: `history:${lat}:${lon}:${fmtDash(endDate)}`, ttl: 60 * 60_000, lat, lon,
                provider: 'Open-Meteo / Copernicus ERA5', dataset: 'ERA5 Reanalysis Daily Archive (5-Year Baseline)',
                failMsg: 'Failed to fetch historical climate archive',
                url: `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}` +
                    `&start_date=${fmtDash(startDate)}&end_date=${fmtDash(endDate)}` +
                    `&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,et0_fao_evapotranspiration,wind_speed_10m_max,shortwave_radiation_sum` +
                    `&timezone=Asia%2FTehran`,
            });
        }
        case '/api/nasa/power': {
            const end = new Date(Date.now() - 4 * 86400_000);
            const start = new Date(end.getTime() - 120 * 86400_000);
            const f = (d) => fmtDash(d).replace(/-/g, '');
            return envelope({
                key: `nasapower:${lat}:${lon}:${f(end)}`, ttl: 60 * 60_000, lat, lon,
                provider: 'NASA Langley POWER', dataset: 'POWER Daily Agroclimatology (MERRA-2 / CERES)',
                failMsg: 'Failed to fetch NASA POWER dataset',
                url: `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M,TS,PRECTOTCORR,GWETTOP,GWETROOT,ALLSKY_SFC_SW_DWN,RH2M,WS10M` +
                    `&community=AG&longitude=${lon}&latitude=${lat}&start=${f(start)}&end=${f(end)}&format=JSON`,
            });
        }
        case '/api/nasa/eonet':
            return envelope({
                key: 'nasa:eonet:open', ttl: 15 * 60_000,
                provider: 'NASA Earth Observatory (EONET v3)', dataset: 'Active Global Natural Events (Thermal / Dust / Storms)',
                failMsg: 'Failed to fetch NASA EONET events',
                url: 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=40&days=60',
            });
        case '/api/astra/ask': {
            let body = {};
            try {
                body = JSON.parse(init?.body ?? '{}');
            }
            catch { /* ignore */ }
            const question = typeof body.question === 'string' ? body.question.trim() : '';
            if (!question)
                return json({ error: 'Question is required.' }, 400);
            return json(buildRuleBasedFallbackResponse(question, body.language === 'fa' ? 'fa' : 'en', body.context ?? {}));
        }
        default:
            return json({ error: 'Unknown endpoint' }, 404);
    }
}
// ---- ASTRA INTELLIGENCE: deterministic scientific rule engine (no API key, runs fully in browser) ----
export function buildRuleBasedFallbackResponse(question, language, context) {
    const q = question.toLowerCase();
    const regionName = String(context.regionName ?? 'Andimeshk');
    const current = (context.current ?? {});
    const forecastSummary = (context.forecastSummary ?? {});
    const drought = (context.drought ?? {});
    const heat = (context.heat ?? {});
    const dust = (context.dust ?? {});
    const vegetation = (context.vegetation ?? {});
    let recommendedModule = 'overview';
    if (/باران|بارش|rain|precip|فردا|tomorrow|هفته|week/.test(q)) {
        recommendedModule = 'forecast';
    }
    else if (/گرما|گرم|موج|heat|hot|temp/.test(q)) {
        recommendedModule = 'heat';
    }
    else if (/خشکسال|drought|spi|خاک|soil|بارش امسال/.test(q)) {
        recommendedModule = 'drought';
    }
    else if (/گیاه|پوشش|سبزینگی|ndvi|vegetation|دزفول/.test(q)) {
        recommendedModule = 'vegetation';
    }
    else if (/گرد|غبار|dust|pm|آئروسل|هوا/.test(q)) {
        recommendedModule = 'dust';
    }
    else if (/آب|رود|تالاب|کارون|دز|کرخه|شادگان|هور|water|wetland/.test(q)) {
        recommendedModule = 'water';
    }
    else if (/آتش|حریق|fire|hotspot/.test(q)) {
        recommendedModule = 'fire';
    }
    const temp = current.temperatureC ?? 'N/A';
    const maxRainProb = forecastSummary.next48hMaxRainProb ?? 'N/A';
    const next24hRain = forecastSummary.next24hPrecipMm ?? 'N/A';
    const warmestDay = forecastSummary.warmestDayLabel ?? 'N/A';
    const warmestTemp = forecastSummary.warmestDayMaxC ?? 'N/A';
    const spi3 = drought.spi3 ?? 'N/A';
    const droughtClass = drought.classification ?? 'N/A';
    const precipAnomaly = drought.precipAnomalyPct ?? 'N/A';
    const hotDays = heat.daysAbove40C ?? 'N/A';
    const heatStreak = heat.maxStreakDays ?? 'N/A';
    const dustVal = dust.dustUgM3 ?? 'N/A';
    const ndviVal = vegetation.ndviProxy ?? 'N/A';
    const retrievalTime = String(context.retrievalTime ?? new Date().toISOString());
    if (language === 'fa') {
        const lines = [
            `تحلیل داده‌محور برای ${regionName} (حالت موتور قواعد علمی بدون کلید LLM):`,
            `• مشاهده فعلی (Open-Meteo): دما ${temp}°C، رطوبت ${current.humidityPct ?? 'N/A'}%، باد ${current.windKmh ?? 'N/A'} km/h (زمان دریافت: ${retrievalTime}).`,
            `• پیش‌بینی کوتاه‌مدت: حداکثر احتمال بارش ۴۸ ساعت آینده ${maxRainProb}% و مجموع بارش تخمینی ۲۴ ساعته ${next24hRain} mm. گرم‌ترین روز پیش‌رو ${warmestDay} با بیشینه ${warmestTemp}°C است.`,
            `• پایش خشکسالی و گرما (NASA POWER + آرشیو تاریخی): شاخص SPI-3 برابر ${spi3} (${droughtClass}) و انحراف بارش سالانه ${precipAnomaly}% است. تعداد روزهای بالای ۴۰ درجه در بازه مرجع ${hotDays} روز (بیشترین تداوم موج گرما: ${heatStreak} روز) ثبت شده است.`,
            `• پوشش گیاهی و گردوغبار: شاخص تقریب پوشش گیاهی ${ndviVal} و غلظت گردوغبار سطحی ${dustVal} µg/m³ است.`,
            `• عدم‌قطعیت و محدودیت: داده‌های پیش‌بینی با عدم‌قطعیت مدل عددی (بازه خطای تاریخی MAE/RMSE) همراه هستند و شاخص‌های ماهواره‌ای بدون داده‌های ایستگاهی زمینی فقط برآورد سنجش‌ازدور محسوب می‌شوند.`,
        ];
        return {
            answer: lines.join('\n'),
            recommendedModule,
            engineMode: 'rule-based',
        };
    }
    const enLines = [
        `Data-grounded analysis for ${regionName} (Deterministic Scientific Rule Engine):`,
        `• Current Observation (Open-Meteo): Temperature ${temp}°C, Humidity ${current.humidityPct ?? 'N/A'}%, Wind ${current.windKmh ?? 'N/A'} km/h (Retrieved: ${retrievalTime}).`,
        `• Forecast (NWP + Bias-Checked): Next 48h peak precipitation probability is ${maxRainProb}% with ${next24hRain} mm estimated over 24h. Warmest forecast day is ${warmestDay} (${warmestTemp}°C).`,
        `• Drought & Heat (Open-Meteo Archive + NASA POWER): SPI-3 is ${spi3} (${droughtClass}) with ${precipAnomaly}% annual precipitation anomaly. Reference period shows ${hotDays} days >=40°C (longest streak: ${heatStreak} days).`,
        `• Vegetation & Dust: Vegetation proxy index is ${ndviVal}; surface dust load is ${dustVal} µg/m³.`,
        `• Uncertainty & Limitations: Forecast figures carry numerical model uncertainty (see Forecast MAE/RMSE verification). Satellite proxies are observational estimates and do not imply causation from correlation.`,
    ];
    return {
        answer: enLines.join('\n'),
        recommendedModule,
        engineMode: 'rule-based',
    };
}
