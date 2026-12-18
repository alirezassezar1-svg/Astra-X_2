import * as THREE from 'three';
/**
 * Simplified accurate world landmass polygons [lon, lat] for crisp procedural
 * satellite Earth rendering with high-detail focus on Iran, Khuzestan, Zagros,
 * Persian Gulf, Caspian Sea, Arabian Peninsula, Eurasia, Africa, Americas, Australia.
 */
const CONTINENT_POLYGONS = [
    // Eurasia + Arabian Peninsula + India + SE Asia
    [
        [-9, 36], [-9, 43], [-2, 43], [2, 51], [8, 54], [10, 58], [5, 61], [15, 69],
        [28, 71], [42, 68], [60, 70], [75, 73], [105, 77], [135, 72], [170, 66],
        [162, 55], [142, 54], [132, 43], [128, 35], [122, 39], [118, 38], [122, 31],
        [115, 22], [108, 16], [104, 2], [98, 10], [92, 22], [85, 20], [78, 8],
        [72, 20], [67, 24], [61, 25], [57, 26], [56, 26.8], [52, 27.5], [49.5, 29.8],
        [48.5, 30.1], [48.1, 29.5], [50.2, 26.5], [51.5, 25.3], [55.2, 25.3], [59.8, 22.5],
        [54, 17], [44, 12.6], [42, 16], [39, 22], [35, 28], [32.5, 30], [35.5, 34],
        [36, 36.8], [27, 37], [26, 41], [23, 38], [19, 40], [14, 45], [12, 41],
        [5, 43], [0, 39], [-5, 36],
    ],
    // Africa
    [
        [-6, 35.8], [10, 37], [12, 33], [24, 32], [32.5, 31], [34, 27], [40, 18],
        [43, 12], [51, 11.8], [45, 2], [40, -5], [40, -15], [35, -24], [28, -33],
        [18.4, -34.4], [15, -26], [12, -16], [12, -5], [9, 4], [3, 6], [-8, 5],
        [-16, 12], [-17.5, 15], [-16, 22], [-10, 30], [-6, 35.8],
    ],
    // UK & Ireland
    [
        [-6, 50], [-5, 58], [-2, 58], [1.7, 52.5], [-1, 50.7],
    ],
    // Madagascar
    [
        [49, -12], [50.5, -16], [47.5, -25], [44, -25], [44.5, -17],
    ],
    // Japan
    [
        [130, 31], [136, 34], [141, 38], [145, 44], [141, 45], [139, 39], [132, 34],
    ],
    // Indonesia / Borneo / Sumatra / Java
    [
        [95, 5], [105, -2], [106, -6], [100, -1],
    ],
    [
        [109, 1], [118, 5], [117, -3], [111, -3],
    ],
    // Australia
    [
        [114, -22], [122, -17], [131, -12], [136, -12], [142, -11], [146, -18],
        [153, -27], [150, -37], [140, -38], [131, -32], [122, -34], [115, -34], [113, -26],
    ],
    // New Zealand
    [
        [173, -35], [178, -38], [171, -44], [167, -46], [170, -41],
    ],
    // North America
    [
        [-168, 65], [-160, 71], [-135, 70], [-105, 70], [-82, 68], [-64, 62],
        [-55, 52], [-66, 44], [-75, 35], [-81, 25], [-83, 29], [-90, 29],
        [-97, 26], [-96, 19], [-88, 21], [-83, 10], [-78, 8], [-85, 11],
        [-94, 15], [-105, 20], [-110, 24], [-117, 32], [-124, 41], [-125, 49],
        [-138, 58], [-152, 60], [-164, 55],
    ],
    // Greenland
    [
        [-52, 60], [-42, 60], [-20, 72], [-22, 82], [-58, 82], [-70, 76], [-54, 68],
    ],
    // South America
    [
        [-78, 9], [-72, 12], [-62, 10], [-50, 1], [-35, -6], [-38, -15], [-42, -23],
        [-53, -33], [-64, -42], [-67, -54], [-74, -53], [-75, -43], [-71, -30],
        [-71, -18], [-81, -5], [-79, 2],
    ],
    // Antarctica rim
    [
        [-180, -72], [-120, -73], [-60, -64], [0, -70], [60, -68], [120, -67], [180, -72],
        [180, -90], [-180, -90],
    ],
];
// Inland water bodies (Caspian Sea, Black Sea, Red Sea cutout / overlay, Persian Gulf detail)
const WATER_OVERLAYS = [
    // Caspian Sea
    [
        [47.0, 45.0], [51.0, 47.0], [54.0, 44.5], [53.2, 41.0], [54.0, 37.5],
        [50.2, 36.8], [48.8, 38.5], [49.8, 40.5], [47.5, 43.0],
    ],
    // Black Sea
    [
        [28.0, 41.2], [29.0, 44.0], [33.0, 46.2], [38.0, 45.2], [41.5, 42.0],
        [36.0, 41.2], [31.0, 41.2],
    ],
    // Red Sea
    [
        [32.5, 29.8], [34.8, 28.0], [38.5, 22.0], [42.8, 13.5], [43.3, 12.6],
        [41.0, 15.5], [37.0, 22.0], [34.0, 27.5],
    ],
    // Persian Gulf refined cutout
    [
        [48.5, 30.0], [50.2, 29.2], [52.5, 27.4], [56.3, 26.8], [55.2, 25.3],
        [51.5, 25.2], [50.1, 26.8], [48.5, 29.5],
    ],
];
function lonLatToXY(lon, lat, width, height) {
    const x = ((lon + 180) / 360) * width;
    const y = ((90 - lat) / 180) * height;
    return [x, y];
}
function drawPolygon(ctx, poly, width, height) {
    ctx.beginPath();
    poly.forEach(([lon, lat], idx) => {
        const [x, y] = lonLatToXY(lon, lat, width, height);
        if (idx === 0)
            ctx.moveTo(x, y);
        else
            ctx.lineTo(x, y);
    });
    ctx.closePath();
}
export function createProceduralEarthTextures() {
    const width = 2048;
    const height = 1024;
    // 1. Albedo Canvas
    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = width;
    albedoCanvas.height = height;
    const ctx = albedoCanvas.getContext('2d');
    // Deep ocean gradient
    const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
    oceanGrad.addColorStop(0.0, '#0f243b');
    oceanGrad.addColorStop(0.18, '#081b33');
    oceanGrad.addColorStop(0.5, '#072242');
    oceanGrad.addColorStop(0.82, '#081b33');
    oceanGrad.addColorStop(1.0, '#142b44');
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, width, height);
    // Subtle bathymetric swells
    for (let i = 0; i < 60; i++) {
        const rx = ((i * 397) % width);
        const ry = ((i * 211) % height);
        const r = 60 + (i % 5) * 45;
        const g = ctx.createRadialGradient(rx, ry, 2, rx, ry, r);
        g.addColorStop(0, 'rgba(18, 64, 110, 0.25)');
        g.addColorStop(1, 'rgba(7, 34, 66, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(rx - r, ry - r, r * 2, r * 2);
    }
    // Roughness & Bump canvases (grayscale)
    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = width;
    roughCanvas.height = height;
    const rCtx = roughCanvas.getContext('2d');
    rCtx.fillStyle = '#383838'; // glossy oceans
    rCtx.fillRect(0, 0, width, height);
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = width;
    bumpCanvas.height = height;
    const bCtx = bumpCanvas.getContext('2d');
    bCtx.fillStyle = '#181818';
    bCtx.fillRect(0, 0, width, height);
    // Landmasses
    for (const poly of CONTINENT_POLYGONS) {
        drawPolygon(ctx, poly, width, height);
        ctx.fillStyle = '#3a4a38';
        ctx.fill();
        ctx.strokeStyle = '#6ec8ff55';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        drawPolygon(rCtx, poly, width, height);
        rCtx.fillStyle = '#d8d8d8'; // matte land
        rCtx.fill();
        drawPolygon(bCtx, poly, width, height);
        bCtx.fillStyle = '#686868';
        bCtx.fill();
    }
    // Biome shading: Sahara / Arabian / Iranian Plateau arid belt + Tropical green belt + Polar ice
    const desertBelt = ctx.createRadialGradient(...lonLatToXY(40, 26, width, height), 15, ...lonLatToXY(40, 26, width, height), 310);
    desertBelt.addColorStop(0, 'rgba(188, 152, 102, 0.72)');
    desertBelt.addColorStop(0.65, 'rgba(154, 124, 82, 0.45)');
    desertBelt.addColorStop(1, 'rgba(154, 124, 82, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = desertBelt;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    // Re-paint water overlays cleanly so Caspian, Black, Red, Persian Gulf stay deep water
    for (const water of WATER_OVERLAYS) {
        drawPolygon(ctx, water, width, height);
        ctx.fillStyle = '#072446';
        ctx.fill();
        ctx.strokeStyle = '#6ec8ff66';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        drawPolygon(rCtx, water, width, height);
        rCtx.fillStyle = '#303030';
        rCtx.fill();
        drawPolygon(bCtx, water, width, height);
        bCtx.fillStyle = '#181818';
        bCtx.fill();
    }
    // Zagros Mountains relief ridge & Khuzestan green alluvial basin detail
    const [zx, zy] = lonLatToXY(49.2, 32.5, width, height);
    const zagrosGrad = bCtx.createRadialGradient(zx, zy, 2, zx, zy, 55);
    zagrosGrad.addColorStop(0, '#dedede');
    zagrosGrad.addColorStop(1, 'rgba(104, 104, 104, 0)');
    bCtx.fillStyle = zagrosGrad;
    bCtx.fillRect(zx - 60, zy - 60, 120, 120);
    // Subtle green Khuzestan river valley tint near Andimeshk-Ahvaz-Shadegan
    const [kx, ky] = lonLatToXY(48.5, 31.6, width, height);
    const khuzGrad = ctx.createRadialGradient(kx, ky, 1, kx, ky, 24);
    khuzGrad.addColorStop(0, 'rgba(84, 168, 108, 0.75)');
    khuzGrad.addColorStop(1, 'rgba(84, 168, 108, 0)');
    ctx.fillStyle = khuzGrad;
    ctx.fillRect(kx - 28, ky - 28, 56, 56);
    // Subtle graticule lines baked onto globe surface
    ctx.strokeStyle = 'rgba(110, 200, 255, 0.09)';
    ctx.lineWidth = 1;
    for (let lon = -150; lon <= 180; lon += 30) {
        const [x] = lonLatToXY(lon, 0, width, height);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
        const [, y] = lonLatToXY(0, lat, width, height);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }
    // 2. Cloud layer canvas (transparent wispy bands)
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = 1024;
    cloudCanvas.height = 512;
    const cCtx = cloudCanvas.getContext('2d');
    cCtx.clearRect(0, 0, 1024, 512);
    for (let i = 0; i < 220; i++) {
        const cx = (i * 173 + 47) % 1024;
        const cy = 40 + ((i * 97) % 432);
        const rx = 18 + (i % 7) * 14;
        const ry = 4 + (i % 4) * 4;
        const g = cCtx.createRadialGradient(cx, cy, 1, cx, cy, rx);
        g.addColorStop(0, 'rgba(230, 244, 255, 0.34)');
        g.addColorStop(1, 'rgba(230, 244, 255, 0)');
        cCtx.fillStyle = g;
        cCtx.save();
        cCtx.translate(cx, cy);
        cCtx.scale(1, ry / rx);
        cCtx.beginPath();
        cCtx.arc(0, 0, rx, 0, Math.PI * 2);
        cCtx.fill();
        cCtx.restore();
    }
    const albedoMap = new THREE.CanvasTexture(albedoCanvas);
    albedoMap.colorSpace = THREE.SRGBColorSpace;
    albedoMap.anisotropy = 8;
    const roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.colorSpace = THREE.NoColorSpace;
    const bumpMap = new THREE.CanvasTexture(bumpCanvas);
    bumpMap.colorSpace = THREE.NoColorSpace;
    const cloudsMap = new THREE.CanvasTexture(cloudCanvas);
    cloudsMap.colorSpace = THREE.SRGBColorSpace;
    return { albedoMap, roughnessMap, bumpMap, cloudsMap };
}
