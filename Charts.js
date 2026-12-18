function escapeHtml(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
export function renderHourlyTempRainChart(points, lang, limit = 24) {
    const slice = points.slice(0, limit);
    if (slice.length === 0) {
        return `<div class="chart-empty">${lang === 'fa' ? 'داده‌ای موجود نیست' : 'No hourly data available'}</div>`;
    }
    const w = 680;
    const h = 210;
    const padL = 44;
    const padR = 40;
    const padT = 18;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const temps = slice.map((p) => p.correctedTemperatureC ?? p.temperatureC ?? 20);
    const lows = slice.map((p) => p.uncertaintyLowC ?? (p.temperatureC ?? 20) - 1.5);
    const highs = slice.map((p) => p.uncertaintyHighC ?? (p.temperatureC ?? 20) + 1.5);
    const minT = Math.floor(Math.min(...lows) - 1);
    const maxT = Math.ceil(Math.max(...highs) + 1);
    const spanT = Math.max(4, maxT - minT);
    const xAt = (i) => padL + (i / Math.max(1, slice.length - 1)) * plotW;
    const yTemp = (t) => padT + ((maxT - t) / spanT) * plotH;
    // Uncertainty polygon
    const upperPts = slice.map((p, i) => `${xAt(i).toFixed(1)},${yTemp(highs[i]).toFixed(1)}`);
    const lowerPts = [...slice]
        .reverse()
        .map((p, idx) => {
        const i = slice.length - 1 - idx;
        return `${xAt(i).toFixed(1)},${yTemp(lows[i]).toFixed(1)}`;
    });
    // Raw NWP dashed line + Corrected solid line
    const rawPath = slice
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yTemp(p.temperatureC ?? temps[i]).toFixed(1)}`)
        .join(' ');
    const corrPath = slice
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yTemp(temps[i]).toFixed(1)}`)
        .join(' ');
    // Rain probability bars
    const barW = Math.max(4, Math.min(14, plotW / slice.length - 2));
    const rainBars = slice
        .map((p, i) => {
        const prob = p.precipitationProbPct ?? 0;
        if (prob <= 0)
            return '';
        const bh = (prob / 100) * plotH * 0.6;
        const x = xAt(i) - barW / 2;
        const y = padT + plotH - bh;
        return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="rgba(56, 189, 248, 0.32)" />`;
    })
        .join('');
    // Grid & axis labels
    const gridLines = [];
    for (let i = 0; i <= 4; i++) {
        const y = padT + (plotH * i) / 4;
        const tVal = (maxT - (spanT * i) / 4).toFixed(0);
        gridLines.push(`<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="3,3" />`, `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#94a3b8" font-size="11">${tVal}°</text>`);
    }
    const timeTicks = [];
    const step = Math.max(1, Math.floor(slice.length / 6));
    for (let i = 0; i < slice.length; i += step) {
        const label = slice[i].time.slice(11, 16);
        timeTicks.push(`<text x="${xAt(i).toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#94a3b8" font-size="10">${escapeHtml(label)}</text>`);
    }
    return `
    <svg viewBox="0 0 ${w} ${h}" class="astra-svg-chart" role="img" aria-label="Hourly Temperature & Rain Probability Chart">
      ${gridLines.join('')}
      ${rainBars}
      <polygon points="${[...upperPts, ...lowerPts].join(' ')}" fill="rgba(251, 191, 36, 0.16)" />
      <path d="${rawPath}" fill="none" stroke="rgba(248, 250, 252, 0.45)" stroke-width="1.5" stroke-dasharray="4,3" />
      <path d="${corrPath}" fill="none" stroke="#fbbf24" stroke-width="2.6" stroke-linecap="round" />
      ${timeTicks.join('')}
      <text x="${w - padR + 6}" y="${padT + 10}" fill="#38bdf8" font-size="10">100%</text>
      <text x="${w - padR + 6}" y="${padT + plotH}" fill="#38bdf8" font-size="10">0%</text>
    </svg>
    <div class="chart-legend">
      <span><i style="background:#fbbf24"></i>${lang === 'fa' ? 'دمای اصلاح‌شده (°C)' : 'Bias-Corrected Temp (°C)'}</span>
      <span><i style="background:rgba(248,250,252,0.5)"></i>${lang === 'fa' ? 'مدل خام NWP' : 'Raw NWP'}</span>
      <span><i style="background:rgba(251,191,36,0.35)"></i>${lang === 'fa' ? 'بازه عدم‌قطعیت P10–P90' : 'P10–P90 Uncertainty'}</span>
      <span><i style="background:rgba(56,189,248,0.55)"></i>${lang === 'fa' ? 'احتمال بارش (%)' : 'Rain Prob (%)'}</span>
    </div>
  `;
}
export function renderDaily16dChart(days, lang) {
    if (days.length === 0)
        return '';
    const w = 680;
    const h = 200;
    const padL = 44;
    const padR = 24;
    const padT = 18;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxs = days.map((d) => d.correctedMaxC ?? d.tempMaxC ?? 25);
    const mins = days.map((d) => d.correctedMinC ?? d.tempMinC ?? 15);
    const minT = Math.floor(Math.min(...mins) - 2);
    const maxT = Math.ceil(Math.max(...maxs) + 2);
    const spanT = Math.max(5, maxT - minT);
    const xAt = (i) => padL + (i / Math.max(1, days.length - 1)) * plotW;
    const yAt = (t) => padT + ((maxT - t) / spanT) * plotH;
    const maxPath = days
        .map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(maxs[i]).toFixed(1)}`)
        .join(' ');
    const minPath = days
        .map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(mins[i]).toFixed(1)}`)
        .join(' ');
    const precipBars = days
        .map((d, i) => {
        const mm = d.precipitationSumMm ?? 0;
        if (mm <= 0.1)
            return '';
        const bh = Math.min(plotH * 0.45, (mm / 25) * plotH * 0.45);
        return `<rect x="${(xAt(i) - 6).toFixed(1)}" y="${(padT + plotH - bh).toFixed(1)}" width="12" height="${bh.toFixed(1)}" rx="2" fill="rgba(56,189,248,0.45)" />`;
    })
        .join('');
    const gridLines = [];
    for (let i = 0; i <= 4; i++) {
        const y = padT + (plotH * i) / 4;
        const val = (maxT - (spanT * i) / 4).toFixed(0);
        gridLines.push(`<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="3,3" />`, `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#94a3b8" font-size="11">${val}°</text>`);
    }
    const ticks = days
        .map((d, i) => i % 2 === 0
        ? `<text x="${xAt(i).toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#94a3b8" font-size="10">${d.date.slice(5)}</text>`
        : '')
        .join('');
    return `
    <svg viewBox="0 0 ${w} ${h}" class="astra-svg-chart">
      ${gridLines.join('')}
      ${precipBars}
      <path d="${maxPath}" fill="none" stroke="#f97316" stroke-width="2.5" />
      <path d="${minPath}" fill="none" stroke="#38bdf8" stroke-width="2.2" />
      ${ticks}
    </svg>
    <div class="chart-legend">
      <span><i style="background:#f97316"></i>${lang === 'fa' ? 'بیشینه روزانه (°C)' : 'Daily Max (°C)'}</span>
      <span><i style="background:#38bdf8"></i>${lang === 'fa' ? 'کمینه روزانه (°C)' : 'Daily Min (°C)'}</span>
      <span><i style="background:rgba(56,189,248,0.55)"></i>${lang === 'fa' ? 'بارش روزانه (mm)' : 'Daily Rain (mm)'}</span>
    </div>
  `;
}
export function renderSeasonalVegetationChart(veg, lang) {
    const pts = veg.seasonalProfile;
    if (pts.length === 0)
        return '';
    const w = 680;
    const h = 190;
    const padL = 44;
    const padR = 40;
    const padT = 18;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const xAt = (i) => padL + (i / Math.max(1, pts.length - 1)) * plotW;
    const yNdvi = (v) => padT + ((0.8 - Math.min(0.8, Math.max(0, v))) / 0.8) * plotH;
    const ndviPath = pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yNdvi(p.ndviProxy).toFixed(1)}`)
        .join(' ');
    const maxP = Math.max(40, ...pts.map((p) => p.precipMm));
    const bars = pts
        .map((p, i) => {
        const bh = (p.precipMm / maxP) * plotH * 0.7;
        return `<rect x="${(xAt(i) - 7).toFixed(1)}" y="${(padT + plotH - bh).toFixed(1)}" width="14" height="${bh.toFixed(1)}" rx="2" fill="rgba(56,189,248,0.3)" />`;
    })
        .join('');
    const ticks = pts
        .map((p, i) => i % 2 === 0
        ? `<text x="${xAt(i).toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#94a3b8" font-size="10">${p.month.slice(2)}</text>`
        : '')
        .join('');
    return `
    <svg viewBox="0 0 ${w} ${h}" class="astra-svg-chart">
      <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="rgba(148,163,184,0.16)" />
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${w - padR}" y2="${padT + plotH / 2}" stroke="rgba(148,163,184,0.16)" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.22)" />
      ${bars}
      <path d="${ndviPath}" fill="none" stroke="#34d399" stroke-width="2.6" />
      ${ticks}
      <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" fill="#34d399" font-size="10">0.8</text>
      <text x="${padL - 8}" y="${padT + plotH}" text-anchor="end" fill="#34d399" font-size="10">0.0</text>
    </svg>
    <div class="chart-legend">
      <span><i style="background:#34d399"></i>${lang === 'fa' ? 'شاخص تقریب NDVI' : 'NDVI Proxy'}</span>
      <span><i style="background:rgba(56,189,248,0.45)"></i>${lang === 'fa' ? 'بارش ماهانه (mm)' : 'Monthly Precip (mm)'}</span>
    </div>
  `;
}
export function renderDustForecastChart(dustHourly, lang, dustSummary) {
    const slice = dustHourly.slice(0, 48);
    if (slice.length === 0)
        return '';
    const w = 680;
    const h = 180;
    const padL = 48;
    const padR = 24;
    const padT = 18;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const vals = slice.map((s) => s.dust ?? 0);
    const maxD = Math.max(80, Math.ceil(Math.max(...vals) * 1.15));
    const xAt = (i) => padL + (i / Math.max(1, slice.length - 1)) * plotW;
    const yAt = (v) => padT + ((maxD - v) / maxD) * plotH;
    const path = slice
        .map((s, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(s.dust ?? 0).toFixed(1)}`)
        .join(' ');
    return `
    <svg viewBox="0 0 ${w} ${h}" class="astra-svg-chart">
      <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="rgba(148,163,184,0.16)" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.25)" />
      <path d="${path}" fill="none" stroke="#f59e0b" stroke-width="2.5" />
      <text x="${padL - 6}" y="${padT + 8}" text-anchor="end" fill="#94a3b8" font-size="10">${maxD}</text>
      <text x="${padL - 6}" y="${padT + plotH}" text-anchor="end" fill="#94a3b8" font-size="10">0</text>
      <text x="${padL}" y="${h - 8}" fill="#94a3b8" font-size="10">${lang === 'fa' ? `اوج ۴۸ ساعت: ${dustSummary?.peak48hDustUgM3 ?? '--'} µg/m³` : `48h Peak Dust: ${dustSummary?.peak48hDustUgM3 ?? '--'} µg/m³`}</text>
    </svg>
  `;
}
