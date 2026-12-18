import { KHUZESTAN_BOUNDS, KHUZESTAN_REGIONS, KHUZESTAN_RIVERS, SATELLITE_LAYERS, } from './regions.js';
import { buildGibsTileUrl } from './dataEngine.js';
function lonToTileX(lon, zoom) {
    return Math.floor(((lon + 180) / 360) * Math.pow(2, zoom));
}
function latToTileY(lat, zoom) {
    const rad = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
        Math.pow(2, zoom));
}
export class KhuzestanMapEngine {
    constructor(container, onPickRegion, onPickCoordinate) {
        this.selectedLayerId = 'true_color';
        this.showGibsLayer = true;
        this.container = container;
        this.onPickRegion = onPickRegion;
        this.onPickCoordinate = onPickCoordinate;
        // Default to 2 days ago for guaranteed GIBS MODIS availability
        this.satelliteDate = new Date(Date.now() - 2 * 86400_000)
            .toISOString()
            .slice(0, 10);
    }
    setLayer(layerId) {
        this.selectedLayerId = layerId;
    }
    render(activeRegion, eonetEvents, lang) {
        const isFa = lang === 'fa';
        const layer = SATELLITE_LAYERS.find((l) => l.id === this.selectedLayerId) ??
            SATELLITE_LAYERS[0];
        const w = 640;
        const h = 420;
        const { minLat, maxLat, minLon, maxLon } = KHUZESTAN_BOUNDS;
        const toX = (lon) => ((lon - minLon) / (maxLon - minLon)) * w;
        const toY = (lat) => ((maxLat - lat) / (maxLat - minLat)) * h;
        // Build NASA GIBS tile URL centered on Khuzestan (zoom level 7 covers Khuzestan cleanly)
        const zoom = 7;
        const tileX = lonToTileX(activeRegion.lon, zoom);
        const tileY = latToTileY(activeRegion.lat, zoom);
        const gibsSampleUrl = buildGibsTileUrl(layer.gibsLayer, this.satelliteDate, layer.format)
            .replace('{z}', String(zoom))
            .replace('{y}', String(tileY))
            .replace('{x}', String(tileX));
        const riverPaths = KHUZESTAN_RIVERS.map((rv) => {
            const d = rv.coords
                .map(([lat, lon], idx) => `${idx === 0 ? 'M' : 'L'}${toX(lon).toFixed(1)},${toY(lat).toFixed(1)}`)
                .join(' ');
            return `<path d="${d}" fill="none" stroke="#38bdf8" stroke-width="2.4" stroke-opacity="0.72" />`;
        }).join('');
        const stationNodes = KHUZESTAN_REGIONS.map((r) => {
            const cx = toX(r.lon);
            const cy = toY(r.lat);
            const active = r.id === activeRegion.id;
            const fill = r.id === 'andimeshk'
                ? '#38bdf8'
                : r.type === 'wetland'
                    ? '#2dd4bf'
                    : '#fbbf24';
            return `
        <g class="map-station" data-region-id="${r.id}" style="cursor:pointer">
          ${active ? `<circle cx="${cx}" cy="${cy}" r="14" fill="none" stroke="${fill}" stroke-width="2" opacity="0.85" />` : ''}
          <circle cx="${cx}" cy="${cy}" r="${active ? 6.5 : 4.5}" fill="${fill}" stroke="#020617" stroke-width="1.5" />
          <text x="${cx + 9}" y="${cy + 4}" fill="#f8fafc" font-size="11" font-weight="${active ? '700' : '500'}">
            ${isFa ? r.nameFa : r.nameEn}
          </text>
        </g>
      `;
        }).join('');
        const customPin = activeRegion.type === 'custom'
            ? `<g>
            <circle cx="${toX(activeRegion.lon)}" cy="${toY(activeRegion.lat)}" r="7" fill="#f43f5e" stroke="#fff" stroke-width="1.5" />
            <text x="${toX(activeRegion.lon) + 9}" y="${toY(activeRegion.lat) + 4}" fill="#fda4af" font-size="11">${activeRegion.lat.toFixed(2)}, ${activeRegion.lon.toFixed(2)}</text>
          </g>`
            : '';
        const localEvents = eonetEvents
            .filter((ev) => ev.lat >= minLat - 1 &&
            ev.lat <= maxLat + 1 &&
            ev.lon >= minLon - 1 &&
            ev.lon <= maxLon + 1)
            .map((ev) => `<circle cx="${toX(ev.lon)}" cy="${toY(ev.lat)}" r="5" fill="#ef4444" stroke="#fff" stroke-width="1" opacity="0.85"><title>${ev.title}</title></circle>`)
            .join('');
        const legendSwatches = layer.legendColors
            .map((c) => `<span style="background:${c};flex:1;height:8px;display:inline-block"></span>`)
            .join('');
        this.container.innerHTML = `
      <div class="map-toolbar">
        <select class="astra-select" data-map-layer>
          ${SATELLITE_LAYERS.map((l) => `<option value="${l.id}" ${l.id === layer.id ? 'selected' : ''}>${isFa ? l.nameFa : l.nameEn}</option>`).join('')}
        </select>
        <input type="date" class="astra-input-date" data-map-date value="${this.satelliteDate}" max="${new Date().toISOString().slice(0, 10)}" />
        <label class="map-toggle-label">
          <input type="checkbox" data-map-gibs ${this.showGibsLayer ? 'checked' : ''} />
          <span>${isFa ? 'کاشی ماهواره‌ای GIBS' : 'NASA GIBS Tile'}</span>
        </label>
      </div>
      <div class="map-viewport-wrap">
        <svg viewBox="0 0 ${w} ${h}" class="khuzestan-map-svg" data-map-svg>
          <defs>
            <linearGradient id="khuzLand" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#1e293b" />
              <stop offset="100%" stop-color="#0f172a" />
            </linearGradient>
          </defs>
          <rect width="${w}" height="${h}" fill="url(#khuzLand)" rx="12" />
          <!-- Zagros foothill contour arcs -->
          <path d="M 0 110 Q 220 45 480 180 T 640 240 L 640 0 L 0 0 Z" fill="rgba(148,163,184,0.08)" />
          <!-- Persian Gulf coastal zone at south -->
          <path d="M 0 385 Q 190 360 360 395 T 640 375 L 640 420 L 0 420 Z" fill="rgba(14,116,144,0.35)" />
          <!-- Graticule -->
          ${[30, 31, 32, 33]
            .map((lat) => `<line x1="0" y1="${toY(lat)}" x2="${w}" y2="${toY(lat)}" stroke="rgba(148,163,184,0.12)" stroke-dasharray="4,4" />
                 <text x="6" y="${toY(lat) - 4}" fill="#64748b" font-size="10">${lat}°N</text>`)
            .join('')}
          ${[48, 49, 50]
            .map((lon) => `<line x1="${toX(lon)}" y1="0" x2="${toX(lon)}" y2="${h}" stroke="rgba(148,163,184,0.12)" stroke-dasharray="4,4" />
                 <text x="${toX(lon) + 4}" y="14" fill="#64748b" font-size="10">${lon}°E</text>`)
            .join('')}
          ${riverPaths}
          ${stationNodes}
          ${localEvents}
          ${customPin}
        </svg>
        ${this.showGibsLayer
            ? `<div class="gibs-tile-preview">
                <img src="${gibsSampleUrl}" alt="${layer.nameEn}" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none';this.insertAdjacentHTML('afterend','<div style=&quot;padding:10px;font-size:12px;color:#94a3b8&quot;>NASA GIBS tile unreachable from this network (VPN may be needed)</div>');this.onerror=null;" />
                <div class="gibs-tile-meta">
                  <strong>${isFa ? layer.nameFa : layer.nameEn}</strong>
                  <span>${layer.provider} | ${this.satelliteDate} | Z${zoom}/${tileX}/${tileY}</span>
                </div>
              </div>`
            : ''}
      </div>
      <div class="map-legend">
        <div class="legend-meta">
          <span>${isFa ? 'واحد:' : 'Unit:'} ${isFa ? layer.unitFa : layer.unitEn}</span>
          <span>${isFa ? 'منبع:' : 'Source:'} ${layer.provider}</span>
        </div>
        <div class="legend-bar-row">
          <span>${layer.legendMin}</span>
          <div class="legend-swatches">${legendSwatches}</div>
          <span>${layer.legendMax}</span>
        </div>
      </div>
    `;
        this.container
            .querySelector('[data-map-layer]')
            ?.addEventListener('change', (e) => {
            this.selectedLayerId = e.target.value;
            this.render(activeRegion, eonetEvents, lang);
        });
        this.container
            .querySelector('[data-map-date]')
            ?.addEventListener('change', (e) => {
            this.satelliteDate = e.target.value;
            this.render(activeRegion, eonetEvents, lang);
        });
        this.container
            .querySelector('[data-map-gibs]')
            ?.addEventListener('change', (e) => {
            this.showGibsLayer = e.target.checked;
            this.render(activeRegion, eonetEvents, lang);
        });
        this.container.querySelectorAll('[data-region-id]').forEach((el) => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = el.getAttribute('data-region-id');
                const found = KHUZESTAN_REGIONS.find((r) => r.id === id);
                if (found)
                    this.onPickRegion(found);
            });
        });
        const svgEl = this.container.querySelector('[data-map-svg]');
        svgEl?.addEventListener('click', (e) => {
            const evt = e;
            const rect = svgEl.getBoundingClientRect();
            const nx = (evt.clientX - rect.left) / rect.width;
            const ny = (evt.clientY - rect.top) / rect.height;
            const lon = Number((minLon + nx * (maxLon - minLon)).toFixed(4));
            const lat = Number((maxLat - ny * (maxLat - minLat)).toFixed(4));
            this.onPickCoordinate(lat, lon);
        });
    }
}
