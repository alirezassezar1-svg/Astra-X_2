/**
 * agriUI.js — Persian-first Farmer-Friendly Agricultural Intelligence UI modules.
 * Integrated seamlessly inside ASTRA-X MissionControlHUD without removing any
 * existing Earth Observation modules.
 */

import {
  formatDualDate,
  formatJalaliFromIso,
  getCropDbSync,
  findCropById,
  getTehranTodayIso,
} from './cropKnowledge.js';
import {
  DRAINAGE_LEVELS,
  IRRIGATION_METHODS,
  SOIL_TEXTURES,
  WATER_SOURCES,
  listMissingFarmFields,
} from './farmProfiles.js';
import {
  buildAgriVegetationAnalysis,
  buildCropRiskAlerts,
  buildIrrigationAdvisory,
  buildRainfallScenarios,
  computePlantingRecommendation,
  evaluateCropSuitability,
} from './agriEngines.js';
import {
  AQUACROP_INTEGRATION_OPTIONS,
  INTEGRATION_STATUS_META,
  SCIENTIFIC_DATA_SOURCES,
  SUBSYSTEM_VALIDATION_MATRIX,
} from './agriDataSources.js';
import {
  renderDaily16dChart,
  renderHourlyTempRainChart,
  renderSeasonalVegetationChart,
} from './Charts.js';

export const AGRI_MODULE_ORDER = [
  'agri_overview',
  'agri_farms',
  'agri_suitability',
  'agri_calendar',
  'agri_irrigation',
  'agri_weather',
  'agri_vegetation',
  'agri_risks',
  'agri_kb',
  'agri_assistant',
];

export const AGRI_MODULE_LABELS = {
  fa: {
    agri_overview: 'نمای کلی کشاورزی',
    agri_farms: 'مزارع من',
    agri_suitability: 'پیشنهاد محصول',
    agri_calendar: 'تقویم کاشت',
    agri_irrigation: 'دستیار آبیاری',
    agri_weather: 'هوا و سناریوهای بارش',
    agri_vegetation: 'پایش پوشش گیاهی',
    agri_risks: 'هشدار گرما و خشکسالی',
    agri_kb: 'دانشنامه محصولات',
    agri_assistant: 'دستیار هوش کشاورزی',
  },
  en: {
    agri_overview: 'Agri Overview',
    agri_farms: 'My Farms',
    agri_suitability: 'Crop Selection',
    agri_calendar: 'Planting Calendar',
    agri_irrigation: 'Irrigation Assistant',
    agri_weather: 'Weather & Scenarios',
    agri_vegetation: 'Vegetation Monitor',
    agri_risks: 'Heat & Drought Alerts',
    agri_kb: 'Crop Library',
    agri_assistant: 'Agri AI Assistant',
  },
};

export const AGRI_SUGGESTED_QUESTIONS = {
  fa: [
    'الان چه محصولی بکارم؟',
    'بهترین زمان کاشت گندم چه تاریخی است؟',
    'بارندگی امسال زودتر شروع می‌شود یا دیرتر؟',
    'چه زمانی مزرعه‌ام را آبیاری کنم؟',
    'مصرف آب گوجه‌فرنگی چقدر است؟',
    'آیا گرمای هفته آینده به محصولم آسیب می‌زند؟',
    'وضعیت پوشش گیاهی منطقه من چگونه است؟',
    'کدام محصولات با آب کمتری قابل کشت هستند؟',
  ],
  en: [
    'What should I plant in my field this season?',
    'When should I plant wheat in Dezful?',
    'Will rainfall start earlier or later this season?',
    'When should I irrigate my tomato field?',
    'How much water does tomato need this week?',
    'Will next week heat damage my crop?',
    'How is vegetation condition around my region?',
    'Which crops need less water?',
  ],
};

function esc(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusPill(statusKey, isFa) {
  const m = INTEGRATION_STATUS_META[statusKey] ?? { en: statusKey, fa: statusKey };
  return `<span class="agri-status-badge st-${esc(statusKey)}">${esc(isFa ? m.fa : m.en)}</span>`;
}

function khuzestanStatusLabel(status, isFa) {
  const map = {
    cultivated: isFa ? 'در حال کشت در منطقه' : 'Locally Cultivated',
    suitable: isFa ? 'مناسب علمی' : 'Scientifically Suitable',
    needs_testing: isFa ? 'نیازمند آزمایش محلی' : 'Needs Local Testing',
    not_recommended: isFa ? 'توصیه نمی‌شود' : 'Not Recommended',
  };
  return map[status] ?? status;
}

function suitClassBadge(cls) {
  const map = {
    highly_suitable: 'suit-high',
    suitable: 'suit-ok',
    marginal: 'suit-warn',
    not_recommended: 'suit-bad',
  };
  return map[cls] ?? 'suit-warn';
}

function renderProvenanceBar({ confidence, missingInfo, lastUpdate, source, isFa }) {
  return `
    <div class="agri-prov-bar">
      <span><strong>${isFa ? 'اطمینان:' : 'Confidence:'}</strong> ${esc(confidence)}</span>
      <span><strong>${isFa ? 'داده گمشده:' : 'Missing:'}</strong> ${missingInfo?.length ? esc(missingInfo.slice(0, 3).join('، ')) + (missingInfo.length > 3 ? ` (+${missingInfo.length - 3})` : '') : (isFa ? 'ندارد' : 'None')}</span>
      <span><strong>${isFa ? 'آخرین داده:' : 'Updated:'}</strong> ${esc(lastUpdate ? lastUpdate.slice(0, 16).replace('T', ' ') + 'Z' : '--')}</span>
      <span><strong>${isFa ? 'منبع:' : 'Source:'}</strong> ${esc(source)}</span>
    </div>
  `;
}

export function renderAgriModuleContent({
  moduleId,
  state,
  language,
  farms,
  activeFarm,
  selectedCropId,
  suitMonth,
  kbCategory,
  kbQuery,
  kbOpenCropId,
  agriMessages,
  agriLoading,
  agriContext,
  soilGridsResult,
  soilGridsLoading,
}) {
  const isFa = language === 'fa';
  const db = getCropDbSync();
  const crops = db?.crops ?? [];
  const categories = db?.categories ?? [];
  const activeCrop = findCropById(selectedCropId)
    ?? (activeFarm?.currentCropId ? findCropById(activeFarm.currentCropId) : null)
    ?? findCropById('wheat')
    ?? crops[0];

  const todayIso = getTehranTodayIso();
  const regionName = isFa ? state.region.nameFa : state.region.nameEn;

  if (state.loading && !state.weather) {
    return `<div class="loading-box">${isFa ? 'در حال دریافت داده‌های زنده هواشناسی، اقلیم و کشاورزی...' : 'Loading live weather, climate & agricultural telemetry...'}</div>`;
  }

  switch (moduleId) {
    /* 1. AGRICULTURAL OVERVIEW */
    case 'agri_overview': {
      const irr = activeCrop ? buildIrrigationAdvisory(activeCrop, state, activeFarm) : null;
      const alerts = activeCrop ? buildCropRiskAlerts(activeCrop, state) : [];
      const suit = evaluateCropSuitability(crops, state, activeFarm);
      const topCrops = suit.results.filter((r) => r.classification === 'highly_suitable' || r.classification === 'suitable').slice(0, 3);
      const cur = state.weather?.current;
      const missing = listMissingFarmFields(activeFarm, language);

      return `
        <div class="agri-farm-strip">
          <div>
            <strong>${isFa ? 'مزرعه فعال:' : 'Active Farm:'}</strong>
            <span>${esc(activeFarm?.name || (isFa ? 'انتخاب نشده' : 'None'))}</span>
            ${activeFarm?.isExample ? `<span class="agri-example-tag">${isFa ? 'نمونه آموزشی' : 'Illustrative Sample'}</span>` : ''}
            <span class="meta-pill">${activeFarm?.areaHa ? `${activeFarm.areaHa} ha` : (isFa ? 'مساحت نامعلوم' : 'Area unknown')} • ${esc(activeCrop ? (isFa ? activeCrop.nameFa : activeCrop.nameEn) : '--')}</span>
          </div>
          <div class="agri-strip-actions">
            <select class="astra-select" data-agri-farm-select>
              ${farms.map((f) => `<option value="${esc(f.id)}" ${f.id === activeFarm?.id ? 'selected' : ''}>${esc(f.name || f.id)}</option>`).join('')}
            </select>
            <button class="astra-btn-sm" data-jump-module="agri_farms">${isFa ? 'مدیریت مزارع' : 'Manage Farms'}</button>
          </div>
        </div>

        <div class="metrics-grid-cards compact">
          <div class="metric-card">
            <div class="metric-label">${isFa ? 'امروز (تهران / شمسی)' : 'Today (Asia/Tehran)'}</div>
            <div class="metric-value" style="font-size:15px">${esc(formatJalaliFromIso(todayIso))}</div>
            <div class="metric-meta">${esc(todayIso)} • ${esc(regionName)}</div>
          </div>
          <div class="metric-card">
            <div class="metric-label">${isFa ? 'دمای هوا / بیشینه امروز' : 'Temp / Today Max'}</div>
            <div class="metric-value">${cur?.temperatureC ?? '--'}° / ${cur?.todayMaxC ?? '--'}°C</div>
            <div class="metric-meta">${isFa ? 'احتمال بارش:' : 'Rain prob:'} ${cur?.todayRainProbPct ?? '--'}%</div>
          </div>
          <div class="metric-card">
            <div class="metric-label">${isFa ? 'تبخیر-تعرق مرجع امروز (ET0)' : 'Today Reference ET0'}</div>
            <div class="metric-value">${state.weather?.daily16d?.[0]?.et0Mm ?? '--'} mm</div>
            <div class="metric-meta">FAO-56 • Open-Meteo</div>
          </div>
          <div class="metric-card">
            <div class="metric-label">${isFa ? 'خشکسالی (SPI-3)' : 'Drought (SPI-3)'}</div>
            <div class="metric-value">${state.drought?.spi3 ?? '--'}</div>
            <div class="metric-meta">${esc(isFa ? state.drought?.classificationFa : state.drought?.classificationEn)}</div>
          </div>
        </div>

        <div class="two-col-stack">
          <div class="panel-block agri-highlight-card">
            <h4>${isFa ? `توصیه آبیاری امروز (${activeCrop?.nameFa ?? ''})` : `Today's Irrigation Decision`}</h4>
            <p class="agri-rec-lead">${esc(irr?.available ? irr.recommendationFa : (isFa ? 'داده موجود نیست.' : 'Unavailable.'))}</p>
            ${irr?.available ? `
              <div class="agri-mini-kpis">
                <span><strong>${isFa ? 'مرحله:' : 'Stage:'}</strong> ${esc(isFa ? irr.stageInfo.stageFa : irr.stageInfo.stageEn)}</span>
                <span><strong>Kc:</strong> ${irr.stageInfo.kc}</span>
                <span><strong>${isFa ? 'نیاز ۷ روزه ETc:' : '7d ETc:'}</strong> ${irr.weekSummary.etcMm} mm</span>
                <span><strong>${isFa ? 'بارش مؤثر ۷ روزه:' : '7d Eff Rain:'}</strong> ${irr.weekSummary.effectiveRainMm} mm</span>
              </div>` : ''}
            <div class="overview-actions">
              <button class="astra-btn-primary" data-jump-module="agri_irrigation">${isFa ? 'برنامه کامل آبیاری و حجم آب' : 'Full Irrigation Schedule'}</button>
              <button class="astra-btn-sm" data-jump-module="agri_calendar">${isFa ? 'بهترین تاریخ کاشت' : 'Planting Calendar'}</button>
            </div>
          </div>

          <div class="panel-block">
            <h4>${isFa ? 'محصولات هماهنگ با فصل فعلی و هشدارها' : 'Season Matches & Active Alerts'}</h4>
            <div class="agri-chip-list">
              ${topCrops.map((r) => `<span class="agri-crop-pill">${esc(isFa ? r.crop.nameFa : r.crop.nameEn)} — ${r.index}/100</span>`).join('')}
            </div>
            <div class="events-list" style="margin-top:8px">
              ${alerts.length === 0
                ? `<div class="agri-ok-note">${isFa ? 'در ۱۶ روز آینده هشدار تنش شدید برای محصول فعال ثبت نشده است.' : 'No severe crop threshold crossed in the 16-day forecast.'}</div>`
                : alerts.slice(0, 3).map((a) => `<div class="agri-alert-row lv-${esc(a.level)}"><strong>${esc(a.typeFa)}:</strong> ${esc(a.messageFa)}</div>`).join('')}
            </div>
            <div class="overview-actions">
              <button class="astra-btn-sm" data-jump-module="agri_suitability">${isFa ? 'مقایسه همه محصولات' : 'Compare All Crops'}</button>
              <button class="astra-btn-sm" data-jump-module="agri_assistant">${isFa ? 'پرسش از دستیار کشاورزی' : 'Ask Agri AI'}</button>
            </div>
          </div>
        </div>

        <div class="panel-block">
          <h4>${isFa ? 'سؤالات سریع کشاورز' : 'Quick Farmer Questions'}</h4>
          <div class="ai-chips">
            ${AGRI_SUGGESTED_QUESTIONS[language].slice(0, 6).map((q) => `<button class="astra-btn-sm" data-agri-quick-ask="${esc(q)}">${esc(q)}</button>`).join('')}
          </div>
        </div>

        ${renderProvenanceBar({
          confidence: missing.length > 3 ? (isFa ? 'متوسط (نقص اطلاعات آزمایش خاک)' : 'Moderate (missing soil data)') : (isFa ? 'متوسط تا بالا' : 'Moderate–High'),
          missingInfo: missing,
          lastUpdate: state.lastUpdated,
          source: 'Open-Meteo + ERA5 + FAO-56 Engine + cropKnowledgeBase.json',
          isFa,
        })}
      `;
    }

    /* 2. MY FARMS */
    case 'agri_farms': {
      const f = activeFarm ?? {};
      const missing = listMissingFarmFields(f, language);
      return `
        <div class="module-header-line">
          <h3>${isFa ? 'مدیریت مزارع و پروفایل دقیق زمین' : 'My Farms & Field Profiles'}</h3>
          <div class="overview-actions" style="margin:0">
            <button class="astra-btn-primary" data-agri-new-farm>${isFa ? '+ ثبت مزرعه جدید' : '+ New Farm'}</button>
            <button class="astra-btn-sm" data-agri-fetch-soil ${soilGridsLoading ? 'disabled' : ''}>
              ${soilGridsLoading ? (isFa ? 'در حال استعلام SoilGrids...' : 'Querying SoilGrids...') : (isFa ? 'استعلام برآورد خاک (ISRIC SoilGrids)' : 'Query SoilGrids 250m')}
            </button>
            ${farms.length > 1 ? `<button class="astra-btn-sm agri-btn-danger" data-agri-delete-farm>${isFa ? 'حذف مزرعه فعال' : 'Delete Active'}</button>` : ''}
          </div>
        </div>

        <div class="agri-farm-tabs">
          ${farms.map((item) => `
            <button class="subtab-btn ${item.id === f.id ? 'active' : ''}" data-agri-select-farm="${esc(item.id)}">
              ${esc(item.name || (isFa ? 'مزرعه بدون نام' : 'Unnamed'))} ${item.isExample ? `(${isFa ? 'نمونه' : 'Sample'})` : ''}
            </button>`).join('')}
        </div>

        ${f.isExample ? `<p class="caveat-banner warning">${isFa ? 'این یک مزرعه نمونه آموزشی است. مقادیر شوری و pH عمداً «نامعلوم» گذاشته شده‌اند تا هرگز داده ساختگی جایگزین آزمایش خاک نشود. می‌توانید مقادیر واقعی مزرعه خود را وارد و ذخیره کنید.' : 'Illustrative sample farm. Soil EC/pH are intentionally left unknown rather than fabricated.'}</p>` : ''}

        ${soilGridsResult ? `
          <div class="caveat-banner ${soilGridsResult.available ? '' : 'warning'}">
            ${soilGridsResult.available
              ? (isFa
                ? `برآورد ماهواره‌ای ISRIC SoilGrids v2.0 (۲۵۰ متر — جایگزین آزمایش خاک نیست): رس ${soilGridsResult.clayPct ?? '--'}% | شن ${soilGridsResult.sandPct ?? '--'}% | سیلت ${soilGridsResult.siltPct ?? '--'}% | pH ≈ ${soilGridsResult.ph ?? '--'} | ماده آلی ≈ ${soilGridsResult.organicMatterPct ?? '--'}% | بافت پیشنهادی: ${soilGridsResult.inferredTexture ?? '--'}. <button class="astra-btn-sm" data-agri-apply-soil style="margin-inline-start:8px">اعمال برآورد به فرم</button>`
                : `SoilGrids v2.0 (250m estimate): Clay ${soilGridsResult.clayPct}% | Sand ${soilGridsResult.sandPct}% | pH ${soilGridsResult.ph}. <button class="astra-btn-sm" data-agri-apply-soil>Apply Estimate</button>`)
              : (isFa ? `استعلام ISRIC SoilGrids در دسترس نبود (${esc(soilGridsResult.error || '')}). مقادیر خاک نامعلوم باقی ماندند.` : `SoilGrids unavailable; values remain unknown.`)}
          </div>` : ''}

        <form class="panel-block agri-farm-form" data-agri-farm-form>
          <div class="agri-form-grid">
            <label>${isFa ? 'نام مزرعه' : 'Farm Name'}
              <input class="astra-input" name="name" value="${esc(f.name ?? '')}" placeholder="${isFa ? 'مثلاً: زمین دشت دزفول' : 'e.g. Dezful North Plot'}" />
            </label>
            <label>${isFa ? 'مساحت (هکتار)' : 'Area (ha)'}
              <input class="astra-input" type="number" step="0.1" min="0" name="areaHa" value="${f.areaHa ?? ''}" placeholder="${isFa ? 'نامعلوم' : 'Unknown'}" />
            </label>
            <label>${isFa ? 'عرض جغرافیایی (Lat)' : 'Latitude'}
              <input class="astra-input" type="number" step="0.0001" name="lat" value="${f.lat ?? state.region.lat}" />
            </label>
            <label>${isFa ? 'طول جغرافیایی (Lon)' : 'Longitude'}
              <input class="astra-input" type="number" step="0.0001" name="lon" value="${f.lon ?? state.region.lon}" />
            </label>
            <label>${isFa ? 'بافت خاک' : 'Soil Texture'}
              <select class="astra-select" name="soilTexture">
                <option value="">${isFa ? '— نامعلوم —' : '— Unknown —'}</option>
                ${Object.entries(SOIL_TEXTURES).map(([k, v]) => `<option value="${k}" ${f.soilTexture === k ? 'selected' : ''}>${isFa ? v.fa : v.en}</option>`).join('')}
              </select>
            </label>
            <label>${isFa ? 'عمق خاک (سانتی‌متر)' : 'Soil Depth (cm)'}
              <input class="astra-input" type="number" min="10" max="300" name="soilDepthCm" value="${f.soilDepthCm ?? ''}" placeholder="${isFa ? 'نامعلوم' : 'Unknown'}" />
            </label>
            <label>${isFa ? 'شوری خاک ECe (dS/m)' : 'Soil ECe (dS/m)'}
              <input class="astra-input" type="number" step="0.1" min="0" name="soilEcDsM" value="${f.soilEcDsM ?? ''}" placeholder="${isFa ? 'نامعلوم (آزمایش خاک)' : 'Unknown'}" />
            </label>
            <label>${isFa ? 'اسیدیته خاک (pH)' : 'Soil pH'}
              <input class="astra-input" type="number" step="0.1" min="3.5" max="10" name="soilPh" value="${f.soilPh ?? ''}" placeholder="${isFa ? 'نامعلوم' : 'Unknown'}" />
            </label>
            <label>${isFa ? 'ماده آلی (%)' : 'Organic Matter (%)'}
              <input class="astra-input" type="number" step="0.1" min="0" max="15" name="organicMatterPct" value="${f.organicMatterPct ?? ''}" placeholder="${isFa ? 'نامعلوم' : 'Unknown'}" />
            </label>
            <label>${isFa ? 'ظرفیت آب قابل استفاده (mm/m)' : 'AWC (mm/m)'}
              <input class="astra-input" type="number" step="1" min="40" max="300" name="awcMmPerM" value="${f.awcMmPerM ?? ''}" placeholder="${isFa ? 'نامعلوم' : 'Unknown'}" />
            </label>
            <label>${isFa ? 'منبع آب' : 'Water Source'}
              <select class="astra-select" name="waterSource">
                <option value="">${isFa ? '— نامعلوم —' : '— Unknown —'}</option>
                ${Object.entries(WATER_SOURCES).map(([k, v]) => `<option value="${k}" ${f.waterSource === k ? 'selected' : ''}>${isFa ? v.fa : v.en}</option>`).join('')}
              </select>
            </label>
            <label>${isFa ? 'روش آبیاری' : 'Irrigation Method'}
              <select class="astra-select" name="irrigationMethod">
                <option value="">${isFa ? '— نامعلوم —' : '— Unknown —'}</option>
                ${Object.entries(IRRIGATION_METHODS).map(([k, v]) => `<option value="${k}" ${f.irrigationMethod === k ? 'selected' : ''}>${isFa ? `${v.fa} (${Math.round(v.efficiency * 100)}%)` : `${v.en} (${Math.round(v.efficiency * 100)}%)`}</option>`).join('')}
              </select>
            </label>
            <label>${isFa ? 'شوری آب آبیاری ECw (dS/m)' : 'Water Salinity ECw (dS/m)'}
              <input class="astra-input" type="number" step="0.1" min="0" name="waterEcDsM" value="${f.waterEcDsM ?? ''}" placeholder="${isFa ? 'نامعلوم' : 'Unknown'}" />
            </label>
            <label>${isFa ? 'وضعیت زهکشی' : 'Drainage'}
              <select class="astra-select" name="drainage">
                <option value="">${isFa ? '— نامعلوم —' : '— Unknown —'}</option>
                ${Object.entries(DRAINAGE_LEVELS).map(([k, v]) => `<option value="${k}" ${f.drainage === k ? 'selected' : ''}>${isFa ? v.fa : v.en}</option>`).join('')}
              </select>
            </label>
            <label>${isFa ? 'محصول فعلی' : 'Current Crop'}
              <select class="astra-select" name="currentCropId">
                <option value="">${isFa ? '— نامشخص / آیش —' : '— None / Fallow —'}</option>
                ${crops.map((c) => `<option value="${esc(c.id)}" ${f.currentCropId === c.id ? 'selected' : ''}>${isFa ? c.nameFa : c.nameEn}</option>`).join('')}
              </select>
            </label>
            <label>${isFa ? 'محصول قبلی (تناوب)' : 'Previous Crop'}
              <select class="astra-select" name="previousCropId">
                <option value="">${isFa ? '— نامشخص —' : '— Unknown —'}</option>
                ${crops.map((c) => `<option value="${esc(c.id)}" ${f.previousCropId === c.id ? 'selected' : ''}>${isFa ? c.nameFa : c.nameEn}</option>`).join('')}
              </select>
            </label>
            <label>${isFa ? 'تاریخ کاشت (میلادی)' : 'Planting Date (ISO)'}
              <input class="astra-input-date" type="date" name="plantingDate" value="${esc(f.plantingDate ?? '')}" />
            </label>
            <label>${isFa ? 'رقم / واریته' : 'Cultivar / Variety'}
              <input class="astra-input" name="cultivar" value="${esc(f.cultivar ?? '')}" placeholder="${isFa ? 'مثلاً: چمران ۲' : 'e.g. Chamran 2'}" />
            </label>
          </div>
          <div class="overview-actions">
            <button type="submit" class="astra-btn-primary">${isFa ? 'ذخیره پروفایل مزرعه (ذخیره محلی آفلاین)' : 'Save Farm Profile (Offline Local)'}</button>
            <span class="meta-pill">${isFa ? `فیلدهای نامعلوم فعلی: ${missing.length} مورد` : `Unknown fields: ${missing.length}`}</span>
          </div>
        </form>

        <div class="embedded-map-host" data-map-host></div>
      `;
    }

    /* 3. CROP RECOMMENDATIONS */
    case 'agri_suitability': {
      const suit = evaluateCropSuitability(crops, state, activeFarm, suitMonth || null);
      const jalaliMonths = ['ژانویه / دی-بهمن', 'فوریه / بهمن-اسفند', 'مارس / اسفند-فروردین', 'آوریل / فروردین-اردیبهشت', 'مه / اردیبهشت-خرداد', 'ژوئن / خرداد-تیر', 'ژوئیه / تیر-مرداد', 'اوت / مرداد-شهریور', 'سپتامبر / شهریور-مهر', 'اکتبر / مهر-آبان', 'نوامبر / آبان-آذر', 'دسامبر / آذر-دی'];
      return `
        <div class="module-header-line">
          <h3>${isFa ? `موتور انتخاب محصول و ارزیابی تناسب — ${regionName}` : `Crop Suitability & Selection Engine — ${regionName}`}</h3>
          <div class="overview-actions" style="margin:0">
            <select class="astra-select" data-agri-suit-month>
              <option value="" ${!suitMonth ? 'selected' : ''}>${isFa ? 'ماه جاری (پیشنهاد الان)' : 'Current Month'}</option>
              ${jalaliMonths.map((lbl, idx) => `<option value="${idx + 1}" ${Number(suitMonth) === idx + 1 ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </div>
        </div>
        <p class="caveat-banner">${esc(suit.methodologyNoteFa)}</p>
        <div class="table-scroll">
          <table class="astra-table">
            <thead>
              <tr>
                <th>${isFa ? 'محصول' : 'Crop'}</th>
                <th>${isFa ? 'طبقه‌بندی تناسب' : 'Suitability'}</th>
                <th>${isFa ? 'شاخص (پوشش داده)' : 'Fit (Data %)'}</th>
                <th>${isFa ? 'پنجره کاشت' : 'Planting Window'}</th>
                <th>${isFa ? 'آب مصرفی (mm)' : 'Water Req (mm)'}</th>
                <th>${isFa ? 'وضعیت منطقه‌ای' : 'Regional Status'}</th>
                <th>${isFa ? 'ریسک / شواهد اصلی' : 'Key Evidence / Risks'}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${suit.results.map((r) => `
                <tr>
                  <td><strong>${esc(isFa ? r.crop.nameFa : r.crop.nameEn)}</strong><div class="meta-pill">${esc(r.crop.scientificName)}</div></td>
                  <td><span class="agri-status-badge ${suitClassBadge(r.classification)}">${esc(isFa ? r.classFa : r.classEn)}</span></td>
                  <td><strong>${r.index ?? '--'}</strong>/100 <div class="meta-pill">${r.dataCoveragePct}% ${isFa ? 'داده' : 'data'}</div></td>
                  <td>${esc(isFa ? r.crop.optimalPlantingWindow.labelFa : r.crop.optimalPlantingWindow.labelEn)}</td>
                  <td>${r.crop.seasonalWaterReqMm.min}–${r.crop.seasonalWaterReqMm.max}</td>
                  <td>${esc(khuzestanStatusLabel(r.crop.khuzestanStatus, isFa))}</td>
                  <td style="max-width:260px;font-size:11px">
                    ${r.evidenceFa[0] ? `<div style="color:#6ee7b7">✓ ${esc(r.evidenceFa[0])}</div>` : ''}
                    ${r.risksFa[0] ? `<div style="color:#fcd34d">⚠ ${esc(r.risksFa[0])}</div>` : ''}
                  </td>
                  <td><button class="astra-btn-sm" data-agri-inspect-crop="${esc(r.crop.id)}">${isFa ? 'برنامه کاشت/آبیاری' : 'Plan'}</button></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${renderProvenanceBar({
          confidence: listMissingFarmFields(activeFarm, language).length > 3 ? (isFa ? 'پایین تا متوسط (نقص داده خاک/شوری)' : 'Low–Moderate') : (isFa ? 'متوسط' : 'Moderate'),
          missingInfo: listMissingFarmFields(activeFarm, language),
          lastUpdate: state.lastUpdated,
          source: 'SuitabilityEngine + FAO-56 + FAO-29 + ERA5',
          isFa,
        })}
      `;
    }

    /* 4. PLANTING CALENDAR */
    case 'agri_calendar': {
      const p = activeCrop ? computePlantingRecommendation(activeCrop, state, activeFarm) : null;
      return `
        <div class="module-header-line">
          <h3>${isFa ? `تقویم کاشت پویا (منطقه زمانی آسیا/تهران و هجری شمسی)` : `Dynamic Planting Calendar (Asia/Tehran & Jalali)`}</h3>
          <select class="astra-select" data-agri-crop-select>
            ${crops.map((c) => `<option value="${esc(c.id)}" ${c.id === activeCrop?.id ? 'selected' : ''}>${isFa ? c.nameFa : c.nameEn} (${esc(c.optimalPlantingWindow.labelFa)})</option>`).join('')}
          </select>
        </div>

        ${p ? `
          <div class="two-col-stack">
            <div class="panel-block agri-highlight-card">
              <h4>${isFa ? `پیشنهاد تاریخ کاشت «${activeCrop.nameFa}» در ${regionName}` : `Planting Date for ${activeCrop.nameEn}`}</h4>
              <div class="metrics-grid-cards compact">
                <div class="metric-card">
                  <div class="metric-label">${isFa ? 'بازه کاشت استاندارد' : 'Standard Window'}</div>
                  <div class="metric-value" style="font-size:14px">${esc(formatJalaliFromIso(p.windowStartIso, false))} تا ${esc(formatJalaliFromIso(p.windowEndIso, false))}</div>
                  <div class="metric-meta">${esc(p.windowStartIso)} → ${esc(p.windowEndIso)}</div>
                </div>
                <div class="metric-card">
                  <div class="metric-label">${p.isForecastAnchored ? (isFa ? 'تاریخ دقیق پیشنهادی (پیش‌بینی ۱۶ روزه)' : 'Forecast-Anchored Date') : (isFa ? 'تاریخ ترجیحی تقویم (غیرقطعی)' : 'Climatic Target Date')}</div>
                  <div class="metric-value" style="font-size:15px;color:var(--accent-emerald)">${esc(formatJalaliFromIso(p.preciseDateIso ?? p.preferredIso))}</div>
                  <div class="metric-meta">${esc(p.preciseDateIso ?? p.preferredIso)}</div>
                </div>
                <div class="metric-card">
                  <div class="metric-label">${isFa ? 'برداشت تخمینی' : 'Expected Harvest'}</div>
                  <div class="metric-value" style="font-size:14px">${esc(formatJalaliFromIso(p.expectedHarvestIso))}</div>
                  <div class="metric-meta">${activeCrop.durationDays} ${isFa ? 'روز دوره رشد' : 'days'}</div>
                </div>
              </div>
              ${p.alternativeDates.length > 0 ? `<p class="tip-line"><strong>${isFa ? 'تاریخ‌های جایگزین:' : 'Alternatives:'}</strong> ${p.alternativeDates.map((d) => formatDualDate(d, language)).join(' | ')}</p>` : ''}
              <p class="caveat-banner ${p.isForecastAnchored ? '' : 'warning'}">${esc(p.expectedWeatherFa)} ${esc(p.uncertaintyFa)}</p>
            </div>

            <div class="panel-block">
              <h4>${isFa ? 'ریسک‌های زودکاشت، دیرکاشت و شروط تغییر توصیه' : 'Early/Late Risks & Change Triggers'}</h4>
              <div class="agri-alert-row lv-medium"><strong>${isFa ? 'ریسک کاشت زودهنگام:' : 'Early risk:'}</strong> ${esc(p.earlyRiskFa)}</div>
              <div class="agri-alert-row lv-high" style="margin-top:8px"><strong>${isFa ? 'ریسک کاشت دیرهنگام:' : 'Late risk:'}</strong> ${esc(p.lateRiskFa)}</div>
              <ul class="agri-bullet-list">
                ${p.triggersFa.map((tr) => `<li>${esc(tr)}</li>`).join('')}
              </ul>
              <div class="meta-pill">${isFa ? 'نمونه ارقام رایج:' : 'Cultivars:'} ${esc(activeCrop.cultivarExamples.join('، '))}</div>
            </div>
          </div>

          <div class="panel-block">
            <h4>${isFa ? 'مرور سریع تقویم کاشت شمال خوزستان (همه محصولات)' : 'Northern Khuzestan Crop Calendar Matrix'}</h4>
            <div class="table-scroll">
              <table class="astra-table">
                <thead><tr><th>${isFa ? 'محصول' : 'Crop'}</th><th>${isFa ? 'پنجره کاشت' : 'Window'}</th><th>${isFa ? 'دمای جوانه‌زنی' : 'Germination °C'}</th><th>${isFa ? 'طول دوره' : 'Duration'}</th><th>${isFa ? 'برداشت' : 'Harvest'}</th></tr></thead>
                <tbody>
                  ${crops.slice(0, 18).map((c) => `
                    <tr class="${c.id === activeCrop.id ? 'agri-row-active' : ''}">
                      <td><button class="agri-link-btn" data-agri-inspect-crop="${esc(c.id)}">${esc(isFa ? c.nameFa : c.nameEn)}</button></td>
                      <td>${esc(isFa ? c.optimalPlantingWindow.labelFa : c.optimalPlantingWindow.labelEn)}</td>
                      <td>${c.germinationTempC.min}–${c.germinationTempC.max}° (بهینه ${c.germinationTempC.opt}°)</td>
                      <td>${c.durationDays} ${isFa ? 'روز' : 'd'}</td>
                      <td>${esc(c.harvestWindow)}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

          ${renderProvenanceBar({
            confidence: p.confidenceFa,
            missingInfo: activeFarm?.cultivar ? [] : [isFa ? 'رقم دقیق بذر' : 'Cultivar'],
            lastUpdate: state.lastUpdated,
            source: p.source,
            isFa,
          })}
        ` : ''}
      `;
    }

    /* 5. IRRIGATION ASSISTANT */
    case 'agri_irrigation': {
      const adv = activeCrop ? buildIrrigationAdvisory(activeCrop, state, activeFarm) : null;
      return `
        <div class="module-header-line">
          <h3>${isFa ? 'دستیار هوشمند آبیاری (روش استاندارد FAO-56 و بیلان آب خاک)' : 'Smart Irrigation Scheduler (FAO-56)'}</h3>
          <div class="overview-actions" style="margin:0">
            <select class="astra-select" data-agri-crop-select>
              ${crops.map((c) => `<option value="${esc(c.id)}" ${c.id === activeCrop?.id ? 'selected' : ''}>${isFa ? c.nameFa : c.nameEn}</option>`).join('')}
            </select>
            <button class="astra-btn-sm" data-jump-module="agri_farms">${isFa ? 'تنظیم مساحت/خاک/تاریخ کاشت' : 'Edit Field Profile'}</button>
          </div>
        </div>

        ${adv?.available ? `
          <div class="panel-block agri-highlight-card">
            <p class="agri-rec-lead">${esc(adv.recommendationFa)}</p>
            <div class="metrics-grid-cards compact">
              <div class="metric-card">
                <div class="metric-label">${isFa ? 'مرحله رشد / روز پس از کاشت' : 'Growth Stage / DAP'}</div>
                <div class="metric-value" style="font-size:14px">${esc(isFa ? adv.stageInfo.stageFa : adv.stageInfo.stageEn)}</div>
                <div class="metric-meta">DAP: ${adv.dap} | ${adv.stageInfo.progressPct}% | Kc = ${adv.stageInfo.kc}</div>
              </div>
              <div class="metric-card">
                <div class="metric-label">${isFa ? 'مصرف ۷ روز آینده (ETc)' : '7-Day Crop ETc'}</div>
                <div class="metric-value">${adv.weekSummary.etcMm} mm</div>
                <div class="metric-meta">ETc = Kc × ET0</div>
              </div>
              <div class="metric-card">
                <div class="metric-label">${isFa ? 'بارش کل / مؤثر ۷ روزه' : '7-Day Rain / Effective'}</div>
                <div class="metric-value">${adv.weekSummary.rainMm} / ${adv.weekSummary.effectiveRainMm} mm</div>
                <div class="metric-meta">USDA-SCS</div>
              </div>
              <div class="metric-card">
                <div class="metric-label">${isFa ? 'آبیاری ناخالص ۷ روزه' : '7-Day Gross Irrigation'}</div>
                <div class="metric-value">${adv.weekSummary.grossIrrigationMm} mm</div>
                <div class="metric-meta">${adv.weekSummary.grossVolumeM3 !== null ? `${adv.weekSummary.grossVolumeM3.toLocaleString('en-US')} m³ (${activeFarm.areaHa} ha)` : (isFa ? 'مساحت وارد نشده' : 'Enter area for m³')}</div>
              </div>
            </div>
            ${adv.simulation.assumptions.length ? `<p class="caveat-banner warning"><strong>${isFa ? 'فرض‌های موقت:' : 'Assumptions:'}</strong> ${esc(adv.simulation.assumptions.join(' '))}</p>` : ''}
            <p class="tip-line">${esc(adv.uncertaintyFa)} | ${isFa ? 'خطای پایستگی بیلان جرم آب:' : 'Mass balance error:'} ${adv.simulation.massBalanceErrorMaxMm} mm</p>
          </div>

          <div class="panel-block">
            <h4>${isFa ? 'جدول بیلان روزانه رطوبت خاک ریشه (۱۶ روز آینده)' : '16-Day Root-Zone Soil Water Balance'}</h4>
            <div class="table-scroll">
              <table class="astra-table">
                <thead>
                  <tr>
                    <th>${isFa ? 'تاریخ (شمسی)' : 'Date'}</th>
                    <th>ET0 (mm)</th>
                    <th>Kc</th>
                    <th>ETc (mm)</th>
                    <th>${isFa ? 'بارش / مؤثر' : 'Rain / Eff'}</th>
                    <th>${isFa ? 'تخلیه Dr / RAW' : 'Dr / RAW'}</th>
                    <th>Ks</th>
                    <th>${isFa ? 'آبیاری خالص / ناخالص (mm)' : 'Net / Gross Irr'}</th>
                    <th>${isFa ? 'حجم (m³)' : 'Volume (m³)'}</th>
                  </tr>
                </thead>
                <tbody>
                  ${adv.simulation.timeline.map((row) => `
                    <tr class="${row.grossIrrigationMm > 0 ? 'agri-irr-day' : row.delayedForRain ? 'agri-rain-wait' : ''}">
                      <td>${esc(formatJalaliFromIso(row.date, false))}<div class="meta-pill">${esc(row.date.slice(5))}</div></td>
                      <td>${row.et0Mm}</td>
                      <td>${row.kc}</td>
                      <td>${row.etcMm}</td>
                      <td>${row.rainMm} / ${row.effectiveRainMm}</td>
                      <td>${row.drEndMm} / ${row.rawMm}</td>
                      <td>${row.ks}</td>
                      <td>${row.grossIrrigationMm > 0 ? `<strong>${row.netIrrigationMm} / ${row.grossIrrigationMm}</strong>` : row.delayedForRain ? (isFa ? 'صبر برای باران' : 'Wait (rain)') : '0'}</td>
                      <td>${row.grossVolumeM3 !== null && row.grossVolumeM3 > 0 ? row.grossVolumeM3.toLocaleString('en-US') : '—'}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

          ${renderProvenanceBar({
            confidence: listMissingFarmFields(activeFarm, language).length > 3 ? (isFa ? 'متوسط به پایین (اطلاعات مزرعه ناقص)' : 'Low–Moderate') : (isFa ? 'متوسط' : 'Moderate'),
            missingInfo: listMissingFarmFields(activeFarm, language),
            lastUpdate: state.lastUpdated,
            source: adv.source,
            isFa,
          })}
        ` : `<div class="empty-note">${esc(adv?.reasonFa ?? 'Unavailable')}</div>`}
      `;
    }

    /* 6. WEATHER & RAINFALL SCENARIOS */
    case 'agri_weather': {
      const sc = buildRainfallScenarios(state, activeCrop);
      return `
        <div class="two-col-stack">
          <div class="panel-block">
            <h4>${isFa ? 'پیش‌بینی ساعتی ۴۸ ساعت آینده' : '48h Hourly Forecast'}</h4>
            ${renderHourlyTempRainChart(state.weather?.hourly48h ?? [], language, 48)}
          </div>
          <div class="panel-block">
            <h4>${isFa ? 'پیش‌بینی ۱۶ روزه دما و بارش' : '16-Day Daily Outlook'}</h4>
            ${renderDaily16dChart(state.weather?.daily16d ?? [], language)}
          </div>
        </div>

        <div class="panel-block">
          <h4>${isFa ? `سناریوهای سه‌گانه بارش فصلی — ${regionName}` : `Three Seasonal Rainfall Scenarios — ${regionName}`}</h4>
          <p class="caveat-banner warning">${esc(sc.ecmwfNoteFa)}</p>
          <div class="agri-scenario-grid">
            ${sc.scenarios.map((s) => `
              <div class="agri-scenario-card sc-${esc(s.id)}">
                <h5>${esc(isFa ? s.titleFa : s.titleEn)}</h5>
                <div class="agri-mini-kpis">
                  <span><strong>${isFa ? 'بارش فصلی:' : 'Seasonal Rain:'}</strong> ${s.seasonalRainMm} mm</span>
                  <span><strong>${isFa ? `آبیاری تخمینی (${activeCrop?.nameFa ?? ''}):` : 'Est. Irrigation:'}</strong> ~${s.estimatedIrrNeedMm} mm</span>
                </div>
                <p><strong>${isFa ? 'اثر بر زمان کاشت:' : 'Planting shift:'}</strong> ${esc(s.plantingShiftFa)}</p>
                <p><strong>${isFa ? 'ریسک اصلی:' : 'Main risk:'}</strong> ${esc(s.riskFa)}</p>
                <p><strong>${isFa ? 'مدیریت پیشنهادی:' : 'Management:'}</strong> ${esc(s.managementFa)}</p>
                <div class="meta-pill">${esc(s.cropBiasFa)}</div>
              </div>`).join('')}
          </div>
        </div>
      `;
    }

    /* 7. VEGETATION MONITORING */
    case 'agri_vegetation': {
      const v = buildAgriVegetationAnalysis(state);
      return `
        <div class="panel-block">
          <h4>${isFa ? `پایش پوشش گیاهی و رطوبت کشاورزی — ${regionName}` : `Vegetation & Moisture Monitoring`}</h4>
          ${v ? `
            <p class="caveat-banner warning">${esc(v.disclaimerFa)}</p>
            <div class="metrics-grid-cards compact">
              <div class="metric-card"><div class="metric-label">NDVI Proxy</div><div class="metric-value">${v.ndviProxy}</div><div class="metric-meta">${isFa ? 'تقریب اقلیمی + MODIS' : 'Proxy + MODIS'}</div></div>
              <div class="metric-card"><div class="metric-label">EVI Proxy</div><div class="metric-value">${v.eviProxy}</div><div class="metric-meta">${isFa ? 'شاخص گیاهی تعدیل‌شده' : 'Enhanced proxy'}</div></div>
              <div class="metric-card"><div class="metric-label">NDWI Proxy</div><div class="metric-value">${v.ndwiProxy ?? '--'}</div><div class="metric-meta">${isFa ? 'شاخص رطوبت سطحی' : 'Surface water proxy'}</div></div>
              <div class="metric-card"><div class="metric-label">NDMI Proxy</div><div class="metric-value">${v.ndmiProxy ?? '--'}</div><div class="metric-meta">${isFa ? 'شاخص رطوبت تاج/ریشه' : 'Root-zone proxy'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'رطوبت خاک (سطحی / عمیق)' : 'Soil Moisture (0–7 / 28–100cm)'}</div><div class="metric-value">${v.soilMoisture0to7Pct ?? '--'}% / ${v.soilMoistureDeepPct ?? '--'}%</div><div class="metric-meta">Open-Meteo</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'اختلاف دمای زمین و هوا (TS-T2M)' : 'LST - Air Temp Gap'}</div><div class="metric-value">${v.lstGapC !== null ? `+${v.lstGapC}°C` : '--'}</div><div class="metric-meta">NASA POWER</div></div>
            </div>
            <p class="tip-line"><strong>${isFa ? 'تحلیل روند:' : 'Trend:'}</strong> ${esc(v.trendFa)} | ${esc(v.seasonHintFa)}</p>
          ` : ''}
          ${state.vegetation ? renderSeasonalVegetationChart(state.vegetation, language) : ''}
        </div>
        <div class="embedded-map-host" data-map-host></div>
      `;
    }

    /* 8. HEAT & DROUGHT ALERTS */
    case 'agri_risks': {
      const alerts = activeCrop ? buildCropRiskAlerts(activeCrop, state) : [];
      return `
        <div class="module-header-line">
          <h3>${isFa ? 'هشدارهای گرما، سرمازدگی، گردوغبار و خشکسالی محصول' : 'Crop Heat, Frost, Dust & Drought Alerts'}</h3>
          <select class="astra-select" data-agri-crop-select>
            ${crops.map((c) => `<option value="${esc(c.id)}" ${c.id === activeCrop?.id ? 'selected' : ''}>${isFa ? c.nameFa : c.nameEn}</option>`).join('')}
          </select>
        </div>
        <div class="metrics-grid-cards compact">
          <div class="metric-card"><div class="metric-label">${isFa ? 'آستانه تنش گرما' : 'Heat Threshold'}</div><div class="metric-value">${activeCrop?.heatStressThresholdC ?? '--'} °C</div><div class="metric-meta">${esc(activeCrop?.nameFa ?? '')}</div></div>
          <div class="metric-card"><div class="metric-label">${isFa ? 'حساسیت سرما' : 'Cold Sensitivity'}</div><div class="metric-value">${activeCrop?.coldSensitivityC ?? '--'} °C</div></div>
          <div class="metric-card"><div class="metric-label">${isFa ? 'روزهای ≥ ۴۰°C (۱۲ ماه گذشته)' : 'Days >=40°C (12m)'}</div><div class="metric-value">${state.heat?.daysAbove40C ?? '--'}</div><div class="metric-meta">ERA5</div></div>
          <div class="metric-card"><div class="metric-label">${isFa ? 'شاخص خشکسالی SPI-3' : 'SPI-3 Drought'}</div><div class="metric-value">${state.drought?.spi3 ?? '--'}</div><div class="metric-meta">${esc(state.drought?.classificationFa ?? '')}</div></div>
          <div class="metric-card"><div class="metric-label">${isFa ? 'ریسک گردوغبار' : 'Dust Risk'}</div><div class="metric-value">${esc(state.dust?.riskLevel ?? '--')}</div><div class="metric-meta">CAMS</div></div>
          <div class="metric-card"><div class="metric-label">${isFa ? 'کمبود فشار بخار (VPD)' : 'VPD'}</div><div class="metric-value">${state.fire?.vaporPressureDeficitKpa ?? '--'} kPa</div></div>
        </div>
        <div class="panel-block">
          <h4>${isFa ? 'لیست هشدارهای فعال ۱۶ روز آینده' : 'Active 16-Day Risk Advisories'}</h4>
          <div class="events-list">
            ${alerts.length === 0
              ? `<div class="agri-ok-note">${isFa ? 'در پیش‌بینی فعلی هشداری فراتر از آستانه‌های حساسیت محصول شناسایی نشد.' : 'No crop stress thresholds crossed in the current forecast.'}</div>`
              : alerts.map((a) => `<div class="agri-alert-row lv-${esc(a.level)}"><strong>[${esc(a.typeFa)}]</strong> ${esc(a.messageFa)}</div>`).join('')}
          </div>
          ${activeCrop?.pestsAndDiseases?.length ? `<p class="tip-line"><strong>${isFa ? 'آفات و بیماری‌های مهم برای پایش میدانی:' : 'Key Pests/Diseases:'}</strong> ${esc(activeCrop.pestsAndDiseases.join('، '))}</p>` : ''}
        </div>
      `;
    }

    /* 9. CROP KNOWLEDGE LIBRARY */
    case 'agri_kb': {
      const q = (kbQuery ?? '').trim().toLowerCase();
      const filtered = crops.filter((c) => {
        if (kbCategory && kbCategory !== 'all' && c.category !== kbCategory) return false;
        if (!q) return true;
        return c.nameFa.includes(kbQuery.trim()) || c.nameEn.toLowerCase().includes(q) || c.scientificName.toLowerCase().includes(q) || c.family.toLowerCase().includes(q);
      });
      const detail = kbOpenCropId ? findCropById(kbOpenCropId) : filtered[0];

      return `
        <div class="module-header-line">
          <h3>${isFa ? `دانشنامه ساختاریافته محصولات (${crops.length} محصول در ۷ گروه)` : `Structured Crop Knowledge Library (${crops.length} crops)`}</h3>
          <span class="meta-pill">v${esc(db?.schemaVersion ?? '1.0.0')} • JSON</span>
        </div>
        <div class="agri-kb-filters">
          <input type="text" class="astra-input-sm" data-agri-kb-search value="${esc(kbQuery ?? '')}" placeholder="${isFa ? 'جست‌وجوی نام فارسی، انگلیسی یا علمی...' : 'Search crop name...'}" />
          <select class="astra-select" data-agri-kb-cat>
            <option value="all">${isFa ? 'همه گروه‌ها (۷ گروه)' : 'All Categories (7)'}</option>
            ${categories.map((cat) => `<option value="${esc(cat.id)}" ${kbCategory === cat.id ? 'selected' : ''}>${isFa ? cat.nameFa : cat.nameEn}</option>`).join('')}
          </select>
        </div>

        <div class="two-col-stack">
          <div class="panel-block agri-kb-list">
            ${filtered.map((c) => `
              <button class="agri-kb-item ${detail?.id === c.id ? 'active' : ''}" data-agri-kb-open="${esc(c.id)}">
                <div>
                  <strong>${esc(isFa ? c.nameFa : c.nameEn)}</strong>
                  <span class="meta-pill">${esc(c.scientificName)}</span>
                </div>
                <span class="agri-status-badge st-${c.khuzestanStatus === 'not_recommended' ? 'not_yet_validated' : 'implemented'}">${esc(khuzestanStatusLabel(c.khuzestanStatus, isFa))}</span>
              </button>`).join('')}
          </div>

          <div class="panel-block">
            ${detail ? `
              <h4>${esc(detail.nameFa)} — ${esc(detail.nameEn)} <em>(${esc(detail.scientificName)})</em></h4>
              <div class="agri-detail-grid">
                <div><strong>${isFa ? 'خانواده:' : 'Family:'}</strong> ${esc(detail.family)}</div>
                <div><strong>${isFa ? 'ارقام رایج:' : 'Cultivars:'}</strong> ${esc(detail.cultivarExamples.join('، '))}</div>
                <div><strong>${isFa ? 'پنجره کاشت:' : 'Planting Window:'}</strong> ${esc(isFa ? detail.optimalPlantingWindow.labelFa : detail.optimalPlantingWindow.labelEn)}</div>
                <div><strong>${isFa ? 'برداشت:' : 'Harvest:'}</strong> ${esc(detail.harvestWindow)}</div>
                <div><strong>${isFa ? 'دمای جوانه‌زنی:' : 'Germination:'}</strong> ${detail.germinationTempC.min}–${detail.germinationTempC.max}°C (بهینه ${detail.germinationTempC.opt}°)</div>
                <div><strong>${isFa ? 'رشد بهینه:' : 'Optimal Temp:'}</strong> ${detail.optimalGrowthTempC.min}–${detail.optimalGrowthTempC.max}°C</div>
                <div><strong>${isFa ? 'آستانه گرما / سرما:' : 'Heat / Cold:'}</strong> ${detail.heatStressThresholdC}°C / ${detail.coldSensitivityC}°C</div>
                <div><strong>GDD:</strong> Base ${detail.gddBaseC}°C • ${detail.gddToMaturity}</div>
                <div><strong>${isFa ? 'ضرایب Kc:' : 'FAO-56 Kc:'}</strong> ini ${detail.kc.ini} | mid ${detail.kc.mid} | end ${detail.kc.end}</div>
                <div><strong>${isFa ? 'مراحل رشد (روز):' : 'Stages (days):'}</strong> ${detail.growthStages.init} / ${detail.growthStages.dev} / ${detail.growthStages.mid} / ${detail.growthStages.late}</div>
                <div><strong>${isFa ? 'عمق ریشه:' : 'Root Depth:'}</strong> ${detail.rootDepthM.init}–${detail.rootDepthM.max} m</div>
                <div><strong>${isFa ? 'نیاز آبی فصل:' : 'Water Req:'}</strong> ${detail.seasonalWaterReqMm.min}–${detail.seasonalWaterReqMm.max} mm</div>
                <div><strong>${isFa ? 'آستانه شوری (ECe):' : 'Salinity (ECe):'}</strong> ${detail.salinityThresholdDsM} dS/m (شیب ${detail.salinitySlopePctPerDsM}%/dS/m)</div>
                <div><strong>${isFa ? 'بافت خاک / pH:' : 'Soil / pH:'}</strong> ${esc(detail.soilTextures.join(', '))} | ${detail.phRange.min}–${detail.phRange.max}</div>
                <div><strong>${isFa ? 'زهکشی:' : 'Drainage:'}</strong> ${esc(detail.drainageReq)}</div>
                <div><strong>${isFa ? 'اعتبارسنجی منطقه‌ای:' : 'Validation:'}</strong> ${statusPill(detail.validationStatus, isFa)}</div>
              </div>
              <p class="tip-line"><strong>${isFa ? 'ریسک‌های اقلیمی:' : 'Climate Risks:'}</strong> ${esc(detail.climateRisks.join(' | '))}</p>
              <p class="tip-line"><strong>${isFa ? 'آفات و بیماری‌ها:' : 'Pests & Diseases:'}</strong> ${esc(detail.pestsAndDiseases.join(' | '))}</p>
              <p class="tip-line"><strong>${isFa ? 'منابع علمی:' : 'References:'}</strong> ${esc(detail.references.join(' • '))}</p>
              <div class="overview-actions">
                <button class="astra-btn-primary" data-agri-inspect-crop="${esc(detail.id)}">${isFa ? 'محاسبه تقویم کاشت و آبیاری' : 'Compute Calendar & Irrigation'}</button>
              </div>
            ` : `<div class="empty-note">${isFa ? 'محصولی یافت نشد.' : 'No crop found.'}</div>`}
          </div>
        </div>
      `;
    }

    /* 10. AGRICULTURAL AI ASSISTANT */
    case 'agri_assistant': {
      return `
        <div class="panel-block ai-panel">
          <div class="module-header-line">
            <h4>${isFa ? 'دستیار هوشمند کشاورزی ASTRA-X (مبتنی بر ابزارهای علمی واقعی)' : 'ASTRA-X Agricultural AI Advisor (Tool-Routed)'}</h4>
            <span class="meta-pill">${isFa ? 'مزرعه فعال:' : 'Farm:'} ${esc(activeFarm?.name ?? '--')} ${agriContext?.lastCropId ? `• ${esc(findCropById(agriContext.lastCropId)?.nameFa ?? '')}` : ''}</span>
          </div>
          <div class="ai-chips">
            ${AGRI_SUGGESTED_QUESTIONS[language].map((p) => `<button class="astra-btn-sm" data-agri-preset="${esc(p)}">${esc(p)}</button>`).join('')}
          </div>
          <div class="ai-chat-log" data-agri-log>
            ${agriMessages.map((m) => `
              <div class="ai-msg ${m.role}">
                <div class="ai-msg-role">
                  ${m.role === 'user' ? (isFa ? 'کشاورز / شما' : 'Farmer / You') : 'ASTRA-X AGRICULTURE'}
                  ${m.engineMode ? `<span class="meta-pill">${esc(m.engineMode)}</span>` : ''}
                </div>
                <div class="ai-msg-body">${esc(m.text).replace(/\n/g, '<br/>')}</div>
                ${m.toolTrace?.length ? `<div class="agri-tool-trace">${isFa ? 'ابزارهای فراخوانی‌شده:' : 'Tools called:'} ${m.toolTrace.map((tt) => `<code>${esc(tt)}</code>`).join(' ')}</div>` : ''}
                ${m.followUps?.length ? `<div class="agri-followups"><strong>${isFa ? 'برای دقت بیشتر پاسخ دهید:' : 'Follow-up questions:'}</strong> ${esc(m.followUps.join(' • '))}</div>` : ''}
                ${m.source ? `<div class="meta-pill" style="margin-top:4px">${isFa ? 'منبع:' : 'Source:'} ${esc(m.source)} | ${isFa ? 'اطمینان:' : 'Confidence:'} ${esc(m.confidence)} | ${esc(m.dataTimestamp ?? '')}</div>` : ''}
                ${m.recommendedModule ? `<button class="astra-btn-sm" style="margin-top:6px" data-jump-module="${esc(m.recommendedModule)}">${isFa ? 'بازکردن ماژول و جدول مرتبط' : 'Open Related Module'}</button>` : ''}
              </div>`).join('')}
            ${agriLoading ? `<div class="ai-msg assistant">${isFa ? 'در حال فراخوانی موتورهای علمی...' : 'Running scientific engines...'}</div>` : ''}
          </div>
          <form class="ai-input-row" data-agri-ai-form>
            <input type="text" class="astra-input" data-agri-ai-input placeholder="${isFa ? 'مثلاً: فردا مزرعه گندم را آبیاری کنم یا برای باران صبر کنم؟' : 'Ask about planting, irrigation, crops, rain...'}" />
            <button type="submit" class="astra-btn-primary">${isFa ? 'تحلیل و پاسخ' : 'Analyze'}</button>
          </form>
        </div>
      `;
    }

    default:
      return '';
  }
}

export function renderScientificSourcesPanel(isFa) {
  return `
    <div class="panel-block" style="margin-top:12px">
      <h4>${isFa ? 'ماتریس اعتبارسنجی زیرسیستم‌های ASTRA-X' : 'Subsystem Validation Status Matrix'}</h4>
      <div class="table-scroll">
        <table class="astra-table">
          <thead><tr><th>${isFa ? 'زیرسیستم' : 'Subsystem'}</th><th>${isFa ? 'وضعیت اعتبارسنجی' : 'Status'}</th><th>${isFa ? 'یادداشت شفاف' : 'Notes'}</th></tr></thead>
          <tbody>
            ${SUBSYSTEM_VALIDATION_MATRIX.map((row) => `
              <tr>
                <td><strong>${esc(isFa ? row.nameFa : row.nameEn)}</strong></td>
                <td>${statusPill(row.status, isFa)}</td>
                <td>${esc(row.noteFa)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel-block" style="margin-top:12px">
      <h4>${isFa ? 'مستندات منابع علمی، مدل‌ها و پلتفرم‌های کشاورزی' : 'Scientific Platforms, Models & Data Sources'}</h4>
      <div class="table-scroll">
        <table class="astra-table">
          <thead><tr><th>${isFa ? 'منبع / مدل' : 'Resource'}</th><th>${isFa ? 'دسترسی / API' : 'Access / API'}</th><th>${isFa ? 'تفکیک / به‌روزرسانی' : 'Resolution / Freq'}</th><th>${isFa ? 'محدودیت‌ها' : 'Limitations'}</th><th>${isFa ? 'وضعیت' : 'Status'}</th></tr></thead>
          <tbody>
            ${SCIENTIFIC_DATA_SOURCES.map((s) => `
              <tr>
                <td><strong>${esc(s.name)}</strong><div class="meta-pill">${esc(s.group)} • ${esc(s.license)}</div></td>
                <td style="font-size:11px">${esc(s.apiAvailability)}<div class="meta-pill">${esc(s.url)}</div></td>
                <td style="font-size:11px">${esc(s.spatialRes)}<div class="meta-pill">${esc(s.updateFreq)}</div></td>
                <td style="font-size:11px;max-width:260px">${esc(isFa ? s.notesFa : s.limitations)}</td>
                <td>${statusPill(s.status, isFa)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel-block" style="margin-top:12px">
      <h4>${isFa ? 'گزینه‌های فنی اجرای FAO AquaCrop (شفافیت معماری)' : 'FAO AquaCrop Execution Options'}</h4>
      <div class="agri-scenario-grid">
        ${AQUACROP_INTEGRATION_OPTIONS.map((o) => `
          <div class="agri-scenario-card">
            <h5>${esc(o.option)}</h5>
            <div class="meta-pill">${esc(o.feasibility)}</div>
            <p>+ ${esc(o.pros)}</p>
            <p>- ${esc(o.cons)}</p>
          </div>`).join('')}
      </div>
    </div>
  `;
}
