/**
 * farmProfiles.js — Persistent localStorage-backed farm profiles.
 * Includes clearly labeled ILLUSTRATIVE sample farms in Andimeshk & Dezful
 * where unmeasured lab values are intentionally kept null (unknown) rather than fabricated.
 */

const STORAGE_KEY = 'astra_x_farms_v1';

export const SOIL_TEXTURES = {
  sandy_loam: { en: 'Sandy Loam', fa: 'لوم شنی', awcMmPerM: 120, fc: 0.23, wp: 0.11 },
  loam: { en: 'Loam', fa: 'لومی', awcMmPerM: 165, fc: 0.28, wp: 0.12 },
  silt_loam: { en: 'Silt Loam', fa: 'لوم سیلتی', awcMmPerM: 195, fc: 0.31, wp: 0.12 },
  clay_loam: { en: 'Clay Loam', fa: 'لوم رسی', awcMmPerM: 175, fc: 0.34, wp: 0.17 },
  clay: { en: 'Clay', fa: 'رسی سنگین', awcMmPerM: 145, fc: 0.38, wp: 0.24 },
};

export const IRRIGATION_METHODS = {
  drip: { en: 'Drip Irrigation', fa: 'آبیاری قطره‌ای', efficiency: 0.9 },
  sprinkler: { en: 'Sprinkler / Center Pivot', fa: 'آبیاری بارانی / سنترپیوت', efficiency: 0.78 },
  furrow: { en: 'Improved Furrow (Tape/Gated)', fa: 'جوی و پشته‌ای بهینه', efficiency: 0.65 },
  surface_flood: { en: 'Traditional Flood / Basin', fa: 'آبیاری غرقابی / سنتی', efficiency: 0.5 },
  rainfed: { en: 'Rainfed (No Irrigation)', fa: 'دیم (بدون آبیاری)', efficiency: 1.0 },
};

export const WATER_SOURCES = {
  river_canal: { en: 'River / Irrigation Canal (Dez/Karkheh)', fa: 'کانال شبکه آبیاری (دز/کرخه)' },
  well: { en: 'Groundwater Well', fa: 'چاه کشاورزی' },
  conjunctive: { en: 'Canal + Well (Conjunctive)', fa: 'تلفیقی (کانال + چاه)' },
  rainfed: { en: 'Rainfed Only', fa: 'صرفاً باران (دیم)' },
};

export const DRAINAGE_LEVELS = {
  good: { en: 'Good', fa: 'خوب' },
  moderate: { en: 'Moderate', fa: 'متوسط' },
  poor: { en: 'Poor / Waterlogging Risk', fa: 'ضعیف / خطر ماندآبی' },
};

export const EXAMPLE_FARMS = [
  {
    id: 'sample_andimeshk_wheat',
    name: 'مزرعه نمونه اندیمشک (گندم — مثال)',
    isExample: true,
    regionId: 'andimeshk',
    lat: 32.4535,
    lon: 48.3522,
    areaHa: 5.0,
    soilTexture: 'clay_loam',
    soilDepthCm: 120,
    soilEcDsM: null, // intentionally unknown until farmer enters lab test
    soilPh: null,
    organicMatterPct: null,
    waterSource: 'river_canal',
    irrigationMethod: 'furrow',
    waterEcDsM: null,
    awcMmPerM: null, // null = derive cautiously from texture class & disclose assumption
    drainage: 'moderate',
    currentCropId: 'wheat',
    previousCropId: 'mung_bean',
    plantingDate: '2026-11-18',
    cultivar: 'Chamran 2 (چمران ۲)',
    notes: 'پروفایل نمونه آموزشی — مقادیر آزمایش خاک و شوری آب عمداً نامعلوم ثبت شده‌اند تا با داده واقعی مزرعه جایگزین شوند.',
  },
  {
    id: 'sample_dezful_tomato',
    name: 'مزرعه نمونه دزفول (گوجه‌فرنگی — مثال)',
    isExample: true,
    regionId: 'dezful',
    lat: 32.3811,
    lon: 48.4058,
    areaHa: 2.5,
    soilTexture: 'loam',
    soilDepthCm: 100,
    soilEcDsM: null,
    soilPh: null,
    organicMatterPct: null,
    waterSource: 'conjunctive',
    irrigationMethod: 'drip',
    waterEcDsM: null,
    awcMmPerM: null,
    drainage: 'good',
    currentCropId: 'tomato',
    previousCropId: 'wheat',
    plantingDate: '2026-10-10',
    cultivar: 'Early Urbana',
    notes: 'پروفایل نمونه برای نمایش محاسبه آبیاری قطره‌ای در دشت آبرفتی دزفول. داده واقعی آزمایش خاک خود را وارد کنید.',
  },
];

export function loadFarms() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...EXAMPLE_FARMS];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return [...EXAMPLE_FARMS];
  } catch {
    return [...EXAMPLE_FARMS];
  }
}

export function saveFarms(farms) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(farms));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function createEmptyFarm(lat, lon, regionId) {
  return {
    id: `farm_${Date.now()}`,
    name: '',
    isExample: false,
    regionId: regionId ?? 'custom',
    lat: Number(lat.toFixed(4)),
    lon: Number(lon.toFixed(4)),
    areaHa: null,
    soilTexture: null, // unknown
    soilDepthCm: null,
    soilEcDsM: null,
    soilPh: null,
    organicMatterPct: null,
    waterSource: null,
    irrigationMethod: null,
    waterEcDsM: null,
    awcMmPerM: null,
    drainage: null,
    currentCropId: null,
    previousCropId: null,
    plantingDate: null,
    cultivar: '',
    notes: '',
  };
}

export function listMissingFarmFields(farm, lang = 'fa') {
  const missing = [];
  const push = (cond, fa, en) => {
    if (cond) missing.push(lang === 'fa' ? fa : en);
  };
  push(!farm?.areaHa || farm.areaHa <= 0, 'مساحت مزرعه (هکتار)', 'Field area (ha)');
  push(!farm?.soilTexture, 'بافت خاک', 'Soil texture');
  push(farm?.soilEcDsM === null || farm?.soilEcDsM === undefined, 'شوری خاک (ECe)', 'Soil salinity (ECe)');
  push(farm?.soilPh === null || farm?.soilPh === undefined, 'اسیدیته خاک (pH)', 'Soil pH');
  push(!farm?.waterSource, 'منبع آب', 'Water source');
  push(!farm?.irrigationMethod, 'روش آبیاری', 'Irrigation method');
  push(farm?.waterEcDsM === null || farm?.waterEcDsM === undefined, 'شوری آب آبیاری (ECw)', 'Water salinity (ECw)');
  push(!farm?.drainage, 'وضعیت زهکشی', 'Drainage condition');
  return missing;
}
