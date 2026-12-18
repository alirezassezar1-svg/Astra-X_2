import { KHUZESTAN_REGIONS } from './regions.js';
import { fetchAirQualityAdapter, fetchHistoricalAdapter, fetchModisNdviAdapter, fetchNasaEonetAdapter, fetchNasaPowerAdapter, fetchWeatherAdapter, } from './dataEngine.js';
import { evaluateAndCorrectForecast } from './forecastEngine.js';
import { analyzeDrought, analyzeDust, analyzeExtendedOutlook, analyzeFire, analyzeHeat, analyzeVegetationAndLand, analyzeWaterAndWetlands, } from './scientificEngine.js';
import { MissionControlHUD } from './MissionControlHUD.js';
import { loadCropKnowledgeBase } from './cropKnowledge.js';
class AstraXOrchestrator {
    constructor(rootEl) {
        this.activeLoadToken = 0;
        const primaryRegion = KHUZESTAN_REGIONS[0]; // Andimeshk, Khuzestan
        this.state = {
            region: primaryRegion,
            weather: null,
            airQuality: null,
            history: null,
            nasaPower: null,
            eonet: null,
            verification: null,
            heat: null,
            drought: null,
            vegetation: null,
            dust: null,
            fire: null,
            water: null,
            extended: null,
            lastUpdated: null,
            loading: true,
            error: null,
        };
        // 3D/XR layer is optional: loaded lazily so the dashboard still works if the CDN is blocked.
        this.globeScript = null;
        this.spatialDeck = null;
        this.hud = new MissionControlHUD(rootEl, this.state, {
            onSelectRegion: (region) => void this.selectRegion(region),
            onSelectCoordinates: (lat, lon) => void this.selectCustomCoordinates(lat, lon),
            onRefreshData: () => void this.loadRegionData(this.state.region),
            onToggleSpatialCards: (visible) => {
                this.spatialDeck?.setSpatialCardsVisible(visible);
                this.hud.setSpatialCardsVisibleState(visible);
            },
            onLanguageChange: (lang) => {
                this.spatialDeck?.updateFromState(this.state, lang);
            },
        });
    }
    async mountXR() {
        try {
            const xb = await import('xrblocks');
            const { EarthGlobeScript } = await import('./EarthGlobeScript.js');
            const { SpatialControlDeck } = await import('./SpatialControlDeck.js');
            this.globeScript = new EarthGlobeScript((region) => void this.selectRegion(region), (lat, lon) => void this.selectCustomCoordinates(lat, lon));
            this.spatialDeck = new SpatialControlDeck((region) => void this.selectRegion(region));
            const options = new xb.Options();
            options.enableVR();
            options.enableReticles();
            options.setAppTitle('ASTRA-X');
            options.setAppDescription('Khuzestan Earth & Weather Intelligence');
            options.xrButton.showEnterSimulatorButton = true;
            options.xrButton.startSimulatorText = '3D XR Simulator';
            // Hide the simulator's tutorial/settings overlays (they covered the dashboard on phones).
            options.simulator.instructions.enabled = false;
            options.simulator.instructions.overlayEnabled = false;
            options.simulator.simulatorSettingsPanel.enabled = false;
            options.simulator.handPosePanel.enabled = false;
            xb.add(this.globeScript);
            xb.add(this.spatialDeck);
            void xb.init(options);
            if (!this.state.loading) {
                this.spatialDeck?.updateFromState(this.state, this.hud.getLanguage());
            }
        }
        catch (err) {
            console.warn('XR layer failed to load; dashboard continues without 3D globe.', err);
            if (window.__astraShowError) window.__astraShowError('3D/XR layer: ' + (err && err.message ? err.message : err), true);
        }
    }
    async start() {
        void this.mountXR();
        try {
            await loadCropKnowledgeBase();
            this.hud.render();
        }
        catch (err) {
            console.warn('Crop knowledge base failed to load:', err);
        }
        await this.loadRegionData(this.state.region);
    }
    async selectRegion(region) {
        this.globeScript?.selectRegion(region);
        await this.loadRegionData(region);
    }
    async selectCustomCoordinates(lat, lon) {
        const customRegion = {
            id: 'custom',
            nameEn: `Point (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
            nameFa: `نقطه (${lat.toFixed(2)}°، ${lon.toFixed(2)}°)`,
            type: 'custom',
            lat,
            lon,
            elevationM: 0,
            basin: 'Custom Geospatial Target',
            basinFa: 'نقطه جغرافیایی انتخاب‌شده',
            descriptionEn: 'User-selected coordinate queried via live adapters.',
            descriptionFa: 'مختصات انتخاب‌شده توسط کاربر با دریافت داده زنده.',
        };
        this.globeScript?.placeCustomMarker(lat, lon);
        this.globeScript?.focusOnLatLon(lat, lon);
        await this.loadRegionData(customRegion);
    }
    async loadRegionData(region) {
        const token = ++this.activeLoadToken;
        this.state = {
            ...this.state,
            region,
            loading: true,
            error: null,
        };
        this.hud.setState(this.state);
        try {
            const [weatherRes, airRes, histRes, powerRes, eonetRes] = await Promise.allSettled([
                fetchWeatherAdapter(region),
                fetchAirQualityAdapter(region),
                fetchHistoricalAdapter(region),
                fetchNasaPowerAdapter(region),
                fetchNasaEonetAdapter(region),
            ]);
            if (token !== this.activeLoadToken)
                return;
            const weatherRaw = weatherRes.status === 'fulfilled' ? weatherRes.value : null;
            const airQuality = airRes.status === 'fulfilled' ? airRes.value : null;
            const history = histRes.status === 'fulfilled' ? histRes.value : null;
            const nasaPower = powerRes.status === 'fulfilled' ? powerRes.value : null;
            const eonet = eonetRes.status === 'fulfilled' ? eonetRes.value : null;
            if (!weatherRaw) {
                throw new Error(weatherRes.status === 'rejected'
                    ? String(weatherRes.reason)
                    : 'Weather API unavailable');
            }
            const histRecords = history?.records ?? [];
            const powerRecords = nasaPower?.records ?? [];
            const { correctedWeather, verification } = evaluateAndCorrectForecast(weatherRaw, histRecords, powerRecords);
            const safeHistory = history ?? {
                records: [],
                isStale: true,
                metadata: weatherRaw.metadata,
            };
            const safePower = nasaPower ?? {
                records: [],
                isStale: true,
                metadata: weatherRaw.metadata,
            };
            const safeAir = airQuality ?? {
                current: {
                    pm25: null,
                    pm10: null,
                    dust: null,
                    aod: null,
                    uvIndex: null,
                    timestamp: weatherRaw.current.timestamp,
                },
                hourly: [],
                isStale: true,
                metadata: weatherRaw.metadata,
            };
            const safeEonet = eonet ?? {
                events: [],
                isStale: true,
                metadata: weatherRaw.metadata,
            };
            const modisNdvi = await fetchModisNdviAdapter(region.lat, region.lon);
            const heat = analyzeHeat(region, correctedWeather, safeHistory, safePower);
            const drought = analyzeDrought(region, correctedWeather, safeHistory, safePower);
            const vegetation = analyzeVegetationAndLand(region, safeHistory, safePower, modisNdvi);
            const dust = analyzeDust(region, correctedWeather, safeAir, safePower);
            const fire = analyzeFire(region, correctedWeather, safeEonet);
            const water = analyzeWaterAndWetlands(region, safeHistory, safePower);
            const extended = analyzeExtendedOutlook(region, correctedWeather, safeHistory);
            this.state = {
                region,
                weather: correctedWeather,
                airQuality: safeAir,
                history: safeHistory,
                nasaPower: safePower,
                eonet: safeEonet,
                verification,
                heat,
                drought,
                vegetation,
                dust,
                fire,
                water,
                extended,
                lastUpdated: correctedWeather.metadata.retrieval_time,
                loading: false,
                error: null,
            };
            this.hud.setState(this.state);
            this.spatialDeck?.updateFromState(this.state, this.hud.getLanguage());
        }
        catch (error) {
            if (token !== this.activeLoadToken)
                return;
            this.state = {
                ...this.state,
                loading: false,
                error: error instanceof Error ? error.message : String(error),
            };
            this.hud.setState(this.state);
        }
    }
}
document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('root');
    if (!root)
        return;
    const app = new AstraXOrchestrator(root);
    void app.start();
});
