import { sanitizeNumber, haversineKm } from './dataEngine.js';
import { evaluateAndCorrectForecast } from './forecastEngine.js';
import { analyzeVegetationAndLand, computeHeatIndexC, computeSPI, pearsonCorrelation, } from './scientificEngine.js';
import { KHUZESTAN_REGIONS } from './regions.js';
export function runAllAstraVerificationTests() {
    const results = [];
    const runCase = (name, category, fn) => {
        const t0 = performance.now();
        try {
            const detail = fn();
            results.push({
                name,
                category,
                passed: true,
                detail,
                durationMs: Number((performance.now() - t0).toFixed(2)),
            });
        }
        catch (err) {
            results.push({
                name,
                category,
                passed: false,
                detail: err instanceof Error ? err.message : String(err),
                durationMs: Number((performance.now() - t0).toFixed(2)),
            });
        }
    };
    runCase('Sanitize -999 & invalid sentinel values', 'software', () => {
        if (sanitizeNumber(-999) !== null)
            throw new Error('-999 was not rejected');
        if (sanitizeNumber(null) !== null)
            throw new Error('null was not rejected');
        if (sanitizeNumber(NaN) !== null)
            throw new Error('NaN was not rejected');
        if (sanitizeNumber(34.2) !== 34.2)
            throw new Error('Valid number altered');
        return 'All sentinel values (-999, null, NaN) rejected; valid numbers preserved.';
    });
    runCase('Geospatial Haversine distance (Andimeshk -> Dezful)', 'software', () => {
        const andimeshk = KHUZESTAN_REGIONS[0];
        const dezful = KHUZESTAN_REGIONS[1];
        const km = haversineKm(andimeshk.lat, andimeshk.lon, dezful.lat, dezful.lon);
        if (km < 7 || km > 14) {
            throw new Error(`Expected ~9.5 km between Andimeshk and Dezful, got ${km}`);
        }
        return `Measured ${km.toFixed(2)} km (expected ~9.5 km).`;
    });
    runCase('Steadman Heat Index scientific bounds', 'scientific', () => {
        const hiCool = computeHeatIndexC(22, 50);
        const hiHot = computeHeatIndexC(42, 45);
        if (hiCool !== 22)
            throw new Error('Below-threshold heat index mutated');
        if (hiHot <= 42)
            throw new Error(`Expected HI > 42 at 42°C/45% RH, got ${hiHot}`);
        return `22°C -> ${hiCool}°C; 42°C @ 45% RH -> ${hiHot}°C.`;
    });
    runCase('SPI-3 drought index directionality', 'scientific', () => {
        const records = [];
        const base = new Date('2023-01-01T00:00:00Z').getTime();
        for (let i = 0; i < 420; i++) {
            const date = new Date(base + i * 86400_000).toISOString().slice(0, 10);
            // Dry final 90 days compared to wet earlier baseline
            const precip = i > 330 ? 0.0 : (i % 7 === 0 ? 12.0 : 1.0);
            records.push({
                date,
                tempMaxC: 35,
                tempMinC: 20,
                tempMeanC: 27,
                precipitationMm: precip,
                et0Mm: 5,
                windMaxKmh: 15,
            });
        }
        const spi3 = computeSPI(records, 3);
        if (spi3 === null || spi3 >= -0.5) {
            throw new Error(`Expected negative SPI-3 for dry tail, got ${spi3}`);
        }
        return `Dry-tail synthetic benchmark produced SPI-3 = ${spi3}.`;
    });
    runCase('NDVI source labelling (observed MODIS vs climatic proxy)', 'scientific', () => {
        const mkHist = () => {
            const records = [];
            for (let d = 0; d < 400; d++) {
                const dt = new Date(Date.UTC(2025, 0, 1) + d * 86400000).toISOString().slice(0, 10);
                records.push({ date: dt, precipitationMm: d % 9 === 0 ? 6 : 0, et0Mm: 4, tempMeanC: 24 });
            }
            return { records };
        };
        const region = KHUZESTAN_REGIONS[0];
        const power = { records: [] };
        const hist = mkHist();
        const lastMonth = hist.records[hist.records.length - 1].date.slice(0, 7);
        const proxyOnly = analyzeVegetationAndLand(region, hist, power, null);
        if (proxyOnly.ndviObservedMonths !== 0 || !/proxy/.test(proxyOnly.ndviSource))
            throw new Error('Proxy path must be labelled as proxy, not satellite');
        const modis = { points: [1, 2, 3].map((k) => ({ date: `${lastMonth}-0${k}`, ndvi: 0.5 })) };
        const withModis = analyzeVegetationAndLand(region, hist, power, modis);
        if (withModis.ndviObservedMonths < 1 || withModis.ndviProxy !== 0.5)
            throw new Error(`Observed NDVI not used (got ${withModis.ndviProxy})`);
        return `proxy: "${proxyOnly.ndviSource}"; with MODIS: "${withModis.ndviSource}", latest NDVI=${withModis.ndviProxy}`;
    });
    runCase('Pearson correlation mathematical bounds', 'scientific', () => {
        const rPos = pearsonCorrelation([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]);
        const rNeg = pearsonCorrelation([1, 2, 3, 4, 5], [10, 8, 6, 4, 2]);
        if (Math.abs(rPos - 1) > 1e-6 || Math.abs(rNeg + 1) > 1e-6) {
            throw new Error(`Unexpected correlations rPos=${rPos}, rNeg=${rNeg}`);
        }
        return `Perfect positive r=${rPos.toFixed(3)}, perfect negative r=${rNeg.toFixed(3)}.`;
    });
    runCase('Walk-forward forecast verification & zero leakage', 'scientific', () => {
        const history = [];
        const power = [];
        const base = new Date('2025-01-01T00:00:00Z').getTime();
        for (let i = 0; i < 60; i++) {
            const date = new Date(base + i * 86400_000).toISOString().slice(0, 10);
            const obs = 20 + Math.sin(i * 0.2) * 5;
            history.push({
                date,
                tempMaxC: obs + 6,
                tempMinC: obs - 6,
                tempMeanC: obs,
                precipitationMm: i % 10 === 0 ? 4 : 0,
                et0Mm: 4,
                windMaxKmh: 12,
            });
            power.push({
                date,
                t2mC: obs + 1.5, // systematic +1.5°C bias
                skinTempC: obs + 8,
                precipMm: i % 10 === 0 ? 3.5 : 0.1,
                surfaceSoilWetness: 0.4,
                rootZoneWetness: 0.45,
                solarRadiationKwhM2: 5.5,
                rh2mPct: 35,
                wind10mMs: 3.5,
            });
        }
        const stubWeather = {
            region: KHUZESTAN_REGIONS[0],
            current: {
                temperatureC: 28,
                apparentTemperatureC: 28,
                humidityPct: 35,
                windSpeedKmh: 12,
                windDirectionDeg: 310,
                surfacePressureHpa: 1012,
                precipitationMm: 0,
                cloudCoverPct: 10,
                uvIndex: 6,
                weatherCode: 0,
                sunrise: null,
                sunset: null,
                todayMaxC: 31,
                todayMinC: 18,
                todayRainProbPct: 5,
                timestamp: new Date().toISOString(),
            },
            hourly48h: [
                {
                    time: new Date().toISOString(),
                    temperatureC: 28,
                    correctedTemperatureC: 28,
                    uncertaintyLowC: 26,
                    uncertaintyHighC: 30,
                    apparentTemperatureC: 28,
                    humidityPct: 35,
                    precipitationMm: 0,
                    precipitationProbPct: 5,
                    windSpeedKmh: 12,
                    windDirectionDeg: 310,
                    cloudCoverPct: 10,
                    weatherCode: 0,
                    soilTemp0cmC: 30,
                    soilMoisture0to7: 0.18,
                    soilMoisture7to28: 0.22,
                },
            ],
            daily16d: [
                {
                    date: '2026-12-13',
                    tempMaxC: 24,
                    tempMinC: 12,
                    correctedMaxC: 24,
                    correctedMinC: 12,
                    uncertaintyMaxBandC: 1.8,
                    precipitationSumMm: 0,
                    precipitationProbMaxPct: 10,
                    windSpeedMaxKmh: 18,
                    uvIndexMax: 5,
                    et0Mm: 3.1,
                    weatherCode: 1,
                    sunrise: null,
                    sunset: null,
                },
            ],
            isStale: false,
            apiStatus: 'LIVE',
            metadata: {
                provider: 'Test',
                dataset: 'Test',
                variable: 'Test',
                unit: '°C',
                latitude: 32.45,
                longitude: 48.35,
                timestamp: new Date().toISOString(),
                retrieval_time: new Date().toISOString(),
                spatial_resolution: 'Test',
                temporal_resolution: 'Test',
                quality_flag: 'VALID',
                missing_value: -999,
                source_url: 'local-test',
            },
        };
        const { verification, correctedWeather } = evaluateAndCorrectForecast(stubWeather, history, power);
        if (verification.modelBiasC < 1.0 || verification.modelMaeC >= 0.5) {
            throw new Error(`Expected bias ~1.5°C and corrected MAE < 0.5°C, got bias=${verification.modelBiasC}, mae=${verification.modelMaeC}`);
        }
        if ((correctedWeather.hourly48h[0].correctedTemperatureC ?? 28) >= 28) {
            throw new Error('Bias correction did not adjust forecast downward against positive bias');
        }
        return `Detected bias=${verification.modelBiasC}°C; walk-forward MAE=${verification.modelMaeC}°C vs Persistence=${verification.persistenceMaeC}°C.`;
    });
    runCase('Scientific engine throughput benchmark (< 20ms)', 'performance', () => {
        const start = performance.now();
        const xs = Array.from({ length: 1800 }, (_, i) => Math.sin(i * 0.05));
        const ys = Array.from({ length: 1800 }, (_, i) => Math.cos(i * 0.05));
        pearsonCorrelation(xs, ys);
        const elapsed = performance.now() - start;
        if (elapsed > 20)
            throw new Error(`Exceeded 20ms budget: ${elapsed.toFixed(2)}ms`);
        return `1800-point correlation computed in ${elapsed.toFixed(2)} ms.`;
    });
    return results;
}
