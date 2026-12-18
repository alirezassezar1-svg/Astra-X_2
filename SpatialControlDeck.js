import * as THREE from 'three';
import * as xb from 'xrblocks';
import { KHUZESTAN_REGIONS } from './regions.js';
import { describeWeatherCode } from './translations.js';
export class SpatialControlDeck extends xb.Script {
    constructor(onSelectRegion) {
        super();
        this.cardsVisible = false;
        this.onSelectRegion = onSelectRegion;
        this.chartCanvas = document.createElement('canvas');
        this.chartCanvas.width = 720;
        this.chartCanvas.height = 380;
        this.chartCtx = this.chartCanvas.getContext('2d');
        this.chartTexture = new THREE.CanvasTexture(this.chartCanvas);
        this.chartTexture.colorSpace = THREE.SRGBColorSpace;
    }
    init() {
        this.titleText = new xb.UIText({
            text: 'ASTRA-X | Andimeshk',
            style: { fontSize: 28, fontWeight: 'bold', color: '#f8fafc' },
        });
        this.coordsText = new xb.UIText({
            text: '32.45°N, 48.35°E • Khuzestan',
            style: { fontSize: 16, color: '#38bdf8' },
        });
        this.tempText = new xb.UIText({
            text: '-- °C',
            style: { fontSize: 44, fontWeight: 'bold', color: '#ffffff' },
        });
        this.summaryText = new xb.UIText({
            text: 'Initializing telemetry...',
            style: { fontSize: 18, color: '#cbd5e1' },
        });
        this.metricsText = new xb.UIText({
            text: 'Rain Prob: --% | Wind: -- km/h | SPI-3: --',
            style: {
                fontSize: 16,
                lineHeight: 1.45,
                whiteSpace: 'pre-line',
                color: '#e2e8f0',
                padding: 12,
                backgroundColor: 'rgba(15, 23, 42, 0.72)',
                borderRadius: 12,
            },
        });
        this.statusText = new xb.UIText({
            text: 'Source: Open-Meteo & NASA POWER',
            style: { fontSize: 14, color: '#94a3b8' },
        });
        const quickButtons = KHUZESTAN_REGIONS.slice(0, 4).map((r) => new xb.UIButton({
            label: r.nameEn,
            style: { flexGrow: 1, fontSize: 14 },
            onClick: () => this.onSelectRegion(r),
        }));
        this.telemetryCard = new xb.UICard({
            size: { width: 0.68, height: 'auto' },
            manipulation: true,
            edge: true,
            style: {
                flexDirection: 'column',
                gap: 12,
                padding: 20,
                backgroundColor: 'rgba(10, 16, 30, 0.88)',
                borderRadius: 20,
            },
            children: [
                this.titleText,
                this.coordsText,
                this.tempText,
                this.summaryText,
                this.metricsText,
                new xb.UIPanel({
                    style: { width: '100%', flexDirection: 'row', gap: 8 },
                    children: quickButtons,
                }),
                this.statusText,
                new xb.UIExitButton(),
            ],
        });
        this.telemetryCard.position.set(-0.92, 1.38, -1.28);
        this.telemetryCard.rotation.y = 0.42;
        this.telemetryCard.name = 'ASTRA_Spatial_Telemetry_Card';
        this.chartImage = new xb.UIImage({
            src: this.chartTexture,
            ariaLabel: '48-hour forecast and error chart',
            pointerEvents: 'none',
            style: {
                width: '100%',
                height: 220,
                objectFit: 'contain',
                borderRadius: 12,
            },
        });
        this.chartCaption = new xb.UIText({
            text: '48h Temperature & Rain Probability + MAE Verification',
            style: { fontSize: 15, color: '#94a3b8', textAlign: 'center' },
        });
        this.chartCard = new xb.UICard({
            size: { width: 0.68, height: 'auto' },
            manipulation: true,
            edge: true,
            style: {
                flexDirection: 'column',
                gap: 12,
                padding: 20,
                backgroundColor: 'rgba(10, 16, 30, 0.88)',
                borderRadius: 20,
            },
            children: [
                new xb.UIText({
                    text: 'Forecast & Verification',
                    style: { fontSize: 24, fontWeight: 'bold', color: '#f8fafc' },
                }),
                this.chartImage,
                this.chartCaption,
            ],
        });
        this.chartCard.position.set(0.92, 1.38, -1.28);
        this.chartCard.rotation.y = -0.42;
        this.chartCard.name = 'ASTRA_Spatial_Chart_Card';
        // Hidden on desktop 2D HUD by default so central 3D Earth remains 100% clear;
        // Automatically shown on XR/Simulator start or via HUD toggle!
        this.setSpatialCardsVisible(false);
        this.add(this.telemetryCard, this.chartCard);
        this.drawEmptyChart();
    }
    onSimulatorStarted() {
        this.setSpatialCardsVisible(true);
    }
    onXRSessionStarted() {
        this.setSpatialCardsVisible(true);
    }
    setSpatialCardsVisible(visible) {
        this.cardsVisible = visible;
        if (this.telemetryCard)
            this.telemetryCard.visible = visible;
        if (this.chartCard)
            this.chartCard.visible = visible;
    }
    isSpatialCardsVisible() {
        return this.cardsVisible;
    }
    updateFromState(state, lang) {
        if (!this.titleText)
            return;
        const regionLabel = lang === 'fa' ? state.region.nameFa : state.region.nameEn;
        this.titleText.text = `ASTRA-X | ${regionLabel}`;
        this.coordsText.text = `${state.region.lat.toFixed(3)}°N, ${state.region.lon.toFixed(3)}°E • ${state.region.elevationM}m`;
        const cur = state.weather?.current;
        this.tempText.text =
            cur?.temperatureC !== null && cur?.temperatureC !== undefined
                ? `${cur.temperatureC.toFixed(1)} °C`
                : '-- °C';
        this.summaryText.text = cur
            ? `${describeWeatherCode(cur.weatherCode, lang)} • Feels ${cur.apparentTemperatureC ?? '--'}°C`
            : 'Awaiting weather telemetry...';
        const spi = state.drought?.spi3 ?? '--';
        const dust = state.dust?.currentDustUgM3 ?? '--';
        this.metricsText.text =
            `Rain Prob: ${cur?.todayRainProbPct ?? '--'}%   |   Humidity: ${cur?.humidityPct ?? '--'}%\n` +
                `Wind: ${cur?.windSpeedKmh ?? '--'} km/h   |   Dust: ${dust} µg/m³\n` +
                `SPI-3: ${spi}   |   Model MAE: ${state.verification?.modelMaeC ?? '--'}°C`;
        const statusFlag = state.weather?.apiStatus ?? 'LIVE';
        this.statusText.text = `${statusFlag} • ${state.weather?.metadata.provider ?? 'Open-Meteo'} • ${state.lastUpdated ? state.lastUpdated.slice(11, 19) + ' UTC' : ''}`;
        this.renderSpatialChart(state);
    }
    drawEmptyChart() {
        const ctx = this.chartCtx;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 720, 380);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '20px sans-serif';
        ctx.fillText('Loading 48h Forecast...', 240, 190);
        this.chartTexture.needsUpdate = true;
    }
    renderSpatialChart(state) {
        const hourly = state.weather?.hourly48h.slice(0, 24) ?? [];
        if (hourly.length === 0)
            return;
        const ctx = this.chartCtx;
        const w = 720;
        const h = 380;
        ctx.fillStyle = '#091020';
        ctx.fillRect(0, 0, w, h);
        const temps = hourly.map((p) => p.correctedTemperatureC ?? p.temperatureC ?? 20);
        const minT = Math.floor(Math.min(...temps) - 2);
        const maxT = Math.ceil(Math.max(...temps) + 2);
        const spanT = Math.max(4, maxT - minT);
        const padL = 54;
        const padR = 24;
        const padT = 32;
        const padB = 46;
        const plotW = w - padL - padR;
        const plotH = h - padT - padB;
        // Grid
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const y = padT + (plotH * i) / 4;
            ctx.beginPath();
            ctx.moveTo(padL, y);
            ctx.lineTo(w - padR, y);
            ctx.stroke();
            const val = (maxT - (spanT * i) / 4).toFixed(0);
            ctx.fillStyle = '#94a3b8';
            ctx.font = '14px monospace';
            ctx.fillText(`${val}°`, 12, y + 5);
        }
        // Rain probability bars
        hourly.forEach((pt, i) => {
            const prob = pt.precipitationProbPct ?? 0;
            if (prob <= 0)
                return;
            const x = padL + (i / (hourly.length - 1)) * plotW;
            const barH = (prob / 100) * plotH * 0.55;
            ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
            ctx.fillRect(x - 6, padT + plotH - barH, 12, barH);
        });
        // Uncertainty band
        ctx.beginPath();
        hourly.forEach((pt, i) => {
            const x = padL + (i / (hourly.length - 1)) * plotW;
            const hi = pt.uncertaintyHighC ?? (pt.temperatureC ?? 20) + 1.5;
            const y = padT + ((maxT - hi) / spanT) * plotH;
            if (i === 0)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        });
        for (let i = hourly.length - 1; i >= 0; i--) {
            const pt = hourly[i];
            const x = padL + (i / (hourly.length - 1)) * plotW;
            const lo = pt.uncertaintyLowC ?? (pt.temperatureC ?? 20) - 1.5;
            const y = padT + ((maxT - lo) / spanT) * plotH;
            ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
        ctx.fill();
        // Temperature line
        ctx.beginPath();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3.5;
        hourly.forEach((pt, i) => {
            const x = padL + (i / (hourly.length - 1)) * plotW;
            const t = pt.correctedTemperatureC ?? pt.temperatureC ?? 20;
            const y = padT + ((maxT - t) / spanT) * plotH;
            if (i === 0)
                ctx.moveTo(x, y);
            else
                ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '14px sans-serif';
        ctx.fillText('24h Corrected Temp (°C) + P10/P90 Band & Rain Prob (%)', padL, h - 14);
        this.chartTexture.needsUpdate = true;
        if (state.verification) {
            this.chartCaption.text = `Model MAE: ${state.verification.modelMaeC}°C vs Persistence ${state.verification.persistenceMaeC}°C (${state.verification.sampleSizeDays}d)`;
        }
    }
    dispose() {
        this.chartTexture.dispose();
    }
}
