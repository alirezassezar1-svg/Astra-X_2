/**
 * fao56Engine.js — Pure scientific implementation of:
 * - FAO-56 Penman-Monteith daily reference evapotranspiration (ET0)
 * - Dynamic crop coefficient (Kc) by growth stage (init, dev, mid, late)
 * - Crop evapotranspiration (ETc = Kc × ET0)
 * - USDA-SCS effective rainfall (equivalent to CROPWAT method)
 * - Daily root-zone soil water balance (TAW, RAW, Dr, Ks, net & gross irrigation)
 * - Field volume conversion (mm × ha × 10 = m³)
 * - Growing Degree Days (GDD)
 * - FAO-29 soil salinity yield reduction
 * - Simplified FAO-33 water-yield response proxy (NOT full AquaCrop simulation)
 */

import { SOIL_TEXTURES, IRRIGATION_METHODS } from './farmProfiles.js';

/**
 * Day of year (1..366) from ISO date string YYYY-MM-DD.
 */
export function getDayOfYear(isoDate) {
  const dt = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  const start = new Date(Date.UTC(dt.getUTCFullYear(), 0, 0));
  return Math.floor((dt.getTime() - start.getTime()) / 86400_000);
}

/**
 * Saturation vapor pressure e°(T) in kPa (FAO-56 Eq. 11).
 */
export function saturationVaporPressure(tempC) {
  return 0.6108 * Math.exp((17.27 * tempC) / (tempC + 237.3));
}

/**
 * Extraterrestrial radiation Ra (MJ/m²/day) — FAO-56 Eq. 21-25.
 */
export function computeExtraterrestrialRadiation(latDeg, doy) {
  const phi = (latDeg * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos(((2 * Math.PI) / 365) * doy);
  const solarDec = 0.409 * Math.sin(((2 * Math.PI) / 365) * doy - 1.39);
  const cosWs = Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(solarDec)));
  const ws = Math.acos(cosWs);
  const Gsc = 0.0820; // MJ/m²/min
  return ((24 * 60) / Math.PI) * Gsc * dr * (
    ws * Math.sin(phi) * Math.sin(solarDec) +
    Math.cos(phi) * Math.cos(solarDec) * Math.sin(ws)
  );
}

/**
 * FAO-56 Penman-Monteith Daily ET0 (mm/day), Equation 6.
 * Inputs:
 *   tMaxC, tMinC: °C
 *   rhMeanPct: % (or computed from tMin/tMax if unavailable -> conservative fallback flagged)
 *   wind10mKmh: km/h at 10m height (converted to u2 m/s via FAO-56 Eq. 47)
 *   rsMjM2: solar radiation in MJ/m²/day
 *   latDeg: latitude in decimal degrees
 *   elevationM: altitude in meters
 *   doy: day of year (1..366)
 */
export function computeFao56ET0({
  tMaxC,
  tMinC,
  rhMeanPct,
  wind10mKmh,
  rsMjM2,
  latDeg,
  elevationM = 143,
  doy,
}) {
  if (!Number.isFinite(tMaxC) || !Number.isFinite(tMinC) || !Number.isFinite(rsMjM2)) {
    return null;
  }
  const tMean = (tMaxC + tMinC) / 2;
  // Atmospheric pressure P (kPa) — FAO-56 Eq. 7
  const P = 101.3 * Math.pow((293 - 0.0065 * elevationM) / 293, 5.26);
  // Psychrometric constant gamma (kPa/°C) — FAO-56 Eq. 8
  const gamma = 0.000665 * P;
  // Slope of saturation vapor pressure curve delta (kPa/°C) — FAO-56 Eq. 13
  const delta = (4098 * saturationVaporPressure(tMean)) / Math.pow(tMean + 237.3, 2);

  // Saturation vapor pressure es (kPa) — FAO-56 Eq. 12
  const esMax = saturationVaporPressure(tMaxC);
  const esMin = saturationVaporPressure(tMinC);
  const es = (esMax + esMin) / 2;
  // Actual vapor pressure ea (kPa) — Eq. 19 or dew-point approximation (Tmin) if RH missing
  const ea = Number.isFinite(rhMeanPct)
    ? Math.min(es, es * (Math.max(5, Math.min(100, rhMeanPct)) / 100))
    : Math.min(es, saturationVaporPressure(tMinC));

  // Wind speed at 2m height (m/s) — FAO-56 Eq. 47 (defaults to 2.0 m/s if missing per FAO-56 §3.3)
  const u10Ms = Number.isFinite(wind10mKmh) ? Math.max(0.2, wind10mKmh / 3.6) : 2.5;
  const u2 = u10Ms * (4.87 / Math.log(67.8 * 10 - 5.42));

  // Extraterrestrial radiation Ra (MJ/m²/day) — FAO-56 Eq. 21
  const phi = (latDeg * Math.PI) / 180;
  const Ra = computeExtraterrestrialRadiation(latDeg, doy);
  // Clear-sky radiation Rso — FAO-56 Eq. 37
  const Rso = Math.max(0.1, (0.75 + 2e-5 * elevationM) * Ra);
  // Net shortwave radiation Rns (albedo = 0.23) — Eq. 38
  const Rns = (1 - 0.23) * Math.max(0, rsMjM2);
  // Net longwave radiation Rnl — Eq. 39
  const sigma = 4.903e-9; // MJ K^-4 m^-2 day^-1
  const tMaxK = tMaxC + 273.16;
  const tMinK = tMinC + 273.16;
  const rsRatio = Math.max(0.25, Math.min(1.0, rsMjM2 / Rso));
  const Rnl = sigma * ((Math.pow(tMaxK, 4) + Math.pow(tMinK, 4)) / 2) *
    (0.34 - 0.14 * Math.sqrt(Math.max(0.01, ea))) *
    (1.35 * rsRatio - 0.35);
  const Rn = Rns - Rnl;

  // FAO-56 Eq. 6 (daily G = 0)
  const numerator = 0.408 * delta * Rn + gamma * (900 / (tMean + 273)) * u2 * Math.max(0, es - ea);
  const denominator = delta + gamma * (1 + 0.34 * u2);
  const et0 = Math.max(0, numerator / denominator);
  return Number(et0.toFixed(2));
}

/**
 * Computes crop growth stage, dynamic Kc, and root depth for a given day after planting (DAP).
 */
export function getCropStageInfo(crop, daysAfterPlanting) {
  const { init, dev, mid, late } = crop.growthStages;
  const total = init + dev + mid + late;
  const d = Math.max(0, daysAfterPlanting);
  const rInit = crop.rootDepthM.init;
  const rMax = crop.rootDepthM.max;

  if (d <= init) {
    return {
      stage: 'initial',
      stageFa: 'استقرار اولیه',
      stageEn: 'Initial Establishment',
      kc: crop.kc.ini,
      rootDepthM: rInit,
      progressPct: Math.round((Math.min(d, total) / total) * 100),
      daysRemaining: Math.max(0, total - d),
    };
  }
  if (d <= init + dev) {
    const frac = (d - init) / Math.max(1, dev);
    return {
      stage: 'development',
      stageFa: 'رشد رویشی',
      stageEn: 'Crop Development',
      kc: Number((crop.kc.ini + frac * (crop.kc.mid - crop.kc.ini)).toFixed(3)),
      rootDepthM: Number((rInit + frac * (rMax - rInit)).toFixed(2)),
      progressPct: Math.round((Math.min(d, total) / total) * 100),
      daysRemaining: Math.max(0, total - d),
    };
  }
  if (d <= init + dev + mid) {
    return {
      stage: 'mid',
      stageFa: 'اوج رشد / گلدهی و پرشدن',
      stageEn: 'Mid-Season (Peak)',
      kc: crop.kc.mid,
      rootDepthM: rMax,
      progressPct: Math.round((Math.min(d, total) / total) * 100),
      daysRemaining: Math.max(0, total - d),
    };
  }
  if (d <= total) {
    const frac = (d - init - dev - mid) / Math.max(1, late);
    return {
      stage: 'late',
      stageFa: 'رسیدگی و برداشت',
      stageEn: 'Late Season / Ripening',
      kc: Number((crop.kc.mid + frac * (crop.kc.end - crop.kc.mid)).toFixed(3)),
      rootDepthM: rMax,
      progressPct: Math.round((Math.min(d, total) / total) * 100),
      daysRemaining: Math.max(0, total - d),
    };
  }
  return {
    stage: 'post_harvest',
    stageFa: 'پایان دوره / آماده برداشت',
    stageEn: 'Maturity / Post-Harvest',
    kc: crop.kc.end,
    rootDepthM: rMax,
    progressPct: 100,
    daysRemaining: 0,
  };
}

/**
 * Daily USDA-SCS / CROPWAT-style effective rainfall estimate (mm/day).
 * Small showers (<2 mm) mostly evaporate from canopy/soil surface; very heavy showers incur runoff.
 */
export function computeEffectiveRainfallDaily(precipMm) {
  if (!Number.isFinite(precipMm) || precipMm <= 0) return 0;
  if (precipMm < 2.0) return Number((precipMm * 0.15).toFixed(2));
  if (precipMm <= 12.0) return Number((precipMm * 0.8).toFixed(2));
  if (precipMm <= 35.0) return Number((9.6 + (precipMm - 12.0) * 0.65).toFixed(2));
  return Number((24.55 + (precipMm - 35.0) * 0.35).toFixed(2));
}

/**
 * Monthly USDA-SCS effective rainfall (FAO CROPWAT formula, mm/month).
 */
export function computeEffectiveRainfallMonthly(monthlyPrecipMm) {
  if (!Number.isFinite(monthlyPrecipMm) || monthlyPrecipMm <= 0) return 0;
  if (monthlyPrecipMm <= 250) {
    return Number(((monthlyPrecipMm * (125 - 0.2 * monthlyPrecipMm)) / 125).toFixed(1));
  }
  return Number((125 + 0.1 * monthlyPrecipMm).toFixed(1));
}

/**
 * Computes daily crop evapotranspiration ETc = Kc × ET0 (mm/day).
 */
export function computeETc(et0Mm, kc) {
  if (!Number.isFinite(et0Mm) || !Number.isFinite(kc)) return 0;
  return Number(Math.max(0, et0Mm * kc).toFixed(2));
}

/**
 * Converts irrigation depth (mm) over area (ha) to water volume (m³).
 * 1 mm over 1 ha = 10 m³.
 */
export function depthMmToVolumeM3(depthMm, areaHa) {
  if (!Number.isFinite(depthMm) || !Number.isFinite(areaHa) || areaHa <= 0) return null;
  return Math.round(depthMm * areaHa * 10);
}

/**
 * Growing Degree Days (GDD) using daily Tmax/Tmin & base temperature.
 */
export function computeDailyGdd(tMaxC, tMinC, baseTempC, upperCapC = 36) {
  if (!Number.isFinite(tMaxC) || !Number.isFinite(tMinC)) return 0;
  const effMax = Math.min(tMaxC, upperCapC);
  const effMin = Math.max(tMinC, baseTempC);
  return Number(Math.max(0, (effMax + effMin) / 2 - baseTempC).toFixed(1));
}

/**
 * FAO-29 Salinity Yield Reduction (Ayers & Westcot, 1985).
 * ECe in dS/m. If soil ECe is null, can optionally flag ECw × 1.5 leaching assumption.
 */
export function estimateSalinityYieldImpact(crop, soilEcDsM, waterEcDsM) {
  let effectiveEce = null;
  let basis = 'none';
  if (Number.isFinite(soilEcDsM)) {
    effectiveEce = soilEcDsM;
    basis = 'measured_soil_ECe';
  } else if (Number.isFinite(waterEcDsM)) {
    // Standard FAO-29 leaching factor ~0.15 -> ECe ≈ 1.5 * ECw
    effectiveEce = Number((waterEcDsM * 1.5).toFixed(2));
    basis = 'estimated_from_water_ECw_x1.5';
  }
  if (effectiveEce === null) {
    return { available: false, relativeYieldPct: null, yieldLossPct: null, effectiveEce: null, basis: 'unknown' };
  }
  const thresh = crop.salinityThresholdDsM;
  const slope = crop.salinitySlopePctPerDsM;
  const loss = effectiveEce <= thresh ? 0 : Math.min(100, (effectiveEce - thresh) * slope);
  return {
    available: true,
    effectiveEce,
    thresholdDsM: thresh,
    yieldLossPct: Number(loss.toFixed(1)),
    relativeYieldPct: Number((100 - loss).toFixed(1)),
    basis,
  };
}

/**
 * Simplified FAO-33 Yield Response to Water (AquaCrop conceptual proxy, NOT full AquaCrop).
 * 1 - Ya/Ym = Ky * (1 - ETa/ETc)
 */
export function estimateWaterYieldResponse(crop, seasonalEtaMm, seasonalEtcMm) {
  if (!Number.isFinite(seasonalEtaMm) || !Number.isFinite(seasonalEtcMm) || seasonalEtcMm <= 0) {
    return null;
  }
  const ratio = Math.min(1, Math.max(0, seasonalEtaMm / seasonalEtcMm));
  const lossFrac = Math.min(1, crop.kyYieldResponse * (1 - ratio));
  return {
    etRatioPct: Number((ratio * 100).toFixed(1)),
    relativeYieldPct: Number(((1 - lossFrac) * 100).toFixed(1)),
    ky: crop.kyYieldResponse,
    disclaimer: 'Simplified FAO-33 Ky linear proxy; NOT a full AquaCrop dynamic canopy simulation.',
  };
}

/**
 * Runs a 14–16 day FAO-56 daily root-zone soil water balance simulation.
 * Preserves water balance mass conservation:
 *   Dr_end = clamp(Dr_start + ETc_adj - Peff - NetIrrigation, 0, TAW)
 */
export function runSoilWaterBalanceSimulation({
  crop,
  farm,
  dailyForecast,
  daysAfterPlantingStart,
  initialDepletionFraction = 0.45,
}) {
  const assumptions = [];
  const texKey = farm?.soilTexture;
  const tex = texKey && SOIL_TEXTURES[texKey] ? SOIL_TEXTURES[texKey] : SOIL_TEXTURES.loam;
  if (!texKey) {
    assumptions.push('بافت خاک وارد نشده است؛ به‌صورت موقت لوم متوسط فرض شد (برای دقت واقعی آزمایش خاک لازم است).');
  }
  const awcMmPerM = Number.isFinite(farm?.awcMmPerM) && farm.awcMmPerM > 0
    ? farm.awcMmPerM
    : tex.awcMmPerM;
  if (!farm?.awcMmPerM) {
    assumptions.push(`ظرفیت آب قابل استفاده خاک (${awcMmPerM} mm/m) از کلاس بافت «${tex.fa}» برآورد شده است.`);
  }

  const effMethod = farm?.irrigationMethod && IRRIGATION_METHODS[farm.irrigationMethod]
    ? IRRIGATION_METHODS[farm.irrigationMethod]
    : IRRIGATION_METHODS.furrow;
  if (!farm?.irrigationMethod) {
    assumptions.push(`روش آبیاری مشخص نشده؛ راندمان آبیاری ${Math.round(effMethod.efficiency * 100)}% (${effMethod.fa}) فرض شد.`);
  }

  const isRainfed = farm?.irrigationMethod === 'rainfed';
  const maxSoilDepthM = Number.isFinite(farm?.soilDepthCm) && farm.soilDepthCm > 0
    ? farm.soilDepthCm / 100
    : 1.5;

  const startStage = getCropStageInfo(crop, daysAfterPlantingStart);
  const startZr = Math.min(startStage.rootDepthM, maxSoilDepthM);
  const startTaw = awcMmPerM * startZr;
  let depletionMm = Math.max(0, Math.min(startTaw, startTaw * initialDepletionFraction));

  const timeline = [];
  let totalEtcMm = 0;
  let totalPeffMm = 0;
  let totalNetIrrMm = 0;
  let totalGrossIrrMm = 0;
  let massBalanceErrorMax = 0;

  for (let i = 0; i < dailyForecast.length; i++) {
    const day = dailyForecast[i];
    const dap = daysAfterPlantingStart + i;
    const st = getCropStageInfo(crop, dap);
    const zr = Math.min(st.rootDepthM, maxSoilDepthM);
    const taw = Math.max(20, awcMmPerM * zr);
    // Adjust p slightly for ETc per FAO-56 Table 22 footnote
    const et0 = Number.isFinite(day.et0Mm) ? day.et0Mm : 4.0;
    const etcPotential = computeETc(et0, st.kc);
    const pAdj = Math.max(0.15, Math.min(0.8, crop.depletionFractionP + 0.04 * (5 - etcPotential)));
    const raw = taw * pAdj;

    const rainMm = Number.isFinite(day.precipitationSumMm) ? day.precipitationSumMm : 0;
    const pEff = computeEffectiveRainfallDaily(rainMm);

    const drStart = Math.min(depletionMm, taw);
    // Water stress coefficient Ks
    const ks = drStart > raw ? Math.max(0, Math.min(1, (taw - drStart) / Math.max(1, taw - raw))) : 1.0;
    const etcActual = Number((etcPotential * ks).toFixed(2));

    // Check upcoming 3-day effective rainfall before triggering irrigation
    let next3dPeff = 0;
    for (let k = 1; k <= 3 && i + k < dailyForecast.length; k++) {
      next3dPeff += computeEffectiveRainfallDaily(dailyForecast[i + k].precipitationSumMm ?? 0);
    }

    let drPreIrr = Math.max(0, Math.min(taw, drStart + etcActual - pEff));
    let netIrrMm = 0;
    let grossIrrMm = 0;
    let delayedForRain = false;

    if (!isRainfed && drPreIrr >= raw) {
      // Safeguard: NEVER postpone if soil depletion is already critically high (>= 105% of RAW or ks < 0.9)
      const criticallyStressed = drPreIrr >= raw * 1.05 || ks < 0.92;
      if (!criticallyStressed && next3dPeff >= etcPotential * 1.4 && i + 1 < dailyForecast.length) {
        delayedForRain = true;
      } else {
        netIrrMm = Number(drPreIrr.toFixed(1));
        grossIrrMm = Number((netIrrMm / effMethod.efficiency).toFixed(1));
      }
    }

    const drEnd = Math.max(0, Math.min(taw, drPreIrr - netIrrMm));
    const expectedBalance = Math.max(0, Math.min(taw, drStart + etcActual - pEff - netIrrMm));
    massBalanceErrorMax = Math.max(massBalanceErrorMax, Math.abs(drEnd - expectedBalance));

    depletionMm = drEnd;
    totalEtcMm += etcPotential;
    totalPeffMm += pEff;
    totalNetIrrMm += netIrrMm;
    totalGrossIrrMm += grossIrrMm;

    timeline.push({
      date: day.date,
      dap,
      stage: st.stage,
      stageFa: st.stageFa,
      stageEn: st.stageEn,
      kc: st.kc,
      et0Mm: Number(et0.toFixed(2)),
      etcMm: etcPotential,
      etcActualMm: etcActual,
      rainMm: Number(rainMm.toFixed(1)),
      effectiveRainMm: pEff,
      rainProbPct: day.precipitationProbMaxPct ?? null,
      tawMm: Number(taw.toFixed(1)),
      rawMm: Number(raw.toFixed(1)),
      drStartMm: Number(drStart.toFixed(1)),
      drEndMm: Number(drEnd.toFixed(1)),
      ks: Number(ks.toFixed(2)),
      delayedForRain,
      netIrrigationMm: netIrrMm,
      grossIrrigationMm: grossIrrMm,
      grossVolumeM3: depthMmToVolumeM3(grossIrrMm, farm?.areaHa),
      tempMaxC: day.correctedMaxC ?? day.tempMaxC ?? null,
      tempMinC: day.correctedMinC ?? day.tempMinC ?? null,
    });
  }

  return {
    cropId: crop.id,
    textureUsed: tex,
    irrigationMethodUsed: effMethod,
    isRainfed,
    assumptions,
    timeline,
    totals: {
      etcMm: Number(totalEtcMm.toFixed(1)),
      effectiveRainMm: Number(totalPeffMm.toFixed(1)),
      netIrrigationMm: Number(totalNetIrrMm.toFixed(1)),
      grossIrrigationMm: Number(totalGrossIrrMm.toFixed(1)),
      grossVolumeM3: depthMmToVolumeM3(totalGrossIrrMm, farm?.areaHa),
    },
    massBalanceErrorMaxMm: Number(massBalanceErrorMax.toFixed(6)),
  };
}
