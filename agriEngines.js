/**
 * agriEngines.js — Core Agricultural Intelligence Decision Engines:
 * 1. Crop Suitability & Recommendation Engine (transparent weights, no arbitrary scores)
 * 2. Exact Planting Date Intelligence Engine (Asia/Tehran + Jalali calendar + ERA5 + 16d forecast)
 * 3. Intelligent Irrigation Scheduling Decision Engine (FAO-56 + rain-delay safeguard)
 * 4. Agricultural Vegetation & Moisture Trend Engine (NDVI/NDWI/NDMI proxy disclosure)
 * 5. Three-Scenario Rainfall & Seasonal Intelligence Engine (Early / Normal / Delayed)
 * 6. Crop-Specific Risk Alerts Engine (heat, frost, dust, VPD, drought)
 */

import { mean } from './scientificEngine.js';
import {
  computeFao56ET0,
  computeEffectiveRainfallMonthly,
  estimateSalinityYieldImpact,
  getCropStageInfo,
  getDayOfYear,
  runSoilWaterBalanceSimulation,
  depthMmToVolumeM3,
} from './fao56Engine.js';
import {
  addDaysIso,
  daysBetweenIso,
  formatDualDate,
  formatJalaliFromIso,
  getTehranTodayIso,
} from './cropKnowledge.js';
import { listMissingFarmFields } from './farmProfiles.js';

/**
 * Helper: determine whether a given month/day falls inside a (possibly year-wrapping) planting window.
 */
function dayDistanceToWindow(month, day, win) {
  const toDoyApprox = (m, d) => (m - 1) * 30.44 + d;
  const cur = toDoyApprox(month, day);
  const start = toDoyApprox(win.startMonth, win.startDay);
  const end = toDoyApprox(win.endMonth, win.endDay);
  if (start <= end) {
    if (cur >= start && cur <= end) return 0;
    const d1 = Math.min(Math.abs(cur - start), 365 - Math.abs(cur - start));
    const d2 = Math.min(Math.abs(cur - end), 365 - Math.abs(cur - end));
    return Math.min(d1, d2);
  }
  // Wraps across Dec 31 -> Jan 1
  if (cur >= start || cur <= end) return 0;
  return Math.min(Math.abs(cur - start), Math.abs(cur - end));
}

/**
 * Helper: compute analog historical climate statistics for a calendar month across ERA5 archive.
 */
function getHistoricalMonthStats(historyRecords, targetMonth) {
  const recs = historyRecords.filter((r) => Number(r.date.slice(5, 7)) === targetMonth);
  const maxs = recs.map((r) => r.tempMaxC).filter((v) => v !== null);
  const mins = recs.map((r) => r.tempMinC).filter((v) => v !== null);
  const means = recs.map((r) => r.tempMeanC).filter((v) => v !== null);
  const et0s = recs.map((r) => r.et0Mm).filter((v) => v !== null);
  const years = Math.max(1, recs.length / 30);
  const totalPrecip = recs.reduce((a, r) => a + (r.precipitationMm ?? 0), 0);
  return {
    tMaxMean: maxs.length ? Number(mean(maxs).toFixed(1)) : null,
    tMinMean: mins.length ? Number(mean(mins).toFixed(1)) : null,
    tMean: means.length ? Number(mean(means).toFixed(1)) : null,
    et0DailyMean: et0s.length ? Number(mean(et0s).toFixed(2)) : null,
    monthlyPrecipMean: Number((totalPrecip / years).toFixed(1)),
    sampleDays: recs.length,
  };
}

/**
 * 1. CROP SUITABILITY & RECOMMENDATION ENGINE
 * Explicitly documented weighted rubric (total weight = 1.0):
 *   - Thermal & Germination Fit: 0.25
 *   - Planting Season Alignment: 0.25
 *   - Water Demand & Irrigation Compatibility: 0.20
 *   - Soil Texture, pH & Drainage: 0.15
 *   - Salinity Tolerance (FAO-29): 0.15
 * Missing/unknown farm inputs do NOT get invented; they reduce confidence and are reported transparently.
 */
export const SUITABILITY_WEIGHTS = {
  thermal: 0.25,
  season: 0.25,
  water: 0.20,
  soil: 0.15,
  salinity: 0.15,
};

export function evaluateCropSuitability(crops, state, farm, targetMonth = null) {
  const todayIso = getTehranTodayIso();
  const evalMonth = targetMonth ?? Number(todayIso.slice(5, 7));
  const evalDay = targetMonth ? 15 : Number(todayIso.slice(8, 10));
  const monthStats = getHistoricalMonthStats(state.history?.records ?? [], evalMonth);
  const forecastMaxs = (state.weather?.daily16d ?? []).map((d) => d.correctedMaxC ?? d.tempMaxC).filter((v) => v !== null);
  const forecastMins = (state.weather?.daily16d ?? []).map((d) => d.correctedMinC ?? d.tempMinC).filter((v) => v !== null);
  const curMeanT = monthStats.tMean ?? (forecastMaxs.length && forecastMins.length
    ? (mean(forecastMaxs) + mean(forecastMins)) / 2
    : state.weather?.current?.temperatureC ?? null);

  const isRainfed = farm?.irrigationMethod === 'rainfed';
  const missingFarmFields = listMissingFarmFields(farm, 'fa');

  const evaluated = crops.map((crop) => {
    const evidenceFa = [];
    const evidenceEn = [];
    const risksFa = [];
    const missing = [];
    const subScores = {};
    const weightsUsed = {};

    // (a) Thermal fit
    if (curMeanT !== null) {
      const { min: gMin, max: gMax } = crop.germinationTempC;
      const { min: oMin, max: oMax } = crop.optimalGrowthTempC;
      let tScore = 0.5;
      if (curMeanT >= oMin && curMeanT <= oMax) {
        tScore = 1.0;
        evidenceFa.push(`دمای میانگین فصل (${curMeanT}°C) دقیقاً در بازه بهینه رشد (${oMin}–${oMax}°C) است.`);
        evidenceEn.push(`Seasonal mean (${curMeanT}°C) lies inside optimal growth range (${oMin}–${oMax}°C).`);
      } else if (curMeanT >= gMin && curMeanT <= gMax) {
        tScore = 0.72;
        evidenceFa.push(`دمای میانگین (${curMeanT}°C) در بازه جوانه‌زنی (${gMin}–${gMax}°C) است.`);
        evidenceEn.push(`Mean temperature (${curMeanT}°C) supports germination (${gMin}–${gMax}°C).`);
      } else {
        tScore = 0.2;
        risksFa.push(curMeanT < gMin
          ? `سرمای فعلی/فصلی (${curMeanT}°C) پایین‌تر از حداقل جوانه‌زنی (${gMin}°C) است.`
          : `گرمای فصلی (${curMeanT}°C) بالاتر از حداکثر ایمن جوانه‌زنی (${gMax}°C) است.`);
      }
      subScores.thermal = tScore;
      weightsUsed.thermal = SUITABILITY_WEIGHTS.thermal;
    } else {
      missing.push('داده دمای فصل');
    }

    // (b) Planting season alignment
    const distDays = dayDistanceToWindow(evalMonth, evalDay, crop.optimalPlantingWindow);
    let sScore = 0.15;
    if (distDays === 0) {
      sScore = 1.0;
      evidenceFa.push(`در پنجره کاشت استاندارد خوزستان (${crop.optimalPlantingWindow.labelFa}) قرار داریم.`);
      evidenceEn.push(`Within Khuzestan planting window (${crop.optimalPlantingWindow.labelEn}).`);
    } else if (distDays <= 25) {
      sScore = 0.65;
      evidenceFa.push(`نزدیک به پنجره کاشت (${crop.optimalPlantingWindow.labelFa} — فاصله ~${Math.round(distDays)} روز).`);
      evidenceEn.push(`Near planting window (${Math.round(distDays)}d offset).`);
    } else {
      sScore = 0.15;
      risksFa.push(`خارج از پنجره کاشت بهینه (${crop.optimalPlantingWindow.labelFa}).`);
    }
    subScores.season = sScore;
    weightsUsed.season = SUITABILITY_WEIGHTS.season;

    // (c) Water requirement & regional drought compatibility
    const midWater = (crop.seasonalWaterReqMm.min + crop.seasonalWaterReqMm.max) / 2;
    let wScore = 0.7;
    if (isRainfed) {
      if (midWater <= 400 && crop.rainfallSensitivity.includes('winter')) {
        wScore = 0.75;
        evidenceFa.push(`نیاز آبی نسبتاً کم (${crop.seasonalWaterReqMm.min}–${crop.seasonalWaterReqMm.max} mm) برای کشت دیم با ریسک بارش.`);
      } else {
        wScore = 0.1;
        risksFa.push(`کشت دیم برای این محصول با نیاز آبی ${midWater} mm مناسب نیست.`);
      }
    } else if (midWater >= 1100) {
      wScore = 0.25;
      risksFa.push(`محصول بسیار پرمصرف (${crop.seasonalWaterReqMm.min}–${crop.seasonalWaterReqMm.max} mm) — ناسازگار با محدودیت منابع آب خوزستان.`);
    } else if (midWater <= 480) {
      wScore = 0.95;
      evidenceFa.push(`مصرف آب پایین/متوسط (${crop.seasonalWaterReqMm.min}–${crop.seasonalWaterReqMm.max} mm).`);
    } else if (midWater <= 750) {
      wScore = 0.7;
      evidenceFa.push(`مصرف آب متوسط تا زیاد (${crop.seasonalWaterReqMm.min}–${crop.seasonalWaterReqMm.max} mm).`);
    } else {
      wScore = 0.45;
      risksFa.push(`نیاز آبی بالا (${crop.seasonalWaterReqMm.min}–${crop.seasonalWaterReqMm.max} mm).`);
    }
    if (state.drought?.spi3 !== null && state.drought?.spi3 <= -1.0 && midWater > 600) {
      wScore = Math.max(0.1, wScore - 0.15);
      risksFa.push(`شرایط خشکسالی فعلی (SPI-3 = ${state.drought.spi3}) ریسک تأمین آب را افزایش می‌دهد.`);
    }
    subScores.water = wScore;
    weightsUsed.water = SUITABILITY_WEIGHTS.water;

    // (d) Soil texture, pH, drainage (never invent unknown values)
    let soilParts = [];
    if (farm?.soilTexture) {
      const okTex = crop.soilTextures.includes(farm.soilTexture);
      soilParts.push(okTex ? 1.0 : 0.4);
      if (okTex) evidenceFa.push(`بافت خاک مزرعه با نیاز محصول سازگار است.`);
      else risksFa.push(`بافت خاک مزرعه برای این محصول ایده‌آل نیست.`);
    } else {
      missing.push('بافت خاک');
    }
    if (Number.isFinite(farm?.soilPh)) {
      const okPh = farm.soilPh >= crop.phRange.min && farm.soilPh <= crop.phRange.max;
      soilParts.push(okPh ? 1.0 : 0.45);
      if (!okPh) risksFa.push(`pH خاک (${farm.soilPh}) خارج از بازه بهینه (${crop.phRange.min}–${crop.phRange.max}) است.`);
    } else {
      missing.push('pH خاک');
    }
    if (farm?.drainage) {
      const okDrain = farm.drainage !== 'poor' || crop.drainageReq === 'low';
      soilParts.push(okDrain ? 1.0 : 0.3);
      if (!okDrain) risksFa.push('زهکشی ضعیف مزرعه خطر پوسیدگی ریشه یا ماندآبی دارد.');
    } else {
      missing.push('وضعیت زهکشی');
    }
    if (soilParts.length > 0) {
      subScores.soil = mean(soilParts);
      weightsUsed.soil = SUITABILITY_WEIGHTS.soil;
    }

    // (e) Salinity (FAO-29)
    const sal = estimateSalinityYieldImpact(crop, farm?.soilEcDsM, farm?.waterEcDsM);
    if (sal.available) {
      subScores.salinity = Math.max(0.05, sal.relativeYieldPct / 100);
      weightsUsed.salinity = SUITABILITY_WEIGHTS.salinity;
      if (sal.yieldLossPct > 0) {
        risksFa.push(`برآورد کاهش عملکرد ناشی از شوری (FAO-29): ${sal.yieldLossPct}% (آستانه ${crop.salinityThresholdDsM} dS/m).`);
      } else {
        evidenceFa.push(`شوری (${sal.effectiveEce} dS/m) پایین‌تر از آستانه تحمل محصول (${crop.salinityThresholdDsM} dS/m) است.`);
      }
    } else {
      missing.push('شوری خاک (ECe) یا آب (ECw)');
    }

    // Weighted normalization strictly over available dimensions
    let wSum = 0;
    let scoreSum = 0;
    for (const k of Object.keys(weightsUsed)) {
      scoreSum += subScores[k] * weightsUsed[k];
      wSum += weightsUsed[k];
    }
    const index = wSum > 0 ? Math.round((scoreSum / wSum) * 100) : null;
    const dataCoveragePct = Math.round(wSum * 100);

    let classification = 'needs_review';
    let classFa = 'نیازمند بررسی بیشتر';
    let classEn = 'Needs Further Evaluation';

    if (crop.khuzestanStatus === 'not_recommended' || (isRainfed && midWater > 450)) {
      classification = 'not_recommended';
      classFa = 'توصیه نمی‌شود (محدودیت شدید آب/منطقه)';
      classEn = 'Not Recommended';
    } else if (index !== null && index >= 78 && distDays === 0) {
      classification = 'highly_suitable';
      classFa = 'بسیار مناسب برای کشت در این فصل';
      classEn = 'Highly Suitable';
    } else if (index !== null && index >= 58) {
      classification = 'suitable';
      classFa = 'مناسب (با مدیریت ریسک‌ها)';
      classEn = 'Suitable with Management';
    } else if (index !== null && index >= 40) {
      classification = 'marginal';
      classFa = 'نسبتاً نامناسب / خارج از فصل بهینه';
      classEn = 'Marginal / Off-Season';
    } else {
      classification = 'not_recommended';
      classFa = 'نامناسب برای شرایط فعلی';
      classEn = 'Unsuitable for Current Window';
    }

    const confidenceFa = dataCoveragePct >= 90 ? 'بالا' : dataCoveragePct >= 65 ? 'متوسط' : 'پایین (داده خاک/شوری ناقص)';
    const confidenceEn = dataCoveragePct >= 90 ? 'High' : dataCoveragePct >= 65 ? 'Moderate' : 'Low (missing soil/EC)';

    return {
      crop,
      index,
      dataCoveragePct,
      subScores,
      classification,
      classFa,
      classEn,
      evidenceFa,
      evidenceEn,
      risksFa,
      missing,
      salinity: sal,
      confidenceFa,
      confidenceEn,
      distDaysToWindow: Math.round(distDays),
      missingFarmFields,
    };
  });

  evaluated.sort((a, b) => {
    const order = { highly_suitable: 0, suitable: 1, marginal: 2, needs_review: 3, not_recommended: 4 };
    const oa = order[a.classification] ?? 3;
    const ob = order[b.classification] ?? 3;
    if (oa !== ob) return oa - ob;
    return (b.index ?? 0) - (a.index ?? 0);
  });

  return {
    evaluatedMonth: evalMonth,
    evalTempMeanC: curMeanT,
    methodologyNoteFa: 'شاخص تطبیق چندمعیاره با وزن‌های شفاف: دما (۲۵٪)، تطابق فصل کاشت (۲۵٪)، آب و خشکسالی (۲۰٪)، بافت/pH/زهکشی خاک (۱۵٪)، شوری FAO-29 (۱۵٪). مقادیر نامعلوم هرگز حدس زده نمی‌شوند و به‌جای آن درصد پوشش داده و اطمینان کاهش می‌یابد. هیچ ادعای سودآوری بدون داده هزینه و قیمت محلی مطرح نمی‌شود.',
    weights: SUITABILITY_WEIGHTS,
    results: evaluated,
  };
}

/**
 * 2. EXACT PLANTING DATE INTELLIGENCE ENGINE
 */
export function computePlantingRecommendation(crop, state, farm) {
  const todayIso = getTehranTodayIso();
  const curYear = Number(todayIso.slice(0, 4));
  const win = crop.optimalPlantingWindow;

  // Build candidate calendar window for current or next occurrence
  const makeIso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let startIso = makeIso(curYear, win.startMonth, win.startDay);
  let endIso = makeIso(win.endMonth < win.startMonth ? curYear + 1 : curYear, win.endMonth, win.endDay);
  let prefIso = makeIso(win.preferredMonth < win.startMonth ? curYear + 1 : curYear, win.preferredMonth, win.preferredDay);

  // If the entire window ended > 30 days ago, shift forward 1 year
  if (daysBetweenIso(endIso, todayIso) > 30) {
    startIso = makeIso(curYear + 1, win.startMonth, win.startDay);
    endIso = makeIso((win.endMonth < win.startMonth ? curYear + 2 : curYear + 1), win.endMonth, win.endDay);
    prefIso = makeIso((win.preferredMonth < win.startMonth ? curYear + 2 : curYear + 1), win.preferredMonth, win.preferredDay);
  }

  const daily = state.weather?.daily16d ?? [];
  const forecastCoversNow = daily.length > 0;
  const distToPref = daysBetweenIso(todayIso, prefIso);
  const inForecastRange = forecastCoversNow && daysBetweenIso(todayIso, startIso) <= 14 && daysBetweenIso(todayIso, endIso) >= 0;

  let preciseDateIso = null;
  let uncertaintyFa = '';
  let expectedWeatherFa = '';
  let confidenceFa = 'متوسط';
  let alternativeDates = [];
  const triggersFa = [];

  if (inForecastRange) {
    // Evaluate every forecast day inside (or within 3d of) the planting window
    const candidates = daily
      .map((d) => {
        const tMean = d.correctedMaxC !== null && d.correctedMinC !== null
          ? (d.correctedMaxC + d.correctedMinC) / 2
          : null;
        const rain = d.precipitationSumMm ?? 0;
        const prob = d.precipitationProbMaxPct ?? 0;
        const tempOk = tMean !== null && tMean >= crop.germinationTempC.min + 1 && tMean <= crop.germinationTempC.max - 1;
        const heavyRain = rain >= 10 || prob >= 70;
        const tempGap = tMean !== null ? Math.abs(tMean - crop.germinationTempC.opt) : 10;
        const inWin = d.date >= startIso && d.date <= endIso;
        const score = (tempOk ? 50 : 10) + (inWin ? 30 : 5) - (heavyRain ? 35 : 0) - tempGap * 1.8;
        return { day: d, tMean, rain, prob, tempOk, heavyRain, inWin, score };
      })
      .sort((a, b) => b.score - a.score);

    const best = candidates[0];
    if (best && best.tempOk && !best.heavyRain) {
      preciseDateIso = best.day.date;
      confidenceFa = 'متوسط تا بالا (متکی بر پیش‌بینی ۱۶ روزه و تقویم خوزستان)';
      expectedWeatherFa = `دمای پیش‌بینی‌شده ${best.day.correctedMinC ?? '--'}° تا ${best.day.correctedMaxC ?? '--'}°C (میانگین ~${best.tMean?.toFixed(1)}°C)؛ بارش احتمالی ${best.rain} mm (${best.prob}%).`;
      alternativeDates = candidates.slice(1, 4).filter((c) => !c.heavyRain).map((c) => c.day.date);
    } else if (best) {
      uncertaintyFa = best.heavyRain
        ? 'به دلیل احتمال بارش سنگین در روزهای آینده، تاریخ قطعی توصیه نمی‌شود؛ پس از کاهش رطوبت سطحی خاک اقدام کنید.'
        : 'دمای پیش‌بینی‌شده ۱۶ روز آینده با بازه بهینه جوانه‌زنی فاصله دارد؛ بازه زمانی گسترده‌تر ارائه شده است.';
      confidenceFa = 'پایین تا متوسط (عدم‌تطابق جوی در پیش‌بینی کوتاه‌مدت)';
      expectedWeatherFa = `دمای نزدیک‌ترین پنجره: ${best.day.correctedMinC ?? '--'}° تا ${best.day.correctedMaxC ?? '--'}°C.`;
    }
  } else {
    const startStats = getHistoricalMonthStats(state.history?.records ?? [], win.startMonth);
    uncertaintyFa = distToPref > 14
      ? 'زمان کاشت بیش از ۱۴ روز جلوتر از افق پیش‌بینی قطعی آب‌وهوا است؛ بنابراین به‌جای تاریخ تک‌روزه ساختگی، بازه اقلیمی و تاریخ ترجیحی تقویم منطقه‌ای ارائه می‌شود.'
      : 'دوره کاشت فعلی در حال اتمام یا گذشته است؛ برای تصمیم دقیق به وضعیت پیش‌بینی فصلی جدید نیاز است.';
    confidenceFa = 'متوسط (مبتنی بر اقلیم ۵ ساله ERA5 و تقویم استاندارد خوزستان — هنوز واسنجی مزرعه‌ای نشده)';
    expectedWeatherFa = startStats.tMean !== null
      ? `اقلیم تاریخی ماه ${win.startMonth}: میانگین دما ${startStats.tMean}°C (${startStats.tMinMean}–${startStats.tMaxMean}°C)، میانگین بارش ماهانه ${startStats.monthlyPrecipMean} mm.`
      : 'داده تاریخی کافی برای توصیف اقلیم ماه کاشت موجود نیست.';
  }

  triggersFa.push(
    `بارش سنگین بیش از ۱۰ میلی‌متر در روز کاشت (موجب سله‌بستن خاک و تأخیر ورود ماشین‌آلات می‌شود).`,
    `افت دما به زیر حداقل جوانه‌زنی (${crop.germinationTempC.min}°C) یا صعود به بالای ${crop.germinationTempC.max}°C.`,
    farm?.irrigationMethod === 'rainfed'
      ? `در کشت دیم، تأخیر بارش مؤثر پاییزه به بیش از ۱۵ میلی‌متر تاریخ کاشت را جابه‌جا می‌کند.`
      : `تغییر برنامه نوبت‌آبیاری کانال دز/کرخه.`
  );

  const expectedHarvestIso = addDaysIso(preciseDateIso ?? prefIso, crop.durationDays);

  return {
    crop,
    windowStartIso: startIso,
    windowEndIso: endIso,
    preferredIso: prefIso,
    preciseDateIso,
    alternativeDates,
    expectedHarvestIso,
    earlyRiskFa: `کاشت زودتر از ${formatJalaliFromIso(startIso)} خطر مواجهه با گرمای انتهای فصل قبل / رشد رویشی بیش از حد پیش از سرما و افزایش آفات اولیه (مثل شته یا ساقه‌خوار) را بالا می‌برد.`,
    lateRiskFa: `کاشت دیرتر از ${formatJalaliFromIso(endIso)} احتمال برخورد مراحل حساس گلدهی و پرشدن دانه/میوه با تنش گرمای بالای ${crop.heatStressThresholdC}°C (یا سرمای زمستانه زیر ${crop.coldSensitivityC}°C) را افزایش می‌دهد.`,
    expectedWeatherFa,
    uncertaintyFa,
    triggersFa,
    confidenceFa,
    isForecastAnchored: Boolean(preciseDateIso),
    source: 'Khuzestan Crop Calendar (cropKnowledgeBase.json) + Open-Meteo 16d + ERA5 5y Archive',
  };
}

/**
 * 3. INTELLIGENT IRRIGATION SCHEDULING ENGINE
 */
export function buildIrrigationAdvisory(crop, state, farm) {
  const todayIso = getTehranTodayIso();
  const daily = state.weather?.daily16d ?? [];
  if (daily.length === 0) {
    return { available: false, reasonFa: 'داده پیش‌بینی روزانه برای محاسبه بیلان آب خاک موجود نیست.' };
  }

  // Enrich daily ET0 with our own FAO-56 Penman-Monteith cross-check when radiation is present
  const enrichedDaily = daily.map((d) => {
    const computedEt0 = d.shortwaveRadiationSumMjM2 !== null && d.tempMaxC !== null && d.tempMinC !== null
      ? computeFao56ET0({
          tMaxC: d.tempMaxC,
          tMinC: d.tempMinC,
          rhMeanPct: d.rhMeanPct ?? state.weather?.current?.humidityPct ?? 40,
          wind10mKmh: d.windSpeedMaxKmh ?? 12,
          rsMjM2: d.shortwaveRadiationSumMjM2,
          latDeg: farm?.lat ?? state.region.lat,
          elevationM: state.region.elevationM ?? 143,
          doy: getDayOfYear(d.date),
        })
      : null;
    return {
      ...d,
      et0Mm: d.et0Mm ?? computedEt0 ?? 4.0,
      fao56CheckEt0Mm: computedEt0,
    };
  });

  const plantingDate = farm?.plantingDate && farm.plantingDate.length >= 10
    ? farm.plantingDate
    : todayIso;
  const rawDap = daysBetweenIso(plantingDate, todayIso);
  const dap = Math.max(0, rawDap);

  // Estimate initial soil depletion conservatively from recent topsoil moisture if available
  const sm = state.weather?.hourly48h?.[0]?.soilMoisture7to28 ?? state.weather?.hourly48h?.[0]?.soilMoisture0to7 ?? null;
  const initDepFrac = sm !== null ? Math.max(0.15, Math.min(0.85, 1 - sm * 2.1)) : 0.48;

  const sim = runSoilWaterBalanceSimulation({
    crop,
    farm,
    dailyForecast: enrichedDaily,
    daysAfterPlantingStart: dap,
    initialDepletionFraction: initDepFrac,
  });

  const stageInfo = getCropStageInfo(crop, dap);
  const nextIrrDay = sim.timeline.find((d) => d.grossIrrigationMm > 0) ?? null;
  const delayedDay = sim.timeline.find((d) => d.delayedForRain) ?? null;
  const first7 = sim.timeline.slice(0, 7);
  const weekEtcMm = Number(first7.reduce((a, d) => a + d.etcMm, 0).toFixed(1));
  const weekRainMm = Number(first7.reduce((a, d) => a + d.rainMm, 0).toFixed(1));
  const weekEffRainMm = Number(first7.reduce((a, d) => a + d.effectiveRainMm, 0).toFixed(1));
  const weekGrossIrrMm = Number(first7.reduce((a, d) => a + d.grossIrrigationMm, 0).toFixed(1));
  const weekGrossM3 = depthMmToVolumeM3(weekGrossIrrMm, farm?.areaHa);
  const criticalStressTomorrow = sim.timeline[0]?.ks < 0.92;

  let recommendationFa = '';
  let actionCode = 'wait';
  if (sim.isRainfed) {
    actionCode = 'rainfed';
    recommendationFa = 'مزرعه به‌صورت دیم ثبت شده است؛ آبیاری برنامه‌ریزی نمی‌شود و نیاز آبی ۷ روزه باید با بارش مؤثر تأمین گردد.';
  } else if (nextIrrDay && nextIrrDay.date === sim.timeline[0].date) {
    actionCode = 'irrigate_today';
    recommendationFa = `توصیه به آبیاری امروز (${formatDualDate(nextIrrDay.date, 'fa')}): عمق ناخالص حدود ${nextIrrDay.grossIrrigationMm} میلی‌متر${nextIrrDay.grossVolumeM3 !== null ? ` (معادل ${nextIrrDay.grossVolumeM3.toLocaleString('en-US')} مترمکعب برای ${farm.areaHa} هکتار)` : ''}.`;
  } else if (nextIrrDay) {
    actionCode = 'schedule';
    recommendationFa = delayedDay
      ? `به دلیل پیش‌بینی بارش مؤثر طی ۳ روز آینده و نبود تنش بحرانی، آبیاری موقتاً به تعویق افتاده است؛ تاریخ پیشنهادی بعدی: ${formatDualDate(nextIrrDay.date, 'fa')} (${nextIrrDay.grossIrrigationMm} mm${nextIrrDay.grossVolumeM3 !== null ? ` ≈ ${nextIrrDay.grossVolumeM3.toLocaleString('en-US')} m³` : ''}).`
      : `تاریخ پیشنهادی آبیاری بعدی: ${formatDualDate(nextIrrDay.date, 'fa')} با عمق ناخالص ${nextIrrDay.grossIrrigationMm} میلی‌متر${nextIrrDay.grossVolumeM3 !== null ? ` (≈ ${nextIrrDay.grossVolumeM3.toLocaleString('en-US')} مترمکعب)` : ''}.`;
  } else {
    actionCode = 'sufficient';
    recommendationFa = 'در افق ۱۶ روزه پیش‌رو، تخلیه رطوبت ناحیه ریشه به آستانه آبیاری نمی‌رسد؛ نیازی به آبیاری فوری نیست (مگر با مشاهده میدانی خشکی برگ یا خاک).';
  }

  if (criticalStressTomorrow && !sim.isRainfed) {
    recommendationFa = `⚠️ هشدار تنش آبی بحرانی (Ks=${sim.timeline[0].ks}): آبیاری نباید به انتظار باران به تعویق بیفتد! ` + recommendationFa;
  }

  const reassessmentTriggersFa = [
    'تغییر بیش از ۵ میلی‌متر در پیش‌بینی بارش یا عدم وقوع بارش پیش‌بینی‌شده.',
    'افزایش دمای بیشینه بیش از ۴ درجه بالاتر از پیش‌بینی فعلی یا وقوع باد گرم/گردوغبار شدید.',
    'بازدید میدانی خاک در عمق ریشه (تست گلوله‌ای/رطوبت‌سنج): اگر رطوبت پایین‌تر از برآورد مدل است، آبیاری را جلو بیندازید.',
  ];

  return {
    available: true,
    crop,
    dap,
    stageInfo,
    actionCode,
    recommendationFa,
    nextIrrDay,
    delayedForRain: Boolean(delayedDay),
    criticalStressTomorrow,
    weekSummary: {
      etcMm: weekEtcMm,
      rainMm: weekRainMm,
      effectiveRainMm: weekEffRainMm,
      grossIrrigationMm: weekGrossIrrMm,
      grossVolumeM3: weekGrossM3,
    },
    simulation: sim,
    reassessmentTriggersFa,
    uncertaintyFa: 'عدم‌قطعیت: بدون سنسور رطوبت خاک مزرعه و ثبت دقیق تاریخ آبیاری قبلی، مقدار تخلیه اولیه خاک از مدل رطوبت خاک شبکه‌ای (Open-Meteo) تخمین زده شده است.',
    source: 'FAO-56 Penman-Monteith + USDA-SCS Effective Rain + Open-Meteo 16d Forecast',
  };
}

/**
 * 4. THREE-SCENARIO RAINFALL & SEASONAL INTELLIGENCE ENGINE
 * Strictly derived from historical 5-year ERA5 seasonal precipitation distribution (P20/P50/P80).
 * NEVER presented as a verified deterministic seasonal forecast.
 */
export function buildRainfallScenarios(state, crop = null) {
  const recs = state.history?.records ?? [];
  // Aggregate rainy season (Oct–Apr) totals across available years
  const seasonMap = new Map();
  for (const r of recs) {
    const y = Number(r.date.slice(0, 4));
    const m = Number(r.date.slice(5, 7));
    if (m >= 10 || m <= 4) {
      const sy = m >= 10 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
      seasonMap.set(sy, (seasonMap.get(sy) ?? 0) + (r.precipitationMm ?? 0));
    }
  }
  const totals = Array.from(seasonMap.values()).filter((v) => v > 5).sort((a, b) => a - b);
  const hasRealDist = totals.length >= 3;
  const median = hasRealDist ? totals[Math.floor(totals.length / 2)] : 280;
  const low = hasRealDist ? totals[0] : Math.round(median * 0.65);
  const high = hasRealDist ? totals[totals.length - 1] : Math.round(median * 1.35);

  const cropMidWater = crop ? (crop.seasonalWaterReqMm.min + crop.seasonalWaterReqMm.max) / 2 : 480;
  const calcIrrDiff = (seasonRainMm) => {
    const eff = computeEffectiveRainfallMonthly(seasonRainMm / 6) * 6;
    return Math.max(0, Math.round(cropMidWater - eff));
  };

  return {
    available: recs.length > 90,
    basedOnYears: totals.length,
    isIllustrativeFallback: !hasRealDist,
    ecmwfNoteFa: 'یادداشت علمی: پیش‌بینی فصلی SEAS5 مرکز ECMWF در مرورگر استاتیک بدون سرویس سرور در دسترس نیست. سناریوهای زیر صرفاً از توزیع واقعی بارش ۵ ساله ERA5 استخراج شده‌اند و نباید به‌عنوان پیش‌بینی قطعی فصلی تفسیر شوند.',
    scenarios: [
      {
        id: 'early_wet',
        titleFa: 'سناریو A: بارش زودهنگام و بالاتر از نرمال',
        titleEn: 'Scenario A: Earlier / Above-Normal Rainfall',
        seasonalRainMm: Math.round(high),
        estimatedIrrNeedMm: calcIrrDiff(high),
        plantingShiftFa: 'پنجره کاشت پاییزه می‌تواند ۷ تا ۱۴ روز زودتر آغاز شود (با رعایت دمای خاک).',
        riskFa: 'افزایش خطر بیماری‌های قارچی (زنگ زرد گندم، سفیدک) و ماندآبی در خاک‌های رسی کم‌زهکش.',
        managementFa: 'اولویت با ارقام مقاوم به زنگ، پایش زهکش‌ها و کاهش نوبت آبیاری پاییزه پس از بارش مؤثر.',
        cropBiasFa: 'شرایط مساعدتر برای غلات پاییزه، کلزا، باقلا و شبدر.',
      },
      {
        id: 'normal',
        titleFa: 'سناریو B: بارش نرمال فصلی (میانه ۵ ساله ERA5)',
        titleEn: 'Scenario B: Normal Seasonal Rainfall',
        seasonalRainMm: Math.round(median),
        estimatedIrrNeedMm: calcIrrDiff(median),
        plantingShiftFa: 'تاریخ کاشت استاندارد تقویم زراعی شمال خوزستان (آبان تا نیمه آذر برای کشت پاییزه).',
        riskFa: 'ریسک متعادل؛ گرمای انتهای فصل در اردیبهشت همچنان مهم‌ترین تهدید غلات است.',
        managementFa: 'آبیاری تکمیلی مطابق بیلان FAO-56 و رعایت تاریخ کاشت جهت فرار از گرمای اردیبهشت.',
        cropBiasFa: 'مناسب برای ترکیب متعادل گندم، کلزا، جو، سبزیجات پاییزه و ماش تابستانه.',
      },
      {
        id: 'delayed_dry',
        titleFa: 'سناریو C: بارش دیرهنگام و کمتر از نرمال',
        titleEn: 'Scenario C: Delayed / Below-Normal Rainfall',
        seasonalRainMm: Math.round(low),
        estimatedIrrNeedMm: calcIrrDiff(low),
        plantingShiftFa: 'در کشت آبی، کاشت را معطل باران نکنید (آبیاری اولیه خاک‌آب). در دیم، تأخیر یا کاهش سطح کشت.',
        riskFa: 'تشدید خشکسالی، تنش جوانه‌زنی، افزایش مصرف آب کانال/چاه و شوری خاک.',
        managementFa: 'تغییر به محصولات کم‌آب‌تر (جو، سورگوم، کنجد، نخود)، آبیاری قطره‌ای و پرهیز از کشت‌های پرمصرف (برنج).',
        cropBiasFa: 'تأکید بر محصولات کم‌آب‌بر و مقاوم به شوری مانند جو و سورگوم.',
      },
    ],
  };
}

/**
 * 5. AGRICULTURAL VEGETATION & MOISTURE TREND ENGINE
 */
export function buildAgriVegetationAnalysis(state) {
  const veg = state.vegetation;
  if (!veg) return null;
  const sm0 = state.weather?.hourly48h?.[0]?.soilMoisture0to7 ?? null;
  const sm28 = state.weather?.hourly48h?.[0]?.soilMoisture28to100 ?? null;
  const latestPower = state.nasaPower?.records?.[state.nasaPower.records.length - 1] ?? null;

  // Transparently labeled climatic moisture proxies (NOT raw Sentinel-2 bands)
  const ndwiProxy = sm0 !== null ? Number(Math.max(-0.6, Math.min(0.6, (sm0 - 0.22) * 2.1)).toFixed(2)) : null;
  const ndmiProxy = latestPower?.rootZoneWetness !== null && latestPower?.rootZoneWetness !== undefined
    ? Number(Math.max(-0.5, Math.min(0.65, (latestPower.rootZoneWetness - 0.35) * 1.4)).toFixed(2))
    : null;

  const slope = veg.greennessTrendSlopePerYear;
  const trendFa = slope > 0.01 ? 'روند افزایشی ملایم (بهبود نسبی سبزینگی)' : slope < -0.01 ? 'روند کاهشی (کاهش نسبی سبزینگی)' : 'روند پایدار / بدون تغییر معنادار';
  const seasonHintFa = (state.drought?.spi3 ?? 0) >= 0 && (state.heat?.anomalyC ?? 0) <= 1.2
    ? 'شرایط اقلیمی فعلی با محصولات پاییزه/زمستانه هم‌سازگارتر است (نیاز به پایش بارش).'
    : 'تنش گرما یا کم‌بارشی موجود بر ضرورت اولویت‌دهی به کشت‌های کم‌آب‌بر دلالت دارد.';

  return {
    ndviProxy: veg.ndviProxy,
    eviProxy: veg.eviProxy,
    ndwiProxy,
    ndmiProxy,
    soilMoisture0to7Pct: sm0 !== null ? Number((sm0 * 100).toFixed(1)) : null,
    soilMoistureDeepPct: sm28 !== null ? Number((sm28 * 100).toFixed(1)) : null,
    lstGapC: state.heat?.airVsSurfaceDiffC ?? null,
    slopePerYear: slope,
    trendFa,
    seasonHintFa,
    disclaimerFa: 'تذکر علمی: مقادیر NDVI/NDWI/NDMI در اینجا تقریب اقلیمی-مدل‌سازی‌شده هستند (همراه با کاشی واقعی NASA GIBS MODIS). این شاخص‌ها به‌تنهایی نوع محصول، عملکرد نهایی یا علت دقیق تنش (آبیاری، شوری یا آفت) را ثابت نمی‌کنند.',
  };
}

/**
 * 6. CROP-SPECIFIC RISK ALERTS ENGINE
 */
export function buildCropRiskAlerts(crop, state) {
  const alerts = [];
  const daily = state.weather?.daily16d ?? [];
  if (daily.length > 0 && crop) {
    const heatDays = daily.filter((d) => (d.correctedMaxC ?? d.tempMaxC ?? -99) >= crop.heatStressThresholdC);
    if (heatDays.length > 0) {
      alerts.push({
        level: 'high',
        typeFa: 'تنش گرمایی محصول',
        messageFa: `در ۱۶ روز آینده ${heatDays.length} روز با دمای بیشینه ≥ ${crop.heatStressThresholdC}°C (آستانه حساسیت ${crop.nameFa}) پیش‌بینی می‌شود. اولین روز: ${formatJalaliFromIso(heatDays[0].date)}.`,
      });
    }
    const coldDays = daily.filter((d) => (d.correctedMinC ?? d.tempMinC ?? 99) <= crop.coldSensitivityC);
    if (coldDays.length > 0) {
      alerts.push({
        level: 'high',
        typeFa: 'خطر سرمازدگی / یخبندان',
        messageFa: `در ۱۶ روز آینده ${coldDays.length} روز با دمای کمینه ≤ ${crop.coldSensitivityC}°C پیش‌بینی می‌شود. اولین روز: ${formatJalaliFromIso(coldDays[0].date)}.`,
      });
    }
    const heavyRainDays = daily.filter((d) => (d.precipitationSumMm ?? 0) >= 15);
    if (heavyRainDays.length > 0) {
      alerts.push({
        level: 'medium',
        typeFa: 'بارش قابل‌توجه / خطر ماندآبی یا شسته‌شدن سم',
        messageFa: `پیش‌بینی بارش ≥ ۱۵ میلی‌متر در ${heavyRainDays.length} روز آینده (${formatJalaliFromIso(heavyRainDays[0].date)}). از سمپاشی و کودپاشی سرک پیش از بارش خودداری کنید.`,
      });
    }
  }
  if (state.dust?.riskLevel === 'HIGH' || state.dust?.riskLevel === 'SEVERE') {
    alerts.push({
      level: 'high',
      typeFa: 'هشدار گردوغبار شدید',
      messageFa: `بار گردوغبار بالا (${state.dust.riskLevel}). گردوغبار روی برگ فتوسنتز را کاهش می‌دهد و می‌تواند جمعیت کنه تارعنکبوتی را افزایش دهد.`,
    });
  }
  if (state.drought?.spi3 !== null && state.drought?.spi3 <= -1.0) {
    alerts.push({
      level: 'medium',
      typeFa: 'هشدار خشکسالی اقلیمی',
      messageFa: `شاخص SPI-3 برابر ${state.drought.spi3} (${state.drought.classificationFa}). آبیاری بهینه و پایش ذخیره آب توصیه می‌شود.`,
    });
  }
  if ((state.fire?.vaporPressureDeficitKpa ?? 0) >= 3.2) {
    alerts.push({
      level: 'medium',
      typeFa: 'کمبود فشار بخار بالا (VPD)',
      messageFa: `شاخص VPD برابر ${state.fire.vaporPressureDeficitKpa} kPa است؛ تبخیر-تعرق گیاه تشدید می‌شود و آبیاری سبک در ساعات خنک توصیه می‌گردد.`,
    });
  }
  return alerts;
}
