function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function exportReportJson(state) {
    const payload = {
        platform: 'ASTRA-X Khuzestan Earth & Weather Intelligence',
        founder: 'Alireza Yazdi',
        generatedAt: new Date().toISOString(),
        region: state.region,
        metadata: {
            weather: state.weather?.metadata ?? null,
            airQuality: state.airQuality?.metadata ?? null,
            history: state.history?.metadata ?? null,
            nasaPower: state.nasaPower?.metadata ?? null,
            eonet: state.eonet?.metadata ?? null,
        },
        currentWeather: state.weather?.current ?? null,
        verificationMetrics: state.verification ?? null,
        scientificResults: [
            state.extended?.scientificResult,
            state.heat?.scientificResult,
            state.drought?.scientificResult,
            state.vegetation?.scientificResult,
            state.dust?.scientificResult,
            state.fire?.scientificResult,
            state.water?.scientificResult,
        ].filter(Boolean),
        daily16dForecast: state.weather?.daily16d ?? [],
    };
    triggerDownload(`astra-x-${state.region.id}-report.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
}
export function exportReportCsv(state) {
    const daily = state.weather?.daily16d ?? [];
    const header = [
        'region_id',
        'latitude',
        'longitude',
        'date',
        'temp_max_c',
        'corrected_max_c',
        'temp_min_c',
        'uncertainty_band_c',
        'precip_sum_mm',
        'precip_prob_max_pct',
        'wind_max_kmh',
        'et0_mm',
        'provider',
        'retrieval_time',
    ].join(',');
    const rows = daily.map((d) => [
        state.region.id,
        state.region.lat,
        state.region.lon,
        d.date,
        d.tempMaxC ?? '',
        d.correctedMaxC ?? '',
        d.tempMinC ?? '',
        d.uncertaintyMaxBandC,
        d.precipitationSumMm ?? '',
        d.precipitationProbMaxPct ?? '',
        d.windSpeedMaxKmh ?? '',
        d.et0Mm ?? '',
        `"${state.weather?.metadata.provider ?? 'Open-Meteo'}"`,
        `"${state.weather?.metadata.retrieval_time ?? ''}"`,
    ].join(','));
    triggerDownload(`astra-x-${state.region.id}-forecast.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
}
export function buildPrintableHtmlReport(state, lang) {
    const isFa = lang === 'fa';
    const regionName = isFa ? state.region.nameFa : state.region.nameEn;
    const results = [
        state.extended?.scientificResult,
        state.heat?.scientificResult,
        state.drought?.scientificResult,
        state.vegetation?.scientificResult,
        state.dust?.scientificResult,
        state.fire?.scientificResult,
        state.water?.scientificResult,
    ].filter((x) => Boolean(x));
    const sections = results
        .map((r) => `
      <div style="border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin-bottom:12px;page-break-inside:avoid;">
        <h3 style="margin:0 0 6px;color:#0f172a;">${isFa ? r.researchQuestionFa : r.researchQuestionEn}</h3>
        <p style="margin:4px 0;"><strong>${isFa ? 'داده ورودی:' : 'Input Data:'}</strong> ${r.inputData}</p>
        <p style="margin:4px 0;"><strong>${isFa ? 'روش‌شناسی:' : 'Methodology:'}</strong> ${isFa ? r.methodologyFa : r.methodologyEn}</p>
        <p style="margin:4px 0;"><strong>${isFa ? 'نتیجه:' : 'Result:'}</strong> ${isFa ? r.resultSummaryFa : r.resultSummaryEn}</p>
        <p style="margin:4px 0;"><strong>${isFa ? 'سطح اطمینان:' : 'Confidence:'}</strong> ${isFa ? r.confidenceFa : r.confidenceEn}</p>
        <p style="margin:4px 0;"><strong>${isFa ? 'محدودیت:' : 'Limitations:'}</strong> ${isFa ? r.limitationsFa : r.limitationsEn}</p>
        <p style="margin:4px 0;font-size:12px;color:#475569;"><strong>${isFa ? 'منبع و پارامترها:' : 'Source & Reproducibility:'}</strong> ${r.source} | ${JSON.stringify(r.reproducibleParams)}</p>
      </div>`)
        .join('');
    return `
    <div dir="${isFa ? 'rtl' : 'ltr'}" style="font-family:Vazirmatn,Inter,sans-serif;color:#0f172a;padding:24px;max-width:900px;margin:0 auto;">
      <h1 style="margin:0 0 4px;">${isFa ? `گزارش علمی جامع ASTRA-X — ${regionName}` : `ASTRA-X Reproducible Scientific Report — ${regionName}`}</h1>
      <p style="color:#475569;margin:0 0 16px;">
        ${isFa ? 'بنیان‌گذار: علیرضا یزدی | زمان تولید:' : 'Founder: Alireza Yazdi | Generated:'} ${new Date().toISOString()} |
        Lat: ${state.region.lat}, Lon: ${state.region.lon}
      </p>
      <h2>1. ${isFa ? 'وضعیت فعلی و بازبینی مدل پیش‌بینی' : 'Current State & Forecast Verification'}</h2>
      <p>
        ${isFa ? 'دمای فعلی:' : 'Current Temp:'} ${state.weather?.current.temperatureC ?? 'N/A'}°C |
        ${isFa ? 'رطوبت:' : 'Humidity:'} ${state.weather?.current.humidityPct ?? 'N/A'}% |
        MAE: ${state.verification?.modelMaeC ?? 'N/A'}°C |
        RMSE: ${state.verification?.modelRmseC ?? 'N/A'}°C |
        Persistence MAE: ${state.verification?.persistenceMaeC ?? 'N/A'}°C
      </p>
      <h2>2. ${isFa ? 'نتایج موتور تحلیل علمی (قابل بازتولید)' : 'Scientific Analysis Engine Results'}</h2>
      ${sections}
      <h2>3. ${isFa ? 'منابع داده و زمان بازیابی' : 'Data Provenance & Retrieval Timestamps'}</h2>
      <ul>
        <li>Open-Meteo Forecast: ${state.weather?.metadata.retrieval_time ?? 'N/A'} (${state.weather?.metadata.quality_flag ?? 'N/A'})</li>
        <li>Open-Meteo CAMS Air Quality: ${state.airQuality?.metadata.retrieval_time ?? 'N/A'}</li>
        <li>Copernicus ERA5 Archive: ${state.history?.metadata.retrieval_time ?? 'N/A'}</li>
        <li>NASA POWER: ${state.nasaPower?.metadata.retrieval_time ?? 'N/A'}</li>
        <li>NASA EONET v3: ${state.eonet?.metadata.retrieval_time ?? 'N/A'}</li>
      </ul>
    </div>
  `;
}
