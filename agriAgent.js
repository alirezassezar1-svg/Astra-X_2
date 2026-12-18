/**
 * agriAgent.js — Tool-Routing Agricultural Intelligence Agent.
 * Does NOT hallucinate numbers: classifies farmer intent, resolves crop/region/farm
 * context (remembering the active farm & last crop across turns), invokes the actual
 * ASTRA-X scientific calculation engines, records exact tool provenance, and asks
 * targeted follow-up questions when critical soil/water/area measurements are missing.
 */

import { findCropById, findCropByQuery, formatDualDate, getCropDbSync } from './cropKnowledge.js';
import {
  buildAgriVegetationAnalysis,
  buildCropRiskAlerts,
  buildIrrigationAdvisory,
  buildRainfallScenarios,
  computePlantingRecommendation,
  evaluateCropSuitability,
} from './agriEngines.js';
import { listMissingFarmFields } from './farmProfiles.js';
import { KHUZESTAN_REGIONS } from './regions.js';

function detectRegionMention(text) {
  for (const r of KHUZESTAN_REGIONS) {
    if (text.includes(r.nameFa) || text.toLowerCase().includes(r.nameEn.toLowerCase())) {
      return r;
    }
  }
  return null;
}

function detectIntent(text) {
  const q = text.toLowerCase();
  if (/آبیاری|آب بدم|آب بدهم|چند مترمکعب|نیاز آبی|مصرف آب|بیشتر آب|صبر کنم|irrigat|water need|how much water/.test(q)) {
    return 'irrigation';
  }
  if (/زمان کاشت|تاریخ کاشت|کی بکارم|چه زمانی بکارم|پنجره کاشت|when to plant|planting date|sow/.test(q)) {
    return 'planting_date';
  }
  if (/کم آب|کم‌آب|خشک‌دوست|low water|drought tolerant/.test(q)) {
    return 'low_water_crops';
  }
  if (/چی بکارم|چه محصولی|پیشنهاد کشت|مناسب‌ترین|what should i plant|what to plant|recommend crop|suitab/.test(q)) {
    return 'crop_recommendation';
  }
  if (/بارندگی امسال|زودتر شروع|دیرتر|سناریو|فصلی|rainfall|early rain|delayed rain|season/.test(q)) {
    return 'rainfall_scenario';
  }
  if (/گرما|سرما|یخبندان|آسیب|هشدار|گردوغبار|خشکسالی|heat|frost|risk|alert|dust|drought/.test(q)) {
    return 'risk_alert';
  }
  if (/پوشش گیاهی|سبزینگی|ndvi|ndwi|ndmi|vegetation/.test(q)) {
    return 'vegetation';
  }
  return 'general_summary';
}

export function routeAndAnswerAgriQuestion({
  question,
  language = 'fa',
  state,
  activeFarm,
  conversationContext = {},
}) {
  const q = question.trim();
  const isFa = language === 'fa';
  const db = getCropDbSync();
  const crops = db?.crops ?? [];
  const toolTrace = [];

  // Resolve region mention (inform user if question mentions a different station than currently loaded)
  const mentionedRegion = detectRegionMention(q);
  const regionMismatch = mentionedRegion && mentionedRegion.id !== state.region.id;

  // Resolve crop: explicit mention > previous turn context > active farm crop > wheat fallback
  const mentionedCrop = findCropByQuery(q);
  const crop = mentionedCrop
    ?? (conversationContext.lastCropId ? findCropById(conversationContext.lastCropId) : null)
    ?? (activeFarm?.currentCropId ? findCropById(activeFarm.currentCropId) : null)
    ?? findCropById('wheat')
    ?? crops[0];

  const intent = detectIntent(q);
  const missingFarm = listMissingFarmFields(activeFarm, language);
  const updatedContext = {
    lastCropId: crop?.id ?? conversationContext.lastCropId ?? null,
    lastIntent: intent,
  };

  toolTrace.push('LiveWeatherEngine(Open-Meteo)', 'HistoricalClimate(ERA5)');

  const regionName = isFa ? state.region.nameFa : state.region.nameEn;
  const farmLabel = activeFarm?.name
    ? `${activeFarm.name}${activeFarm.isExample ? (isFa ? ' [نمونه آموزشی]' : ' [Sample]') : ''}`
    : (isFa ? 'مزرعه انتخاب‌نشده' : 'No farm selected');
  const dataStamp = state.lastUpdated ? state.lastUpdated.slice(0, 16).replace('T', ' ') + 'Z' : 'N/A';

  let lines = [];
  let recommendedModule = 'agri_overview';
  let confidence = isFa ? 'متوسط' : 'Moderate';
  let source = 'Open-Meteo + ERA5 + cropKnowledgeBase.json';
  const followUps = [];

  if (regionMismatch) {
    lines.push(isFa
      ? `توجه: در سؤال شما به «${mentionedRegion.nameFa}» اشاره شد، اما داده فعال فعلی مربوط به «${state.region.nameFa}» است. برای دقت مکانی بیشتر، شهر «${mentionedRegion.nameFa}» را از منوی بالا انتخاب کنید.`
      : `Note: You mentioned ${mentionedRegion.nameEn}, while active telemetry is for ${state.region.nameEn}. Switch the station dropdown for exact local calculations.`);
  }

  switch (intent) {
    case 'irrigation': {
      recommendedModule = 'agri_irrigation';
      toolTrace.push('FAO56Engine', 'CropKnowledgeBase', 'IrrigationScheduler');
      if (!crop) break;
      const adv = buildIrrigationAdvisory(crop, state, activeFarm);
      if (!adv.available) {
        lines.push(adv.reasonFa);
        break;
      }
      const ws = adv.weekSummary;
      source = adv.source;
      confidence = missingFarm.length > 3 ? (isFa ? 'پایین تا متوسط (نقص اطلاعات مزرعه)' : 'Low–Moderate (missing farm inputs)') : (isFa ? 'متوسط' : 'Moderate');
      lines.push(
        isFa
          ? `برنامه آبیاری «${crop.nameFa}» در ${regionName} (${farmLabel}) — مرحله فعلی: ${adv.stageInfo.stageFa} (Kc = ${adv.stageInfo.kc}):`
          : `Irrigation advisory for ${crop.nameEn} in ${regionName} (${farmLabel}) — Stage: ${adv.stageInfo.stageEn} (Kc = ${adv.stageInfo.kc}):`,
        `• ${adv.recommendationFa}`,
        isFa
          ? `• نیاز آبی ۷ روز آینده: تبخیر-تعرق گیاه (ETc) = ${ws.etcMm} mm | بارش کل = ${ws.rainMm} mm | بارش مؤثر = ${ws.effectiveRainMm} mm | آبیاری ناخالص پیشنهادی = ${ws.grossIrrigationMm} mm${ws.grossVolumeM3 !== null ? ` (${ws.grossVolumeM3.toLocaleString('en-US')} مترمکعب)` : ''}.`
          : `• Next 7-day balance: ETc = ${ws.etcMm} mm | Total rain = ${ws.rainMm} mm | Effective rain = ${ws.effectiveRainMm} mm | Gross irrigation = ${ws.grossIrrigationMm} mm${ws.grossVolumeM3 !== null ? ` (${ws.grossVolumeM3.toLocaleString('en-US')} m³)` : ''}.`,
        isFa
          ? `• دلیل علمی: مصرف گیاه با فرمول FAO-56 (ETc = Kc × ET0) و بیلان روزانه رطوبت خاک (TAW/RAW) با قفل ایمنی عدم تأخیر در تنش بحرانی محاسبه شد.`
          : `• Basis: FAO-56 ETc = Kc × ET0 with daily TAW/RAW root-zone water balance and critical-stress safeguard.`,
        isFa
          ? `• شروط بازنگری: ${adv.reassessmentTriggersFa[0]} ${adv.reassessmentTriggersFa[2]}`
          : `• Reassess if rain forecast shifts >5 mm or field soil feels drier than modeled.`
      );
      if (adv.simulation.assumptions.length > 0) {
        lines.push(isFa ? `• فرض‌های موقت: ${adv.simulation.assumptions.join(' ')}` : `• Temporary assumptions: ${adv.simulation.assumptions.length} missing parameter(s).`);
      }
      if (!activeFarm?.areaHa) followUps.push(isFa ? 'مساحت مزرعه شما چند هکتار است تا حجم آب (مترمکعب) دقیق حساب شود؟' : 'What is your field area in hectares?');
      if (!activeFarm?.soilTexture) followUps.push(isFa ? 'بافت خاک زمینتان چیست (شنی، لومی، رسی)؟' : 'What is your soil texture?');
      if (!activeFarm?.irrigationMethod) followUps.push(isFa ? 'روش آبیاری شما قطره‌ای، بارانی، جوی‌وپشته یا غرقابی است؟' : 'Which irrigation method do you use?');
      if (!activeFarm?.plantingDate) followUps.push(isFa ? 'تاریخ دقیق کاشت را در بخش «مزرعه من» ثبت کنید تا Kc مرحله رشد دقیق شود.' : 'Enter exact planting date in My Farms for accurate stage Kc.');
      break;
    }

    case 'planting_date': {
      recommendedModule = 'agri_calendar';
      toolTrace.push('PlantingCalendarEngine', 'CropKnowledgeBase');
      if (!crop) break;
      const p = computePlantingRecommendation(crop, state, activeFarm);
      source = p.source;
      confidence = p.confidenceFa;
      lines.push(
        isFa
          ? `توصیه زمان کاشت «${crop.nameFa}» در ${regionName}:`
          : `Planting date guidance for ${crop.nameEn} in ${regionName}:`,
        isFa
          ? `• پنجره کاشت استاندارد: ${formatDualDate(p.windowStartIso, 'fa')} تا ${formatDualDate(p.windowEndIso, 'fa')} (${crop.optimalPlantingWindow.labelFa}).`
          : `• Standard window: ${formatDualDate(p.windowStartIso, 'en')} to ${formatDualDate(p.windowEndIso, 'en')}.`,
        p.preciseDateIso
          ? (isFa
            ? `• تاریخ پیشنهادی (متکی بر پیش‌بینی ۱۶ روزه): ${formatDualDate(p.preciseDateIso, 'fa')}${p.alternativeDates.length ? ` | تاریخ‌های جایگزین: ${p.alternativeDates.map((d) => formatDualDate(d, 'fa')).join('، ')}` : ''}.`
            : `• Preferred forecast-anchored date: ${formatDualDate(p.preciseDateIso, 'en')}.`)
          : (isFa
            ? `• تاریخ ترجیحی اقلیمی (غیرقطعی): حدود ${formatDualDate(p.preferredIso, 'fa')}. (${p.uncertaintyFa})`
            : `• Climatic target date (non-deterministic): ~${formatDualDate(p.preferredIso, 'en')}.`),
        isFa ? `• شرایط جوی مورد انتظار: ${p.expectedWeatherFa}` : `• Expected weather: ${p.expectedWeatherFa}`,
        isFa ? `• ریسک کاشت زودهنگام: ${p.earlyRiskFa}` : `• Early risk: ${p.earlyRiskFa}`,
        isFa ? `• ریسک کاشت دیرهنگام: ${p.lateRiskFa}` : `• Late risk: ${p.lateRiskFa}`,
        isFa ? `• زمان تقریبی برداشت: ${formatDualDate(p.expectedHarvestIso, 'fa')} (طول دوره ~${crop.durationDays} روز).` : `• Est. harvest: ${formatDualDate(p.expectedHarvestIso, 'en')} (~${crop.durationDays} days).`
      );
      if (crop.cultivarExamples?.length) {
        followUps.push(isFa ? `چه رقمی مد نظر دارید؟ (نمونه ارقام رایج: ${crop.cultivarExamples.slice(0, 3).join('، ')})` : 'Which cultivar do you plan to sow?');
      }
      break;
    }

    case 'low_water_crops':
    case 'crop_recommendation': {
      recommendedModule = 'agri_suitability';
      toolTrace.push('CropSuitabilityEngine', 'CropKnowledgeBase', 'FAO29SalinityCheck');
      const suit = evaluateCropSuitability(crops, state, activeFarm);
      let pool = suit.results.filter((r) => r.classification !== 'not_recommended');
      if (intent === 'low_water_crops') {
        pool = [...crops]
          .filter((c) => c.khuzestanStatus !== 'not_recommended')
          .sort((a, b) => a.seasonalWaterReqMm.max - b.seasonalWaterReqMm.max)
          .slice(0, 5)
          .map((c) => suit.results.find((r) => r.crop.id === c.id))
          .filter(Boolean);
      } else {
        pool = pool.slice(0, 5);
      }
      source = 'CropSuitabilityEngine + FAO-56 + ERA5 + cropKnowledgeBase.json';
      confidence = missingFarm.length > 3 ? (isFa ? 'پایین تا متوسط (نقص آزمایش خاک و شوری)' : 'Low–Moderate (missing soil/EC)') : (isFa ? 'متوسط' : 'Moderate');
      lines.push(
        intent === 'low_water_crops'
          ? (isFa ? `محصولات کم‌آب‌بر قابل بررسی برای ${regionName}:` : `Lower-water crops to consider for ${regionName}:`)
          : (isFa ? `مقایسه محصولات پیشنهادی فصل جاری در ${regionName} (${farmLabel}):` : `Comparative crop suitability for ${regionName} (${farmLabel}):`)
      );
      for (const r of pool) {
        lines.push(
          isFa
            ? `• ${r.crop.nameFa} — ${r.classFa} | شاخص تطبیق: ${r.index ?? '--'}/100 (پوشش داده ${r.dataCoveragePct}%) | آب مصرفی: ${r.crop.seasonalWaterReqMm.min}–${r.crop.seasonalWaterReqMm.max} mm | کاشت: ${r.crop.optimalPlantingWindow.labelFa}.`
            : `• ${r.crop.nameEn} — ${r.classEn} | Fit: ${r.index ?? '--'}/100 (${r.dataCoveragePct}% data) | Water: ${r.crop.seasonalWaterReqMm.min}–${r.crop.seasonalWaterReqMm.max} mm.`
        );
      }
      lines.push(
        isFa
          ? `• نکته مهم: بدون داده واقعی هزینه تولید، قیمت بازار و عملکرد مزرعه، هیچ محصولی به‌عنوان «پرسود» معرفی نمی‌شود.`
          : `• Note: Profitability cannot be claimed without verified local cost, price, and yield records.`
      );
      if (missingFarm.length > 0) {
        followUps.push(isFa ? `برای دقیق‌تر شدن انتخاب، لطفاً این موارد را در «مزرعه من» تکمیل کنید: ${missingFarm.slice(0, 4).join('، ')}.` : `Missing farm inputs: ${missingFarm.slice(0, 4).join(', ')}.`);
      }
      break;
    }

    case 'rainfall_scenario': {
      recommendedModule = 'agri_weather';
      toolTrace.push('RainfallScenarioEngine', 'ERA5Distribution');
      const sc = buildRainfallScenarios(state, crop);
      source = 'ERA5 5-Year Historical Distribution + Open-Meteo 16d';
      confidence = isFa ? 'احتمالاتی / سناریویی (نه پیش‌بینی قطعی فصلی)' : 'Probabilistic / Scenario-based';
      lines.push(
        isFa ? `تحلیل سناریوهای بارش فصلی در ${regionName} (بر پایه ${sc.basedOnYears} فصل بارشی ERA5):` : `Seasonal rainfall scenarios for ${regionName}:`,
        ...sc.scenarios.map((s) => isFa
          ? `• ${s.titleFa}: حدود ${s.seasonalRainMm} mm بارش فصلی | نیاز آبیاری تخمینی ${crop?.nameFa ?? 'محصول'}: ~${s.estimatedIrrNeedMm} mm | ${s.plantingShiftFa}`
          : `• ${s.titleEn}: ~${s.seasonalRainMm} mm rain | est. irrigation: ~${s.estimatedIrrNeedMm} mm.`),
        `• ${sc.ecmwfNoteFa}`
      );
      break;
    }

    case 'risk_alert': {
      recommendedModule = 'agri_risks';
      toolTrace.push('CropRiskEngine', 'DustAerosolEngine', 'DroughtSPIEngine');
      const alerts = buildCropRiskAlerts(crop, state);
      const next7Max = Math.max(...(state.weather?.daily16d?.slice(0, 7).map((d) => d.correctedMaxC ?? d.tempMaxC ?? -99) ?? [-99]));
      const next7Min = Math.min(...(state.weather?.daily16d?.slice(0, 7).map((d) => d.correctedMinC ?? d.tempMinC ?? 99) ?? [99]));
      lines.push(
        isFa
          ? `پایش ریسک‌های گرما، سرما، خشکسالی و گردوغبار برای «${crop?.nameFa ?? 'محصول'}» در ${regionName}:`
          : `Risk check for ${crop?.nameEn ?? 'crop'} in ${regionName}:`,
        isFa
          ? `• بازه دمایی ۷ روز آینده: کمینه ${Number.isFinite(next7Min) ? next7Min : '--'}°C تا بیشینه ${Number.isFinite(next7Max) ? next7Max : '--'}°C (آستانه تنش گرمای ${crop?.nameFa}: ${crop?.heatStressThresholdC}°C | حساسیت سرما: ${crop?.coldSensitivityC}°C).`
          : `• Next 7-day temp range: ${next7Min}°C to ${next7Max}°C.`
      );
      if (alerts.length === 0) {
        lines.push(isFa ? '• در بازه ۱۶ روزه پیش‌رو، هشدار تنش شدید ثبت نشده است؛ پایش روزانه را ادامه دهید.' : '• No severe crop stress threshold crossed in the 16-day forecast.');
      } else {
        for (const a of alerts) {
          lines.push(`• [${a.typeFa}] ${a.messageFa}`);
        }
      }
      break;
    }

    case 'vegetation': {
      recommendedModule = 'agri_vegetation';
      toolTrace.push('VegetationTrendEngine', 'NASA_GIBS_MODIS');
      const v = buildAgriVegetationAnalysis(state);
      source = 'NASA GIBS MODIS NDVI + ERA5 + NASA POWER';
      if (v) {
        lines.push(
          isFa ? `وضعیت پوشش گیاهی و رطوبت در اطراف ${regionName}:` : `Vegetation & moisture status near ${regionName}:`,
          isFa
            ? `• شاخص تقریب NDVI: ${v.ndviProxy} | EVI: ${v.eviProxy} | NDWI proxy: ${v.ndwiProxy ?? '--'} | NDMI proxy: ${v.ndmiProxy ?? '--'}.`
            : `• Proxy NDVI: ${v.ndviProxy} | EVI: ${v.eviProxy} | NDWI: ${v.ndwiProxy ?? '--'} | NDMI: ${v.ndmiProxy ?? '--'}.`,
          isFa ? `• روند سالانه: ${v.trendFa} (شیب ${v.slopePerYear}/سال).` : `• Trend: ${v.trendFa}.`,
          `• ${v.seasonHintFa}`,
          `• ${v.disclaimerFa}`
        );
      }
      break;
    }

    default: {
      recommendedModule = 'agri_overview';
      toolTrace.push('CropSuitabilityEngine', 'PlantingCalendarEngine', 'IrrigationScheduler');
      const suit = evaluateCropSuitability(crops, state, activeFarm);
      const top = suit.results.filter((r) => r.classification === 'highly_suitable' || r.classification === 'suitable').slice(0, 3);
      const p = crop ? computePlantingRecommendation(crop, state, activeFarm) : null;
      lines.push(
        isFa ? `خلاصه هوش کشاورزی ASTRA-X برای ${regionName} (${farmLabel}):` : `ASTRA-X Agricultural Snapshot for ${regionName}:`,
        isFa
          ? `• دمای فعلی: ${state.weather?.current?.temperatureC ?? '--'}°C | احتمال بارش امروز: ${state.weather?.current?.todayRainProbPct ?? '--'}% | خشکسالی (SPI-3): ${state.drought?.spi3 ?? '--'} (${state.drought?.classificationFa ?? '--'}).`
          : `• Current temp: ${state.weather?.current?.temperatureC ?? '--'}°C | SPI-3: ${state.drought?.spi3 ?? '--'}.`,
        top.length
          ? (isFa ? `• محصولات هماهنگ‌تر با فصل فعلی: ${top.map((t) => `${t.crop.nameFa} (${t.index}/100)`).join('، ')}.` : `• Top season matches: ${top.map((t) => t.crop.nameEn).join(', ')}.`)
          : '',
        p ? (isFa ? `• پنجره کاشت ${crop.nameFa}: ${crop.optimalPlantingWindow.labelFa}.` : `• ${crop.nameEn} planting window: ${crop.optimalPlantingWindow.labelEn}.`) : ''
      );
      if (missingFarm.length > 0) {
        followUps.push(isFa ? `تکمیل اطلاعات مزرعه (${missingFarm.slice(0, 3).join('، ')}) دقت توصیه‌ها را افزایش می‌دهد.` : `Adding farm data improves accuracy.`);
      }
      break;
    }
  }

  return {
    answer: lines.filter(Boolean).join('\n'),
    followUps,
    toolTrace,
    intent,
    cropId: crop?.id ?? null,
    cropNameFa: crop?.nameFa ?? null,
    recommendedModule,
    confidence,
    missingInfo: missingFarm,
    source,
    dataTimestamp: dataStamp,
    engineMode: 'agri-tool-router',
    updatedContext,
  };
}
