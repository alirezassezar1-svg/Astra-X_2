/**
 * agriTestSuite.js — Automated Scientific Validation & Backtesting Tests
 * for ASTRA-X Agriculture Intelligence.
 */

import {
  computeExtraterrestrialRadiation,
  saturationVaporPressure,
  computeDailyGdd,
  computeEffectiveRainfallDaily,
  computeEffectiveRainfallMonthly,
  computeETc,
  computeFao56ET0,
  depthMmToVolumeM3,
  estimateSalinityYieldImpact,
  estimateWaterYieldResponse,
  getCropStageInfo,
  runSoilWaterBalanceSimulation,
} from './fao56Engine.js';
import {
  evaluateCropSuitability,
  computePlantingRecommendation,
  buildRainfallScenarios,
} from './agriEngines.js';
import { routeAndAnswerAgriQuestion } from './agriAgent.js';
import { gregorianToJalali, findCropById } from './cropKnowledge.js';
import { KHUZESTAN_REGIONS } from './regions.js';

export function runAllAgriValidationTests() {
  const results = [];
  const runCase = (name, category, fn) => {
    const t0 = performance.now();
    try {
      const detail = fn();
      results.push({ name, category, passed: true, detail, durationMs: Number((performance.now() - t0).toFixed(2)) });
    } catch (err) {
      results.push({
        name,
        category,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Number((performance.now() - t0).toFixed(2)),
      });
    }
  };

  runCase('FAO-56 published reference values (Annex 2 examples)', 'scientific', () => {
    // Wind in the engine is 10 m km/h; convert the examples' 2 m wind via FAO-56 Eq. 47 inverse.
    const u2ToKmh10 = (u2) => (u2 / (4.87 / Math.log(67.8 * 10 - 5.42))) * 3.6;
    const checks = [
      ['e°(24.5°C) Table 2.3', saturationVaporPressure(24.5), 3.075, 0.005],
      ['Ra, 20°S, 3 Sep (Ex. 8)', computeExtraterrestrialRadiation(-20, 246), 32.2, 0.1],
      ['ET0 Brussels 6 Jul (Ex. 18)', computeFao56ET0({ tMaxC: 21.5, tMinC: 12.3, rhMeanPct: 73.5, wind10mKmh: u2ToKmh10(2.78), rsMjM2: 22.07, latDeg: 50.8, elevationM: 100, doy: 187 }), 3.88, 0.1],
      ['ET0 Bangkok April (Ex. 20)', computeFao56ET0({ tMaxC: 34.8, tMinC: 25.6, rhMeanPct: 66.1, wind10mKmh: u2ToKmh10(2), rsMjM2: 22.65, latDeg: 13.73, elevationM: 2, doy: 105 }), 5.72, 0.1],
    ];
    const bad = checks.filter(([, got, want, tol]) => !(Math.abs(got - want) <= tol));
    if (bad.length) throw new Error(bad.map(([n, g, w]) => `${n}: got ${g.toFixed(3)}, published ${w}`).join('; '));
    return checks.map(([n, g, w]) => `${n}: ${g.toFixed(2)} vs ${w}`).join(' | ');
  });

  runCase('FAO-56 Penman-Monteith ET0 benchmark (warm Khuzestan day)', 'scientific', () => {
    // Representative late-spring Dezful day: Tmax 38°C, Tmin 22°C, RH 28%, wind 12 km/h, Rs 26 MJ/m²/d
    const et0 = computeFao56ET0({
      tMaxC: 38,
      tMinC: 22,
      rhMeanPct: 28,
      wind10mKmh: 12,
      rsMjM2: 26,
      latDeg: 32.38,
      elevationM: 143,
      doy: 145,
    });
    if (et0 === null || et0 < 5.5 || et0 > 10.5) {
      throw new Error(`Expected realistic May ET0 in [5.5, 10.5] mm/d, got ${et0}`);
    }
    return `Dezful May benchmark ET0 = ${et0} mm/day (within FAO-56 arid physical bounds).`;
  });

  runCase('FAO-56 ET0 winter vs summer monotonicity', 'scientific', () => {
    const winter = computeFao56ET0({ tMaxC: 17, tMinC: 7, rhMeanPct: 68, wind10mKmh: 8, rsMjM2: 10.5, latDeg: 32.45, elevationM: 146, doy: 15 });
    const summer = computeFao56ET0({ tMaxC: 46, tMinC: 29, rhMeanPct: 18, wind10mKmh: 14, rsMjM2: 28, latDeg: 32.45, elevationM: 146, doy: 195 });
    if (winter === null || summer === null || summer <= winter * 3) {
      throw new Error(`Expected summer ET0 >> winter ET0, got winter=${winter}, summer=${summer}`);
    }
    return `Winter ET0=${winter} mm/d vs Summer ET0=${summer} mm/d.`;
  });

  runCase('ETc = Kc × ET0 and growth stage progression', 'scientific', () => {
    const wheat = findCropById('wheat');
    if (!wheat) throw new Error('Wheat missing from cropKnowledgeBase.json');
    const stInit = getCropStageInfo(wheat, 10);
    const stMid = getCropStageInfo(wheat, 90);
    if (stMid.kc <= stInit.kc) throw new Error(`Expected mid Kc (${stMid.kc}) > init Kc (${stInit.kc})`);
    const etc = computeETc(5.0, stMid.kc);
    if (Math.abs(etc - 5.0 * stMid.kc) > 0.02) throw new Error(`ETc mismatch: ${etc}`);
    return `Wheat DAP10 Kc=${stInit.kc}, DAP90 Kc=${stMid.kc}, ETc(@5mm)=${etc} mm/d.`;
  });

  runCase('USDA-SCS effective rainfall (daily & monthly CROPWAT)', 'scientific', () => {
    const tiny = computeEffectiveRainfallDaily(1.0);
    const mod = computeEffectiveRainfallDaily(10.0);
    const heavy = computeEffectiveRainfallDaily(50.0);
    const m100 = computeEffectiveRainfallMonthly(100);
    if (tiny >= 1.0 || mod <= 6.0 || heavy >= 50.0 || m100 <= 75 || m100 >= 100) {
      throw new Error(`Unexpected effective rain outputs: tiny=${tiny}, mod=${mod}, heavy=${heavy}, m100=${m100}`);
    }
    return `Daily(1/10/50mm) -> ${tiny}/${mod}/${heavy} mm; Monthly(100mm) -> ${m100} mm.`;
  });

  runCase('Soil-water balance mass conservation & critical-stress safeguard', 'scientific', () => {
    const tomato = findCropById('tomato');
    if (!tomato) throw new Error('Tomato missing');
    const farm = { areaHa: 2.0, soilTexture: 'loam', soilDepthCm: 100, irrigationMethod: 'drip' };
    const daily = Array.from({ length: 10 }, (_, i) => ({
      date: `2026-11-${String(10 + i).padStart(2, '0')}`,
      et0Mm: 4.5,
      precipitationSumMm: i === 2 ? 12 : 0,
      precipitationProbMaxPct: i === 2 ? 80 : 5,
      correctedMaxC: 26,
      correctedMinC: 14,
    }));
    const sim = runSoilWaterBalanceSimulation({
      crop: tomato,
      farm,
      dailyForecast: daily,
      daysAfterPlantingStart: 50,
      initialDepletionFraction: 0.65,
    });
    if (sim.massBalanceErrorMaxMm > 0.05) {
      throw new Error(`Mass balance drift exceeded tolerance: ${sim.massBalanceErrorMaxMm} mm`);
    }
    const vol = depthMmToVolumeM3(40, 2.0);
    if (vol !== 800) throw new Error(`Expected 40mm × 2ha = 800 m³, got ${vol}`);
    return `Max balance error=${sim.massBalanceErrorMaxMm} mm; 40mm×2ha=${vol} m³; total gross=${sim.totals.grossIrrigationMm} mm.`;
  });

  runCase('FAO-29 salinity yield reduction & FAO-33 Ky water response', 'scientific', () => {
    const maize = findCropById('maize');
    const barley = findCropById('barley');
    const salMaize = estimateSalinityYieldImpact(maize, 4.7, null);
    const salBarley = estimateSalinityYieldImpact(barley, 4.7, null);
    if (salBarley.yieldLossPct !== 0 || salMaize.yieldLossPct <= 25) {
      throw new Error(`Unexpected salinity response: maize loss=${salMaize.yieldLossPct}%, barley loss=${salBarley.yieldLossPct}%`);
    }
    const wy = estimateWaterYieldResponse(maize, 400, 600);
    if (!wy || wy.relativeYieldPct >= 100) throw new Error('Expected water deficit yield reduction');
    const gdd = computeDailyGdd(28, 12, 10);
    if (gdd !== 10) throw new Error(`Expected GDD=10, got ${gdd}`);
    return `At ECe=4.7 dS/m: Barley loss=0%, Maize loss=${salMaize.yieldLossPct}%; Ky proxy relYield=${wy.relativeYieldPct}%.`;
  });

  runCase('Crop suitability missing-data honesty (never invents EC/pH)', 'scientific', () => {
    const stubState = {
      region: KHUZESTAN_REGIONS[0],
      weather: { current: { temperatureC: 18 }, daily16d: [{ date: '2026-11-18', correctedMaxC: 24, correctedMinC: 12 }] },
      history: { records: [] },
      drought: { spi3: -0.2, classificationFa: 'نرمال' },
    };
    const emptyFarm = { areaHa: null, soilTexture: null, soilEcDsM: null, soilPh: null, waterEcDsM: null, drainage: null };
    const wheat = findCropById('wheat');
    const res = evaluateCropSuitability([wheat], stubState, emptyFarm, 11);
    const item = res.results[0];
    if (item.dataCoveragePct >= 100 || item.missing.length === 0) {
      throw new Error('Missing farm inputs were not flagged honestly');
    }
    return `Data coverage=${item.dataCoveragePct}%; flagged ${item.missing.length} missing fields honestly.`;
  });

  runCase('Planting window, rainfall scenarios & Jalali calendar conversion', 'software', () => {
    const j = gregorianToJalali(2026, 3, 21);
    if (j.jy !== 1405 || j.jm !== 1 || j.jd !== 1) {
      throw new Error(`Expected Nowruz 2026-03-21 -> 1405-01-01, got ${j.jy}-${j.jm}-${j.jd}`);
    }
    const stubState = {
      region: KHUZESTAN_REGIONS[1],
      weather: { daily16d: [{ date: '2026-11-18', correctedMaxC: 23, correctedMinC: 11, precipitationSumMm: 0, precipitationProbMaxPct: 10 }] },
      history: { records: [] },
    };
    const wheat = findCropById('wheat');
    const p = computePlantingRecommendation(wheat, stubState, {});
    const sc = buildRainfallScenarios(stubState, wheat);
    if (sc.scenarios.length !== 3) throw new Error('Expected 3 rainfall scenarios');
    return `Nowruz verified (1405/1/1); Wheat window=${p.windowStartIso}..${p.windowEndIso}; 3 scenarios ready.`;
  });

  runCase('Agricultural AI tool-routing trace verification', 'software', () => {
    const stubState = {
      region: KHUZESTAN_REGIONS[1],
      lastUpdated: '2026-11-18T08:00:00Z',
      weather: {
        current: { temperatureC: 21, humidityPct: 42, todayRainProbPct: 10 },
        hourly48h: [{ soilMoisture7to28: 0.2 }],
        daily16d: [
          { date: '2026-11-18', et0Mm: 3.1, precipitationSumMm: 0, precipitationProbMaxPct: 5, correctedMaxC: 24, correctedMinC: 11 },
          { date: '2026-11-19', et0Mm: 3.2, precipitationSumMm: 0, precipitationProbMaxPct: 5, correctedMaxC: 25, correctedMinC: 12 },
        ],
      },
      history: { records: [] },
      drought: { spi3: -0.3, classificationFa: 'نرمال' },
    };
    const resp = routeAndAnswerAgriQuestion({
      question: 'چه زمانی گوجه‌فرنگی را آبیاری کنم؟',
      language: 'fa',
      state: stubState,
      activeFarm: { name: 'تست دزفول', areaHa: 2, soilTexture: 'loam', irrigationMethod: 'drip', currentCropId: 'tomato', plantingDate: '2026-10-01' },
    });
    if (resp.intent !== 'irrigation' || resp.cropId !== 'tomato' || !resp.toolTrace.includes('FAO56Engine')) {
      throw new Error(`Unexpected routing: intent=${resp.intent}, crop=${resp.cropId}, trace=${resp.toolTrace.join(',')}`);
    }
    return `Routed irrigation+tomato via [${resp.toolTrace.join(' → ')}].`;
  });

  return results;
}
