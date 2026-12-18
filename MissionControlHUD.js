import { apiFetch } from './staticApi.js';
import { KHUZESTAN_REGIONS } from './regions.js';
import { clearAstraClientCache, fetchSoilGridsAdapter } from './dataEngine.js';
import { buildPrintableHtmlReport, exportReportCsv, exportReportJson, } from './reportGenerator.js';
import { runAllAstraVerificationTests, } from './testSuite.js';
import { runAllAgriValidationTests } from './agriTestSuite.js';
import { describeWeatherCode, TRANSLATIONS } from './translations.js';
import { renderDaily16dChart, renderDustForecastChart, renderHourlyTempRainChart, renderSeasonalVegetationChart, } from './Charts.js';
import { KhuzestanMapEngine } from './MapEngine.js';
import { createEmptyFarm, loadFarms, saveFarms } from './farmProfiles.js';
import { routeAndAnswerAgriQuestion } from './agriAgent.js';
import { AGRI_MODULE_LABELS, AGRI_MODULE_ORDER, renderAgriModuleContent, renderScientificSourcesPanel } from './agriUI.js';
const MODULE_ORDER = [
    'overview',
    'weather',
    'forecast',
    'heat',
    'drought',
    'vegetation',
    'fire',
    'water',
    'dust',
    'assistant',
    'reports',
    'settings',
];
function escapeHtml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
function formatTimeShort(iso) {
    if (!iso)
        return '--';
    return iso.length >= 16 ? iso.slice(11, 16) : iso;
}
export class MissionControlHUD {
    constructor(root, initialState, callbacks) {
        this.language = 'fa';
        this.workspaceMode = 'agri';
        this.activeModule = 'agri_overview';
        this.forecastSubTab = 'short';
        this.hudCollapsed = false;
        this.showOverviewMap = false;
        this.spatialCardsVisible = false;
        this.mapEngine = null;
        this.aiMessages = [];
        this.aiLoading = false;
        this.testResults = [];
        this.apiHealthInfo = null;
        // Agricultural Intelligence state
        this.farms = loadFarms();
        this.activeFarmId = this.farms[0]?.id ?? null;
        this.selectedCropId = this.farms[0]?.currentCropId ?? 'wheat';
        this.suitMonth = null;
        this.kbCategory = 'all';
        this.kbQuery = '';
        this.kbOpenCropId = 'wheat';
        this.agriMessages = [];
        this.agriLoading = false;
        this.agriContext = {};
        this.soilGridsResult = null;
        this.soilGridsLoading = false;
        this.root = root;
        this.state = initialState;
        this.callbacks = callbacks;
        this.seedInitialAiGreeting();
        this.render();
    }
    getActiveFarm() {
        return this.farms.find((f) => f.id === this.activeFarmId) ?? this.farms[0] ?? null;
    }
    seedInitialAiGreeting() {
        this.aiMessages = [
            {
                role: 'assistant',
                text: this.language === 'fa'
                    ? 'سلام! من ASTRA INTELLIGENCE هستم. سؤالات خود را درباره وضعیت فعلی، بارش، موج گرما، خشکسالی، پوشش گیاهی یا گردوغبار خوزستان و اندیمشک بپرسید تا بر پایه داده‌های واقعی پاسخ دهم.'
                    : 'Hello! I am ASTRA INTELLIGENCE. Ask about Andimeshk or Khuzestan weather, rain probability, heatwaves, drought SPI, vegetation, or dust—all answers are grounded in real retrieved telemetry.',
            },
        ];
        this.agriMessages = [
            {
                role: 'assistant',
                engineMode: 'agri-tool-router',
                text: this.language === 'fa'
                    ? 'سلام! من دستیار هوش کشاورزی ASTRA-X هستم. سؤالات خود را درباره اینکه الان چه محصولی بکارید، بهترین تاریخ کاشت، زمان و حجم آبیاری (FAO-56)، سناریوهای بارش یا ریسک‌های گرما و خشکسالی بپرسید تا با فراخوانی موتورهای علمی پاسخ دهم.'
                    : 'Hello! I am the ASTRA-X Agricultural Intelligence Advisor. Ask what to plant, optimal planting dates, FAO-56 irrigation timing & volumes, rainfall scenarios, or heat/drought risks.',
            },
        ];
    }
    setState(next) {
        this.state = next;
        this.render();
    }
    getLanguage() {
        return this.language;
    }
    setSpatialCardsVisibleState(visible) {
        this.spatialCardsVisible = visible;
        this.render();
    }
    renderScientificCard(res) {
        if (!res)
            return '';
        const isFa = this.language === 'fa';
        return `
      <div class="sci-proof-card">
        <div class="sci-proof-header">
          <span class="sci-badge">${isFa ? 'خروجی موتور تحلیل علمی (قابل بازتولید)' : 'Reproducible Scientific Analysis Output'}</span>
          <span class="sci-source">${escapeHtml(res.source)}</span>
        </div>
        <div class="sci-grid">
          <div><strong>${isFa ? '۱. پرسش پژوهشی:' : '1. Research Question:'}</strong> ${escapeHtml(isFa ? res.researchQuestionFa : res.researchQuestionEn)}</div>
          <div><strong>${isFa ? '۲. داده ورودی:' : '2. Input Data:'}</strong> ${escapeHtml(res.inputData)}</div>
          <div><strong>${isFa ? '۳. روش محاسبه:' : '3. Methodology:'}</strong> ${escapeHtml(isFa ? res.methodologyFa : res.methodologyEn)}</div>
          <div><strong>${isFa ? '۴. نتیجه:' : '4. Result:'}</strong> ${escapeHtml(isFa ? res.resultSummaryFa : res.resultSummaryEn)}</div>
          <div><strong>${isFa ? '۵. سطح اطمینان:' : '5. Confidence:'}</strong> ${escapeHtml(isFa ? res.confidenceFa : res.confidenceEn)}</div>
          <div><strong>${isFa ? '۶. محدودیت‌ها:' : '6. Limitations:'}</strong> ${escapeHtml(isFa ? res.limitationsFa : res.limitationsEn)}</div>
          <div class="sci-repro"><strong>${isFa ? '۷-۸. پارامترهای بازتولید:' : '7–8. Reproducible Params:'}</strong> <code>${escapeHtml(JSON.stringify(res.reproducibleParams))}</code></div>
        </div>
      </div>
    `;
    }
    renderModuleContent() {
        if (this.activeModule.startsWith('agri_')) {
            return renderAgriModuleContent({
                moduleId: this.activeModule,
                state: this.state,
                language: this.language,
                farms: this.farms,
                activeFarm: this.getActiveFarm(),
                selectedCropId: this.selectedCropId,
                suitMonth: this.suitMonth,
                kbCategory: this.kbCategory,
                kbQuery: this.kbQuery,
                kbOpenCropId: this.kbOpenCropId,
                agriMessages: this.agriMessages,
                agriLoading: this.agriLoading,
                agriContext: this.agriContext,
                soilGridsResult: this.soilGridsResult,
                soilGridsLoading: this.soilGridsLoading,
            });
        }
        const t = TRANSLATIONS[this.language];
        const isFa = this.language === 'fa';
        const { weather, airQuality, verification, heat, drought, vegetation, fire, water, dust, extended, region } = this.state;
        const cur = weather?.current;
        if (this.state.loading && !weather) {
            return `<div class="loading-box">${isFa ? 'در حال دریافت داده‌های واقعی از Open-Meteo و NASA...' : 'Retrieving live telemetry from Open-Meteo & NASA...'}</div>`;
        }
        switch (this.activeModule) {
            case 'overview': {
                const tempStr = cur?.temperatureC !== null && cur?.temperatureC !== undefined
                    ? `${cur.temperatureC.toFixed(1)}°C`
                    : '--';
                const alerts = [];
                if ((cur?.todayMaxC ?? 0) >= 40)
                    alerts.push(t.cards.heatAlert);
                if ((dust?.riskLevel === 'HIGH' || dust?.riskLevel === 'SEVERE')) {
                    alerts.push(t.cards.dustAlert);
                }
                if ((cur?.todayRainProbPct ?? 0) >= 45)
                    alerts.push(t.cards.rainAlert);
                return `
          <div class="overview-grid">
            <div class="overview-hero">
              <div class="hero-temp-row">
                <div class="hero-temp">${tempStr}</div>
                <div class="hero-cond">
                  <div class="cond-title">${describeWeatherCode(cur?.weatherCode ?? null, this.language)}</div>
                  <div class="cond-sub">
                    <span class="tag-obs">${t.observationLabel}</span>
                    ${t.metrics.minMax}: <strong>${cur?.todayMaxC ?? '--'}° / ${cur?.todayMinC ?? '--'}°</strong>
                    • ${t.metrics.rainProb}: <strong>${cur?.todayRainProbPct ?? '--'}%</strong>
                  </div>
                </div>
              </div>
              <div class="alert-strip ${alerts.length > 0 ? 'has-alert' : ''}">
                <strong>${t.cards.activeAlerts}:</strong>
                <span>${alerts.length > 0 ? alerts.join(' | ') : t.cards.noSevereAlerts}</span>
              </div>
              <div class="overview-actions">
                <button class="astra-btn-sm" data-focus-andimeshk>${t.cards.quickFocusAndimeshk}</button>
                <button class="astra-btn-sm" data-toggle-overview-map>${this.showOverviewMap ? (isFa ? 'بستن نقشه خوزستان' : 'Hide Khuzestan Map') : (isFa ? 'نقشه تعاملی خوزستان و لایه‌های NASA' : 'Open Khuzestan Map & NASA Layers')}</button>
                <button class="astra-btn-sm" data-jump-module="forecast">${isFa ? 'پیش‌بینی ۴۸ ساعته و ۱۶ روزه' : '48h & 16d Forecast'}</button>
                <button class="astra-btn-sm" data-jump-module="assistant">${isFa ? 'پرسش از ASTRA AI' : 'Ask ASTRA AI'}</button>
              </div>
              <p class="tip-line">${t.cards.clickMapTip}</p>
            </div>
            <div class="overview-chart-box">
              <div class="box-title">${t.cards.next24h} <span class="tag-fcst">${t.forecastLabel}</span></div>
              ${renderHourlyTempRainChart(weather?.hourly48h ?? [], this.language, 24)}
            </div>
          </div>
          ${this.showOverviewMap ? `<div class="embedded-map-host" data-map-host></div>` : ''}
        `;
            }
            case 'weather': {
                const rows = [
                    [t.metrics.temperature, cur?.temperatureC !== null && cur?.temperatureC !== undefined ? `${cur.temperatureC.toFixed(1)} °C` : '--', t.observationLabel, weather?.metadata.provider ?? 'Open-Meteo'],
                    [t.metrics.feelsLike, cur?.apparentTemperatureC !== null && cur?.apparentTemperatureC !== undefined ? `${cur.apparentTemperatureC.toFixed(1)} °C` : '--', t.estimateLabel, 'Open-Meteo'],
                    [t.metrics.minMax, `${cur?.todayMaxC ?? '--'} °C / ${cur?.todayMinC ?? '--'} °C`, t.forecastLabel, 'Open-Meteo Daily'],
                    [t.metrics.humidity, cur?.humidityPct !== null && cur?.humidityPct !== undefined ? `${cur.humidityPct} %` : '--', t.observationLabel, 'Open-Meteo'],
                    [t.metrics.wind, `${cur?.windSpeedKmh ?? '--'} km/h (${cur?.windDirectionDeg ?? '--'}°)`, t.observationLabel, 'Open-Meteo 10m'],
                    [t.metrics.pressure, `${cur?.surfacePressureHpa ?? '--'} hPa`, t.observationLabel, 'Open-Meteo'],
                    [t.metrics.precipitation, `${cur?.precipitationMm ?? '--'} mm`, t.observationLabel, 'Open-Meteo'],
                    [t.metrics.rainProb, `${cur?.todayRainProbPct ?? '--'} %`, t.forecastLabel, 'Open-Meteo'],
                    [t.metrics.cloudCover, `${cur?.cloudCoverPct ?? '--'} %`, t.observationLabel, 'Open-Meteo'],
                    [t.metrics.uvIndex, `${cur?.uvIndex ?? '--'}`, t.estimateLabel, 'Open-Meteo / CAMS'],
                    [t.metrics.sunriseSunset, `${formatTimeShort(cur?.sunrise)} / ${formatTimeShort(cur?.sunset)}`, t.observationLabel, 'Astronomical'],
                ];
                return `
          <div class="module-header-line">
            <h3>${t.modules.weather} — ${isFa ? region.nameFa : region.nameEn}</h3>
            <span class="meta-pill">${t.timestampLabel}: ${escapeHtml(cur?.timestamp ?? '--')}</span>
          </div>
          <div class="metrics-grid-cards">
            ${rows
                    .map(([label, val, kind, src]) => `
              <div class="metric-card">
                <div class="metric-label">${label}</div>
                <div class="metric-value">${val}</div>
                <div class="metric-meta"><span>${kind}</span> • <span>${src}</span></div>
              </div>`)
                    .join('')}
          </div>
          <div class="embedded-map-host" data-map-host></div>
        `;
            }
            case 'forecast': {
                return `
          <div class="subtab-bar">
            <button class="subtab-btn ${this.forecastSubTab === 'short' ? 'active' : ''}" data-fcst-tab="short">
              ${isFa ? 'پیش‌بینی ۴۸ ساعته، ۱۶ روزه و ارزیابی مدل (Module B)' : '48h Hourly, 16d Daily & Verification (Module B)'}
            </button>
            <button class="subtab-btn ${this.forecastSubTab === 'extended' ? 'active' : ''}" data-fcst-tab="extended">
              ${isFa ? 'تحلیل میان‌مدت و احتمالاتی اقلیمی (Module C)' : 'Extended Probabilistic Climate Outlook (Module C)'}
            </button>
          </div>
          ${this.forecastSubTab === 'short'
                    ? `
            <div class="two-col-stack">
              <div class="panel-block">
                <h4>${t.cards.hourly48hTitle}</h4>
                ${renderHourlyTempRainChart(weather?.hourly48h ?? [], this.language, 48)}
              </div>
              <div class="panel-block">
                <h4>${t.cards.daily16dTitle}</h4>
                ${renderDaily16dChart(weather?.daily16d ?? [], this.language)}
              </div>
            </div>
            <div class="panel-block">
              <h4>${t.cards.verificationTitle}</h4>
              <div class="metrics-grid-cards compact">
                <div class="metric-card"><div class="metric-label">Model MAE</div><div class="metric-value">${verification?.modelMaeC ?? '--'} °C</div><div class="metric-meta">${verification?.sampleSizeDays ?? 0}d out-of-sample</div></div>
                <div class="metric-card"><div class="metric-label">Persistence Baseline MAE</div><div class="metric-value">${verification?.persistenceMaeC ?? '--'} °C</div><div class="metric-meta">Yesterday = Today</div></div>
                <div class="metric-card"><div class="metric-label">Climatology MAE</div><div class="metric-value">${verification?.climatologyMaeC ?? '--'} °C</div><div class="metric-meta">Rolling 45d Mean</div></div>
                <div class="metric-card"><div class="metric-label">Model RMSE / Bias</div><div class="metric-value">${verification?.modelRmseC ?? '--'} / ${verification?.modelBiasC ?? '--'} °C</div><div class="metric-meta">ERA5 vs NASA MERRA-2</div></div>
                <div class="metric-card"><div class="metric-label">Precip Brier Score</div><div class="metric-value">${verification?.precipBrierScore ?? '--'}</div><div class="metric-meta">P/R: ${verification?.precipPrecision ?? '--'} / ${verification?.precipRecall ?? '--'}</div></div>
              </div>
              <p class="caveat-banner">${isFa ? verification?.calibrationNoteFa : verification?.calibrationNoteEn}</p>
            </div>
          `
                    : `
            <div class="panel-block">
              <h4>${t.cards.extendedTitle}</h4>
              <p class="caveat-banner warning">${t.cards.extendedCaveat}</p>
              <div class="metrics-grid-cards">
                <div class="metric-card"><div class="metric-label">${isFa ? 'میانگین بیشینه ۱۶ روز آینده' : 'Next 16d Mean Max'}</div><div class="metric-value">${extended?.next16DaysMeanMaxC ?? '--'} °C</div><div class="metric-meta">${isFa ? 'نرم ۵ ساله هم‌فصل:' : '5-yr Analog:'} ${extended?.historicalPeriodMeanMaxC ?? '--'} °C</div></div>
                <div class="metric-card"><div class="metric-label">${isFa ? 'احتمال شرایط گرم‌تر از نرمال' : 'Warmer-than-Normal Prob'}</div><div class="metric-value">${extended?.warmerProbabilityPct ?? '--'} %</div><div class="metric-meta">${isFa ? 'احتمال سردتر:' : 'Cooler:'} ${extended?.coolerProbabilityPct ?? '--'} %</div></div>
                <div class="metric-card"><div class="metric-label">${isFa ? 'احتمال شرایط مرطوب‌تر از نرمال' : 'Wetter-than-Normal Prob'}</div><div class="metric-value">${extended?.wetterProbabilityPct ?? '--'} %</div><div class="metric-meta">${isFa ? 'احتمال خشک‌تر:' : 'Drier:'} ${extended?.drierProbabilityPct ?? '--'} %</div></div>
                <div class="metric-card"><div class="metric-label">${isFa ? 'جمع بارش ۱۶ روزه در برابر نرم' : '16d Precip vs Analog'}</div><div class="metric-value">${extended?.next16DaysTotalPrecipMm ?? '--'} mm</div><div class="metric-meta">${isFa ? 'میانگین تاریخی:' : 'Hist Mean:'} ${extended?.historicalPeriodMeanPrecipMm ?? '--'} mm</div></div>
              </div>
              ${this.renderScientificCard(extended?.scientificResult)}
            </div>
          `}
        `;
            }
            case 'heat':
                return `
          <div class="panel-block">
            <h4>${t.cards.heatTitle}</h4>
            <p class="caveat-banner warning">${t.cards.heatCaveat}</p>
            <div class="metrics-grid-cards">
              <div class="metric-card"><div class="metric-label">${isFa ? 'روزهای ≥ ۴۰ درجه (۱۲ ماه)' : 'Hot Days >= 40°C (12m)'}</div><div class="metric-value">${heat?.daysAbove40C ?? '--'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'روزهای بحرانی ≥ ۴۵ درجه' : 'Extreme Days >= 45°C'}</div><div class="metric-value">${heat?.daysAbove45C ?? '--'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'شب‌های گرم ≥ ۲۸ درجه' : 'Warm Nights >= 28°C'}</div><div class="metric-value">${heat?.warmNightsAbove28C ?? '--'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'بیشترین تداوم موج گرما' : 'Max Heatwave Streak'}</div><div class="metric-value">${heat?.maxHeatwaveStreakDays ?? '--'} ${isFa ? 'روز' : 'days'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'اختلاف دمای سطح زمین با هوا (TS-T2M)' : 'Land Skin vs 2m Air Gap'}</div><div class="metric-value">${heat?.airVsSurfaceDiffC !== null && heat?.airVsSurfaceDiffC !== undefined ? `+${heat.airVsSurfaceDiffC} °C` : '--'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'شاخص تنش گرمایی فعلی' : 'Current Heat Stress Index'}</div><div class="metric-value">${heat?.latestHeatStressIndex ?? '--'} °C</div></div>
            </div>
            ${this.renderScientificCard(heat?.scientificResult)}
          </div>
        `;
            case 'drought':
                return `
          <div class="panel-block">
            <h4>${t.cards.droughtTitle}</h4>
            <p class="caveat-banner warning">${t.cards.droughtCaveat}</p>
            <div class="metrics-grid-cards">
              <div class="metric-card"><div class="metric-label">${isFa ? 'بارش ۱۲ ماهه در برابر نرم ۵ ساله' : '12m Precip vs 5y Mean'}</div><div class="metric-value">${drought?.annualPrecipMm ?? '--'} / ${drought?.historicalMeanAnnualPrecipMm ?? '--'} mm</div><div class="metric-meta">${isFa ? 'انحراف:' : 'Anomaly:'} ${drought?.precipAnomalyPct ?? '--'}%</div></div>
              <div class="metric-card"><div class="metric-label">SPI-1 / SPI-3 / SPI-6</div><div class="metric-value">${drought?.spi1 ?? '--'} / ${drought?.spi3 ?? '--'} / ${drought?.spi6 ?? '--'}</div><div class="metric-meta">${isFa ? drought?.classificationFa : drought?.classificationEn}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'رطوبت سطحی و ریشه‌ای خاک' : 'Top / Root Soil Moisture'}</div><div class="metric-value">${drought?.topSoilMoisturePct ?? '--'}% / ${drought?.rootSoilMoisturePct ?? '--'}%</div><div class="metric-meta">Open-Meteo + NASA POWER</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'تراز آبی اقلیمی (P - ET0)' : 'Water Balance (P - ET0)'}</div><div class="metric-value">${drought?.waterBalanceMm ?? '--'} mm</div></div>
            </div>
            ${this.renderScientificCard(drought?.scientificResult)}
          </div>
        `;
            case 'vegetation':
                return `
          <div class="panel-block">
            <h4>${t.cards.vegetationTitle}</h4>
            <p class="caveat-banner warning">${t.cards.vegetationCaveat}</p>
            <div class="metrics-grid-cards">
              <div class="metric-card"><div class="metric-label">${vegetation?.ndviObservedMonths ? 'NDVI (MODIS observed)' : 'NDVI proxy (not satellite)'} / EVI proxy</div><div class="metric-value">${vegetation?.ndviProxy ?? '--'} / ${vegetation?.eviProxy ?? '--'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'همبستگی با بارش (r)' : 'Precip Correlation (r)'}</div><div class="metric-value">${vegetation?.precipVegCorrelation ?? '--'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'همبستگی با دما (r)' : 'Temp Correlation (r)'}</div><div class="metric-value">${vegetation?.tempVegCorrelation ?? '--'}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'کاربری زمین منطقه (برآورد)' : 'Regional Land Cover Mix'}</div><div class="metric-value" style="font-size:13px">${isFa ? `پوشش سبز ${vegetation?.landCoverSummary.vegetatedIrrigatedPct}% | بایر ${vegetation?.landCoverSummary.bareAridPct}% | شهری ${vegetation?.landCoverSummary.urbanBuiltPct}% | آب ${vegetation?.landCoverSummary.waterWetlandPct}%` : `Veg ${vegetation?.landCoverSummary.vegetatedIrrigatedPct}% | Arid ${vegetation?.landCoverSummary.bareAridPct}% | Urban ${vegetation?.landCoverSummary.urbanBuiltPct}% | Water ${vegetation?.landCoverSummary.waterWetlandPct}%`}</div></div>
            </div>
            ${vegetation ? renderSeasonalVegetationChart(vegetation, this.language) : ''}
            ${this.renderScientificCard(vegetation?.scientificResult)}
            <div class="embedded-map-host" data-map-host></div>
          </div>
        `;
            case 'fire':
                return `
          <div class="panel-block">
            <h4>${t.cards.fireTitle}</h4>
            <p class="caveat-banner warning">${t.cards.fireCaveat}</p>
            <div class="metrics-grid-cards">
              <div class="metric-card"><div class="metric-label">${isFa ? 'امتیاز ریسک جوی حریق' : 'Fire Weather Risk Score'}</div><div class="metric-value">${fire?.thermalRiskScore ?? '--'} / 100</div><div class="metric-meta">${isFa ? fire?.riskLabelFa : fire?.riskLabelEn}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'کمبود فشار بخار (VPD)' : 'Vapor Pressure Deficit'}</div><div class="metric-value">${fire?.vaporPressureDeficitKpa ?? '--'} kPa</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'رخدادهای EONET رصدشده' : 'Tracked Regional EONET'}</div><div class="metric-value">${fire?.nearbyEvents.length ?? 0}</div></div>
            </div>
            <div class="events-list">
              ${(fire?.nearbyEvents.length ?? 0) === 0
                    ? `<div class="empty-note">${isFa ? 'در شعاع ۱۲۰۰ کیلومتری رخداد فعال حرارتی در فید EONET گزارش نشده است.' : 'No active thermal/smoke events within 1200 km in NASA EONET feed.'}</div>`
                    : fire.nearbyEvents
                        .map((ev) => `<div class="event-row"><strong>${escapeHtml(ev.title)}</strong><span>${escapeHtml(ev.category)} • ${ev.distanceKm} km • ${ev.date.slice(0, 10)}</span></div>`)
                        .join('')}
            </div>
            ${this.renderScientificCard(fire?.scientificResult)}
            <div class="embedded-map-host" data-map-host></div>
          </div>
        `;
            case 'water':
                return `
          <div class="panel-block">
            <h4>${t.cards.waterTitle}</h4>
            <div class="table-scroll">
              <table class="astra-table">
                <thead>
                  <tr>
                    <th>${isFa ? 'حوضه / تالاب' : 'Basin / Wetland'}</th>
                    <th>${isFa ? 'بارش ۹۰ روز (mm)' : '90d Precip (mm)'}</th>
                    <th>${isFa ? 'تبخیر-تعرق مرجع (mm)' : '90d ET0 (mm)'}</th>
                    <th>${isFa ? 'تراز اقلیمی (mm)' : 'Climatic Balance'}</th>
                    <th>${isFa ? 'رطوبت سطحی' : 'Surface Wetness'}</th>
                    <th>${isFa ? 'وضعیت' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody>
                  ${(water?.basins ?? [])
                    .map((b) => `<tr>
                        <td><strong>${isFa ? b.nameFa : b.nameEn}</strong></td>
                        <td>${b.precip90dMm}</td>
                        <td>${b.et090dMm}</td>
                        <td>${b.netClimaticBalanceMm}</td>
                        <td>${b.surfaceWetnessPct !== null ? `${b.surfaceWetnessPct}%` : '--'}</td>
                        <td>${isFa ? b.statusFa : b.statusEn}</td>
                      </tr>`)
                    .join('')}
                </tbody>
              </table>
            </div>
            ${this.renderScientificCard(water?.scientificResult)}
            <div class="embedded-map-host" data-map-host></div>
          </div>
        `;
            case 'dust':
                return `
          <div class="panel-block">
            <h4>${t.cards.dustTitle}</h4>
            <p class="caveat-banner warning">${t.cards.dustCaveat}</p>
            <div class="metrics-grid-cards">
              <div class="metric-card"><div class="metric-label">${t.metrics.dust}</div><div class="metric-value">${dust?.currentDustUgM3 ?? (isFa ? 'ناموجود' : 'Unavailable')} µg/m³</div><div class="metric-meta">Risk: ${dust?.riskLevel ?? '--'}</div></div>
              <div class="metric-card"><div class="metric-label">${t.metrics.aod}</div><div class="metric-value">${dust?.currentAod ?? (isFa ? 'ناموجود' : 'Unavailable')}</div></div>
              <div class="metric-card"><div class="metric-label">${t.metrics.pm10}</div><div class="metric-value">${dust?.currentPm10 !== null && dust?.currentPm10 !== undefined ? `${dust.currentPm10} µg/m³` : (isFa ? 'داده معتبر ناموجود' : 'No Valid Reading')}</div></div>
              <div class="metric-card"><div class="metric-label">${t.metrics.pm25}</div><div class="metric-value">${dust?.currentPm25 !== null && dust?.currentPm25 !== undefined ? `${dust.currentPm25} µg/m³` : (isFa ? 'داده معتبر ناموجود' : 'No Valid Reading')}</div></div>
              <div class="metric-card"><div class="metric-label">${isFa ? 'خشکی سطح خاک' : 'Topsoil Dryness'}</div><div class="metric-value">${dust?.soilDrynessFactor ?? '--'}</div><div class="metric-meta">1 - GWETTOP</div></div>
            </div>
            ${renderDustForecastChart(airQuality?.hourly ?? [], this.language, dust)}
            ${this.renderScientificCard(dust?.scientificResult)}
          </div>
        `;
            case 'assistant': {
                const samplesFa = [
                    'فردا در اندیمشک باران می‌بارد؟',
                    'گرم‌ترین روز این هفته چه روزی است؟',
                    'آیا اندیمشک وارد دوره خشکسالی شده؟',
                    'وضعیت پوشش گیاهی اطراف دزفول چگونه تغییر کرده؟',
                ];
                const samplesEn = [
                    'Will it rain tomorrow in Andimeshk?',
                    'Which day is warmest this week?',
                    'Has Andimeshk entered drought conditions?',
                    'How is vegetation around Dezful changing?',
                ];
                const prompts = isFa ? samplesFa : samplesEn;
                return `
          <div class="panel-block ai-panel">
            <h4>${t.cards.aiTitle}</h4>
            <div class="ai-chips">
              ${prompts
                    .map((p) => `<button class="astra-btn-sm" data-ai-preset="${escapeHtml(p)}">${escapeHtml(p)}</button>`)
                    .join('')}
            </div>
            <div class="ai-chat-log" data-ai-log>
              ${this.aiMessages
                    .map((m) => `
                <div class="ai-msg ${m.role}">
                  <div class="ai-msg-role">${m.role === 'user' ? (isFa ? 'شما' : 'You') : 'ASTRA INTELLIGENCE'}${m.engineMode ? ` <span class="meta-pill">${escapeHtml(m.engineMode)}</span>` : ''}</div>
                  <div class="ai-msg-body">${escapeHtml(m.text).replace(/\n/g, '<br/>')}</div>
                  ${m.recommendedModule ? `<button class="astra-btn-sm" data-jump-module="${m.recommendedModule}">${isFa ? 'نمایش نمودار و ماژول مرتبط' : 'Open Related Chart & Module'}</button>` : ''}
                </div>`)
                    .join('')}
              ${this.aiLoading ? `<div class="ai-msg assistant">${isFa ? 'در حال تحلیل داده‌های علمی...' : 'Analyzing telemetry & scientific indices...'}</div>` : ''}
            </div>
            <form class="ai-input-row" data-ai-form>
              <input type="text" class="astra-input" data-ai-input placeholder="${escapeHtml(t.cards.aiPlaceholder)}" />
              <button type="submit" class="astra-btn-primary">${t.cards.aiSend}</button>
            </form>
          </div>
        `;
            }
            case 'reports':
                return `
          <div class="panel-block">
            <h4>${t.cards.reportsTitle}</h4>
            <div class="overview-actions">
              <button class="astra-btn-primary" data-export-json>${t.cards.exportJson}</button>
              <button class="astra-btn-primary" data-export-csv>${t.cards.exportCsv}</button>
              <button class="astra-btn-primary" data-print-pdf>${t.cards.printReport}</button>
            </div>
            <div class="printable-preview">
              ${buildPrintableHtmlReport(this.state, this.language)}
            </div>
          </div>
        `;
            case 'settings':
                return `
          <div class="panel-block">
            <h4>${t.cards.settingsTitle}</h4>
            <div class="overview-actions">
              <button class="astra-btn-sm" data-toggle-lang>${isFa ? 'تغییر زبان به English (LTR)' : 'Switch to فارسی (RTL)'}</button>
              <button class="astra-btn-sm" data-clear-cache>${isFa ? 'پاک‌سازی کش محلی' : 'Clear Client Cache'}</button>
              <button class="astra-btn-sm" data-refresh-now>${isFa ? 'دریافت مجدد داده زنده' : 'Force Refresh Live APIs'}</button>
              <button class="astra-btn-primary" data-run-tests>${t.cards.runTests}</button>
            </div>
            <div class="metrics-grid-cards compact" style="margin-top:10px">
              <div class="metric-card"><div class="metric-label">Server Health</div><div class="metric-value">${this.apiHealthInfo?.status ?? 'Checking...'}</div><div class="metric-meta">Gemini Key: ${this.apiHealthInfo?.geminiConfigured ? 'Configured' : 'Rule-Engine Fallback Active'}</div></div>
              <div class="metric-card"><div class="metric-label">Weather Metadata</div><div class="metric-value" style="font-size:13px">${escapeHtml(weather?.metadata.provider ?? '--')}</div><div class="metric-meta">${escapeHtml(weather?.metadata.quality_flag ?? '--')} | ${escapeHtml(weather?.metadata.retrieval_time ?? '--')}</div></div>
              <div class="metric-card"><div class="metric-label">NASA POWER</div><div class="metric-value" style="font-size:13px">${escapeHtml(this.state.nasaPower?.metadata.quality_flag ?? '--')}</div><div class="metric-meta">${escapeHtml(this.state.nasaPower?.metadata.retrieval_time ?? '--')}</div></div>
            </div>
            ${this.testResults.length > 0
                    ? `<div class="tests-output">
                    <h5>${isFa ? 'نتایج اجرای واقعی آزمون‌ها' : 'Live Verification Suite Results'} (${this.testResults.filter((r) => r.passed).length}/${this.testResults.length} PASSED)</h5>
                    ${this.testResults
                        .map((r) => `<div class="test-row ${r.passed ? 'pass' : 'fail'}">
                          <strong>[${r.category.toUpperCase()}] ${escapeHtml(r.name)}</strong>
                          <span>${r.passed ? 'PASS' : 'FAIL'} (${r.durationMs} ms) — ${escapeHtml(r.detail)}</span>
                        </div>`)
                        .join('')}
                  </div>`
                    : ''}
            ${renderScientificSourcesPanel(isFa)}
          </div>
        `;
        }
    }
    async handleAskAi(question) {
        if (!question.trim() || this.aiLoading)
            return;
        this.aiMessages.push({ role: 'user', text: question });
        this.aiLoading = true;
        this.render();
        const s = this.state;
        const warmest = (s.weather?.daily16d ?? []).reduce((best, cur) => (cur.correctedMaxC ?? cur.tempMaxC ?? -99) >
            (best?.correctedMaxC ?? best?.tempMaxC ?? -99)
            ? cur
            : best, s.weather?.daily16d[0]);
        const context = {
            regionName: this.language === 'fa' ? s.region.nameFa : s.region.nameEn,
            lat: s.region.lat,
            lon: s.region.lon,
            retrievalTime: s.lastUpdated,
            current: {
                temperatureC: s.weather?.current.temperatureC,
                humidityPct: s.weather?.current.humidityPct,
                windKmh: s.weather?.current.windSpeedKmh,
            },
            forecastSummary: {
                next48hMaxRainProb: Math.max(0, ...(s.weather?.hourly48h.map((h) => h.precipitationProbPct ?? 0) ?? [0])),
                next24hPrecipMm: Number((s.weather?.hourly48h
                    .slice(0, 24)
                    .reduce((a, h) => a + (h.precipitationMm ?? 0), 0) ?? 0).toFixed(1)),
                warmestDayLabel: warmest?.date ?? 'N/A',
                warmestDayMaxC: warmest?.correctedMaxC ?? warmest?.tempMaxC ?? 'N/A',
                modelMaeC: s.verification?.modelMaeC,
            },
            drought: {
                spi3: s.drought?.spi3,
                classification: this.language === 'fa'
                    ? s.drought?.classificationFa
                    : s.drought?.classificationEn,
                precipAnomalyPct: s.drought?.precipAnomalyPct,
            },
            heat: {
                daysAbove40C: s.heat?.daysAbove40C,
                maxStreakDays: s.heat?.maxHeatwaveStreakDays,
            },
            dust: {
                dustUgM3: s.dust?.currentDustUgM3,
                pm10: s.dust?.currentPm10,
            },
            vegetation: {
                ndviProxy: s.vegetation?.ndviProxy,
                precipCorrelation: s.vegetation?.precipVegCorrelation,
            },
        };
        try {
            const resp = await apiFetch('/api/astra/ask', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    question,
                    language: this.language,
                    context,
                }),
            });
            const json = (await resp.json());
            this.aiMessages.push({
                role: 'assistant',
                text: json.answer ?? json.error ?? 'No response returned.',
                engineMode: json.engineMode,
                recommendedModule: json.recommendedModule,
            });
        }
        catch (err) {
            this.aiMessages.push({
                role: 'assistant',
                text: this.language === 'fa'
                    ? `خطا در ارتباط با دستیار: ${err instanceof Error ? err.message : String(err)}`
                    : `Assistant request error: ${err instanceof Error ? err.message : String(err)}`,
            });
        }
        finally {
            this.aiLoading = false;
            this.render();
        }
    }
    async handleAskAgriAi(question) {
        if (!question.trim() || this.agriLoading)
            return;
        this.agriMessages.push({ role: 'user', text: question });
        this.agriLoading = true;
        this.render();
        const resp = routeAndAnswerAgriQuestion({
            question,
            language: this.language,
            state: this.state,
            activeFarm: this.getActiveFarm(),
            conversationContext: this.agriContext,
        });
        this.agriContext = resp.updatedContext ?? this.agriContext;
        if (resp.cropId)
            this.selectedCropId = resp.cropId;
        this.agriMessages.push({
            role: 'assistant',
            text: resp.answer,
            followUps: resp.followUps,
            toolTrace: resp.toolTrace,
            confidence: resp.confidence,
            source: resp.source,
            dataTimestamp: resp.dataTimestamp,
            engineMode: resp.engineMode,
            recommendedModule: resp.recommendedModule,
        });
        this.agriLoading = false;
        this.render();
    }
    async handleFetchSoilGrids() {
        const farm = this.getActiveFarm();
        const lat = farm?.lat ?? this.state.region.lat;
        const lon = farm?.lon ?? this.state.region.lon;
        this.soilGridsLoading = true;
        this.render();
        this.soilGridsResult = await fetchSoilGridsAdapter(lat, lon);
        this.soilGridsLoading = false;
        this.render();
    }
    async refreshApiHealth() {
        try {
            const res = await apiFetch('/api/health');
            if (res.ok) {
                this.apiHealthInfo = await res.json();
                if (this.activeModule === 'settings')
                    this.render();
            }
        }
        catch {
            // Ignore health probe error
        }
    }
    render() {
        const t = TRANSLATIONS[this.language];
        const isFa = this.language === 'fa';
        const dir = isFa ? 'rtl' : 'ltr';
        const regionLabel = isFa ? this.state.region.nameFa : this.state.region.nameEn;
        const statusBadgeClass = this.state.weather?.apiStatus === 'LIVE'
            ? 'status-live'
            : this.state.weather?.apiStatus === 'CACHED'
                ? 'status-cached'
                : 'status-error';
        const statusText = this.state.weather?.apiStatus === 'LIVE'
            ? t.liveBadge
            : this.state.weather?.apiStatus === 'CACHED'
                ? t.cachedBadge
                : t.errorBadge;
        const expandedClass = this.activeModule === 'overview' && !this.showOverviewMap
            ? 'compact-dock'
            : 'expanded-dock';
        const isAgriMode = this.workspaceMode === 'agri';
        const navOrder = isAgriMode ? AGRI_MODULE_ORDER : MODULE_ORDER;
        const getNavLabel = (id) => isAgriMode ? AGRI_MODULE_LABELS[this.language][id] : t.modules[id];
        this.root.innerHTML = `
      <div class="astra-hud" dir="${dir}">
        <header class="astra-topbar">
          <div class="brand-cluster">
            <div class="brand-mark">AX</div>
            <div>
              <div class="brand-title">${t.appName} <span class="brand-sub">${isAgriMode ? (isFa ? 'هوش کشاورزی شمال خوزستان' : 'Northern Khuzestan Agriculture Intelligence') : t.appSubtitle}</span></div>
              <div class="brand-founder">${t.founderLine}</div>
            </div>
          </div>

          <div class="topbar-controls">
            <div class="mode-switcher" role="group" aria-label="ASTRA-X Workspace Mode">
              <button class="mode-btn ${isAgriMode ? 'active' : ''}" data-set-mode="agri">${isFa ? 'هوش کشاورزی' : 'Agriculture'}</button>
              <button class="mode-btn ${!isAgriMode ? 'active' : ''}" data-set-mode="earth">${isFa ? 'رصدخانه زمین' : 'Earth Monitor'}</button>
            </div>

            <select class="astra-select" data-region-select aria-label="${t.selectRegionPrompt}">
              ${KHUZESTAN_REGIONS.map((r) => `<option value="${r.id}" ${r.id === this.state.region.id ? 'selected' : ''}>${isFa ? r.nameFa : r.nameEn} (${r.lat.toFixed(2)}°N)</option>`).join('')}
              ${this.state.region.type === 'custom' ? `<option value="custom" selected>${t.customPointLabel}: ${this.state.region.lat.toFixed(2)}, ${this.state.region.lon.toFixed(2)}</option>` : ''}
            </select>

            <form class="search-form" data-search-form>
              <input type="text" class="astra-input-sm" data-search-input placeholder="${escapeHtml(t.searchPlaceholder)}" />
            </form>

            <span class="freshness-pill ${statusBadgeClass}">
              ${statusText} • ${this.state.lastUpdated ? this.state.lastUpdated.slice(11, 19) + 'Z' : '--'}
            </span>

            <button class="astra-btn-sm" data-toggle-spatial-cards>
              ${this.spatialCardsVisible ? (isFa ? 'مخفی‌سازی کارت XR' : 'Hide 3D Cards') : (isFa ? 'کارت‌های ۳بعدی XR' : '3D XR Cards')}
            </button>

            <button class="astra-btn-sm" data-toggle-lang>
              ${isFa ? 'EN' : 'فارسی'}
            </button>

            <button class="astra-btn-sm" data-toggle-collapse>
              ${this.hudCollapsed ? t.expandHud : t.collapseHud}
            </button>
          </div>
        </header>

        <div class="globe-hud-label">
          <strong>${escapeHtml(regionLabel)}</strong>
          <span>${this.state.region.lat.toFixed(4)}°N, ${this.state.region.lon.toFixed(4)}°E</span>
        </div>

        ${this.hudCollapsed
            ? ''
            : `<section class="astra-dock ${expandedClass}">
                <nav class="module-tabs" aria-label="ASTRA-X Modules">
                  ${navOrder.map((id) => `<button class="mod-tab ${this.activeModule === id ? 'active' : ''}" data-module="${id}">${getNavLabel(id)}</button>`).join('')}
                  ${isAgriMode ? `<button class="mod-tab ${this.activeModule === 'settings' ? 'active' : ''}" data-module="settings">${isFa ? 'منابع علمی و آزمون‌ها' : 'Sources & Tests'}</button>` : ''}
                </nav>
                <div class="dock-body">
                  ${this.renderModuleContent()}
                </div>
              </section>`}
      </div>
    `;
        this.bindEvents();
    }
    bindEvents() {
        this.root
            .querySelector('[data-region-select]')
            ?.addEventListener('change', (e) => {
            const id = e.target.value;
            const found = KHUZESTAN_REGIONS.find((r) => r.id === id);
            if (found)
                this.callbacks.onSelectRegion(found);
        });
        this.root
            .querySelector('[data-search-form]')
            ?.addEventListener('submit', (e) => {
            e.preventDefault();
            const input = this.root.querySelector('[data-search-input]');
            const val = input?.value.trim() ?? '';
            if (!val)
                return;
            const coordMatch = val.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
            if (coordMatch) {
                const lat = Number(coordMatch[1]);
                const lon = Number(coordMatch[2]);
                if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
                    this.callbacks.onSelectCoordinates(lat, lon);
                    return;
                }
            }
            const q = val.toLowerCase();
            const match = KHUZESTAN_REGIONS.find((r) => r.nameEn.toLowerCase().includes(q) || r.nameFa.includes(val));
            if (match)
                this.callbacks.onSelectRegion(match);
        });
        this.root.querySelectorAll('[data-toggle-lang]').forEach((btn) => btn.addEventListener('click', () => {
            this.language = this.language === 'fa' ? 'en' : 'fa';
            this.callbacks.onLanguageChange(this.language);
            this.render();
        }));
        this.root
            .querySelector('[data-toggle-collapse]')
            ?.addEventListener('click', () => {
            this.hudCollapsed = !this.hudCollapsed;
            this.render();
        });
        this.root
            .querySelector('[data-toggle-spatial-cards]')
            ?.addEventListener('click', () => {
            this.spatialCardsVisible = !this.spatialCardsVisible;
            this.callbacks.onToggleSpatialCards(this.spatialCardsVisible);
            this.render();
        });
        this.root.querySelectorAll('[data-module]').forEach((btn) => btn.addEventListener('click', () => {
            const mod = btn.getAttribute('data-module');
            this.activeModule = mod;
            if (mod === 'settings' && !this.apiHealthInfo) {
                void this.refreshApiHealth();
            }
            this.render();
        }));
        this.root.querySelectorAll('[data-set-mode]').forEach((btn) => btn.addEventListener('click', () => {
            const mode = btn.getAttribute('data-set-mode');
            this.workspaceMode = mode;
            this.activeModule = mode === 'agri' ? 'agri_overview' : 'overview';
            this.render();
        }));
        this.root.querySelectorAll('[data-jump-module]').forEach((btn) => btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-jump-module');
            if (target.startsWith('agri_'))
                this.workspaceMode = 'agri';
            this.activeModule = target;
            this.render();
        }));
        this.root
            .querySelector('[data-focus-andimeshk]')
            ?.addEventListener('click', () => {
            this.callbacks.onSelectRegion(KHUZESTAN_REGIONS[0]);
        });
        this.root
            .querySelector('[data-toggle-overview-map]')
            ?.addEventListener('click', () => {
            this.showOverviewMap = !this.showOverviewMap;
            this.render();
        });
        this.root.querySelectorAll('[data-fcst-tab]').forEach((btn) => btn.addEventListener('click', () => {
            this.forecastSubTab = btn.getAttribute('data-fcst-tab');
            this.render();
        }));
        this.root.querySelectorAll('[data-ai-preset]').forEach((btn) => btn.addEventListener('click', () => {
            const q = btn.getAttribute('data-ai-preset') ?? '';
            void this.handleAskAi(q);
        }));
        this.root
            .querySelector('[data-ai-form]')
            ?.addEventListener('submit', (e) => {
            e.preventDefault();
            const input = this.root.querySelector('[data-ai-input]');
            const q = input?.value.trim() ?? '';
            if (q)
                void this.handleAskAi(q);
        });
        this.root
            .querySelector('[data-export-json]')
            ?.addEventListener('click', () => exportReportJson(this.state));
        this.root
            .querySelector('[data-export-csv]')
            ?.addEventListener('click', () => exportReportCsv(this.state));
        this.root
            .querySelector('[data-print-pdf]')
            ?.addEventListener('click', () => window.print());
        this.root
            .querySelector('[data-clear-cache]')
            ?.addEventListener('click', () => {
            clearAstraClientCache();
            this.callbacks.onRefreshData();
        });
        this.root
            .querySelector('[data-refresh-now]')
            ?.addEventListener('click', () => this.callbacks.onRefreshData());
        this.root
            .querySelector('[data-run-tests]')
            ?.addEventListener('click', () => {
            this.testResults = [
                ...runAllAstraVerificationTests(),
                ...runAllAgriValidationTests(),
            ];
            this.render();
        });
        // Agricultural Intelligence Event Bindings
        this.root.querySelector('[data-agri-farm-select]')?.addEventListener('change', (e) => {
            this.activeFarmId = e.target.value;
            const f = this.getActiveFarm();
            if (f?.currentCropId)
                this.selectedCropId = f.currentCropId;
            if (f && Number.isFinite(f.lat) && Number.isFinite(f.lon)) {
                this.callbacks.onSelectCoordinates(f.lat, f.lon);
            }
            this.render();
        });
        this.root.querySelectorAll('[data-agri-select-farm]').forEach((btn) => btn.addEventListener('click', () => {
            this.activeFarmId = btn.getAttribute('data-agri-select-farm');
            this.soilGridsResult = null;
            const f = this.getActiveFarm();
            if (f?.currentCropId)
                this.selectedCropId = f.currentCropId;
            this.render();
        }));
        this.root.querySelector('[data-agri-new-farm]')?.addEventListener('click', () => {
            const nf = createEmptyFarm(this.state.region.lat, this.state.region.lon, this.state.region.id);
            nf.name = this.language === 'fa' ? `مزرعه جدید ${this.farms.length + 1}` : `New Farm ${this.farms.length + 1}`;
            this.farms.push(nf);
            this.activeFarmId = nf.id;
            this.soilGridsResult = null;
            saveFarms(this.farms);
            this.render();
        });
        this.root.querySelector('[data-agri-delete-farm]')?.addEventListener('click', () => {
            if (this.farms.length <= 1)
                return;
            this.farms = this.farms.filter((f) => f.id !== this.activeFarmId);
            this.activeFarmId = this.farms[0]?.id ?? null;
            saveFarms(this.farms);
            this.render();
        });
        this.root.querySelector('[data-agri-fetch-soil]')?.addEventListener('click', () => {
            void this.handleFetchSoilGrids();
        });
        this.root.querySelector('[data-agri-apply-soil]')?.addEventListener('click', () => {
            const f = this.getActiveFarm();
            if (!f || !this.soilGridsResult?.available)
                return;
            if (this.soilGridsResult.inferredTexture)
                f.soilTexture = this.soilGridsResult.inferredTexture;
            if (this.soilGridsResult.ph !== null)
                f.soilPh = this.soilGridsResult.ph;
            if (this.soilGridsResult.organicMatterPct !== null)
                f.organicMatterPct = this.soilGridsResult.organicMatterPct;
            f.isExample = false;
            saveFarms(this.farms);
            this.render();
        });
        this.root.querySelector('[data-agri-farm-form]')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const f = this.getActiveFarm();
            if (!f)
                return;
            const fd = new FormData(e.target);
            const numOrNull = (k) => {
                const v = String(fd.get(k) ?? '').trim();
                if (!v)
                    return null;
                const n = Number(v);
                return Number.isFinite(n) ? n : null;
            };
            const strOrNull = (k) => {
                const v = String(fd.get(k) ?? '').trim();
                return v || null;
            };
            f.name = String(fd.get('name') ?? '').trim() || f.name;
            f.areaHa = numOrNull('areaHa');
            f.lat = numOrNull('lat') ?? f.lat;
            f.lon = numOrNull('lon') ?? f.lon;
            f.soilTexture = strOrNull('soilTexture');
            f.soilDepthCm = numOrNull('soilDepthCm');
            f.soilEcDsM = numOrNull('soilEcDsM');
            f.soilPh = numOrNull('soilPh');
            f.organicMatterPct = numOrNull('organicMatterPct');
            f.awcMmPerM = numOrNull('awcMmPerM');
            f.waterSource = strOrNull('waterSource');
            f.irrigationMethod = strOrNull('irrigationMethod');
            f.waterEcDsM = numOrNull('waterEcDsM');
            f.drainage = strOrNull('drainage');
            f.currentCropId = strOrNull('currentCropId');
            f.previousCropId = strOrNull('previousCropId');
            f.plantingDate = strOrNull('plantingDate');
            f.cultivar = String(fd.get('cultivar') ?? '').trim();
            f.isExample = false;
            if (f.currentCropId)
                this.selectedCropId = f.currentCropId;
            saveFarms(this.farms);
            this.callbacks.onSelectCoordinates(f.lat, f.lon);
            this.render();
        });
        this.root.querySelector('[data-agri-crop-select]')?.addEventListener('change', (e) => {
            this.selectedCropId = e.target.value;
            this.render();
        });
        this.root.querySelector('[data-agri-suit-month]')?.addEventListener('change', (e) => {
            this.suitMonth = e.target.value ? Number(e.target.value) : null;
            this.render();
        });
        this.root.querySelectorAll('[data-agri-inspect-crop]').forEach((btn) => btn.addEventListener('click', () => {
            this.selectedCropId = btn.getAttribute('data-agri-inspect-crop');
            this.activeModule = this.activeModule === 'agri_calendar' ? 'agri_calendar' : 'agri_irrigation';
            this.render();
        }));
        this.root.querySelector('[data-agri-kb-search]')?.addEventListener('input', (e) => {
            this.kbQuery = e.target.value;
            this.render();
            const inp = this.root.querySelector('[data-agri-kb-search]');
            if (inp) {
                inp.focus();
                inp.setSelectionRange(this.kbQuery.length, this.kbQuery.length);
            }
        });
        this.root.querySelector('[data-agri-kb-cat]')?.addEventListener('change', (e) => {
            this.kbCategory = e.target.value;
            this.render();
        });
        this.root.querySelectorAll('[data-agri-kb-open]').forEach((btn) => btn.addEventListener('click', () => {
            this.kbOpenCropId = btn.getAttribute('data-agri-kb-open');
            this.render();
        }));
        this.root.querySelectorAll('[data-agri-quick-ask]').forEach((btn) => btn.addEventListener('click', () => {
            const q = btn.getAttribute('data-agri-quick-ask') ?? '';
            this.activeModule = 'agri_assistant';
            void this.handleAskAgriAi(q);
        }));
        this.root.querySelectorAll('[data-agri-preset]').forEach((btn) => btn.addEventListener('click', () => {
            const q = btn.getAttribute('data-agri-preset') ?? '';
            void this.handleAskAgriAi(q);
        }));
        this.root.querySelector('[data-agri-ai-form]')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const inp = this.root.querySelector('[data-agri-ai-input]');
            const q = inp?.value.trim() ?? '';
            if (q)
                void this.handleAskAgriAi(q);
        });
        // Mount Map Engine wherever [data-map-host] is rendered
        const mapHost = this.root.querySelector('[data-map-host]');
        if (mapHost) {
            this.mapEngine = new KhuzestanMapEngine(mapHost, (region) => {
                if (this.activeModule === 'agri_farms') {
                    const f = this.getActiveFarm();
                    if (f) {
                        f.lat = region.lat;
                        f.lon = region.lon;
                        f.regionId = region.id;
                        saveFarms(this.farms);
                    }
                }
                this.callbacks.onSelectRegion(region);
            }, (lat, lon) => {
                if (this.activeModule === 'agri_farms') {
                    const f = this.getActiveFarm();
                    if (f) {
                        f.lat = lat;
                        f.lon = lon;
                        saveFarms(this.farms);
                    }
                }
                this.callbacks.onSelectCoordinates(lat, lon);
            });
            if (this.activeModule === 'vegetation' || this.activeModule === 'agri_vegetation')
                this.mapEngine.setLayer('ndvi');
            else if (this.activeModule === 'fire')
                this.mapEngine.setLayer('thermal_fires');
            else if (this.activeModule === 'dust')
                this.mapEngine.setLayer('aerosol');
            this.mapEngine.render(this.state.region, this.state.eonet?.events ?? [], this.language);
        }
    }
}
