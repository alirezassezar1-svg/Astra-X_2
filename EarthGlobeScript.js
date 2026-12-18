import * as THREE from 'three';
import * as xb from 'xrblocks';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { KHUZESTAN_REGIONS } from './regions.js';
import { createProceduralEarthTextures } from './EarthTextures.js';
const EARTH_RADIUS = 0.56;
const _tmpVec = new THREE.Vector3();
const _tmpLocal = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
/**
 * Converts geographic (lat, lon) in degrees to 3D local sphere coordinates
 * matching Three.js SphereGeometry UV mapping.
 */
export function latLonToVector3(lat, lon, radius) {
    const phi = THREE.MathUtils.degToRad(90 - lat);
    const theta = THREE.MathUtils.degToRad(lon + 180);
    const x = -radius * Math.sin(phi) * Math.cos(theta);
    const z = radius * Math.sin(phi) * Math.sin(theta);
    const y = radius * Math.cos(phi);
    return new THREE.Vector3(x, y, z);
}
/**
 * Inverse mapping from local sphere point to geographic (lat, lon).
 */
export function vector3ToLatLon(point) {
    const normalized = point.clone().normalize();
    const lat = 90 - THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(normalized.y, -1, 1)));
    const phi = Math.atan2(normalized.z, -normalized.x);
    let lon = THREE.MathUtils.radToDeg(phi) - 180;
    if (lon < -180)
        lon += 360;
    if (lon > 180)
        lon -= 360;
    return {
        lat: Number(lat.toFixed(4)),
        lon: Number(lon.toFixed(4)),
    };
}
class RegionBeacon extends xb.MeshScript {
    constructor(region, isPrimary, onSelectRegion) {
        const color = region.id === 'andimeshk'
            ? 0x38bdf8
            : region.type === 'wetland'
                ? 0x2dd4bf
                : 0xfbbf24;
        super(new THREE.SphereGeometry(isPrimary ? 0.016 : 0.011, 16, 16), new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: isPrimary ? 1.4 : 0.9,
            roughness: 0.25,
            metalness: 0.2,
        }));
        this.isSelected = false;
        this.region = region;
        this.isSelected = isPrimary;
        this.onSelectRegion = onSelectRegion;
        this.name = `Beacon_${region.id}`;
        const ringGeo = new THREE.RingGeometry(isPrimary ? 0.022 : 0.015, isPrimary ? 0.028 : 0.019, 24);
        const ringMat = new THREE.MeshBasicMaterial({
            color,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: isPrimary ? 0.85 : 0.45,
            depthWrite: false,
        });
        this.ringMesh = new THREE.Mesh(ringGeo, ringMat);
        this.ringMesh.xb = { pointerEvents: 'none' };
        this.add(this.ringMesh);
        const pos = latLonToVector3(region.lat, region.lon, EARTH_RADIUS + 0.008);
        this.position.copy(pos);
        this.lookAt(pos.clone().multiplyScalar(2));
    }
    setSelected(selected) {
        this.isSelected = selected;
        const mat = this.material;
        mat.emissiveIntensity = selected ? 1.8 : 0.8;
        const rMat = this.ringMesh.material;
        rMat.opacity = selected ? 0.95 : 0.4;
        this.scale.setScalar(selected ? 1.28 : 1.0);
    }
    onObjectSelectStart(event) {
        event.stopGlobalPropagation();
        event.stopPropagation();
        this.onSelectRegion(this.region);
    }
    onObjectHoverEnter() {
        this.scale.setScalar(this.isSelected ? 1.45 : 1.3);
    }
    onObjectHoverExit() {
        this.scale.setScalar(this.isSelected ? 1.28 : 1.0);
    }
    dispose() {
        this.geometry.dispose();
        this.material.dispose();
        this.ringMesh.geometry.dispose();
        this.ringMesh.material.dispose();
    }
}
export class EarthGlobeScript extends xb.Script {
    constructor(onRegionPicked, onCoordinatePicked) {
        super();
        this.earthGroup = new THREE.Group();
        this.beacons = [];
        this.satellites = [];
        this.targetRotationYaw = 0;
        this.targetRotationPitch = 0;
        this.autoDrift = true;
        this.isDraggingGlobe = false;
        this.lastPointerX = 0;
        this.lastPointerY = 0;
        this.pointerDownPos = { x: 0, y: 0 };
        this.raycaster = new THREE.Raycaster();
        this.ndcPointer = new THREE.Vector2();
        this.onRegionPicked = onRegionPicked;
        this.onCoordinatePicked = onCoordinatePicked;
    }
    init() {
        // Deep cosmic space background & studio reflection environment
        if (xb.core.scene) {
            xb.core.scene.background = new THREE.Color(0x030712);
        }
        if (xb.core.renderer) {
            const pmrem = new THREE.PMREMGenerator(xb.core.renderer);
            xb.core.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
            pmrem.dispose();
        }
        // Lighting rig: warm solar key light + cool cosmic hemisphere fill
        this.add(new THREE.HemisphereLight(0x8bb8ff, 0x0b1224, 1.35));
        const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.8);
        sunLight.position.set(3.5, 1.8, 3.2);
        this.add(sunLight);
        const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.9);
        rimLight.position.set(-3.0, -1.2, -2.5);
        this.add(rimLight);
        this.buildStarfield();
        this.buildEarthAssembly();
        this.buildOrbitalSatellites();
        this.focusOnLatLon(32.4535, 48.3522); // Focus immediately on Andimeshk, Khuzestan
        this.attachDesktopCanvasControls();
    }
    buildStarfield() {
        const count = 1400;
        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
            const r = 14 + Math.random() * 28;
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
            positions[i * 3 + 1] = r * Math.cos(phi);
            positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
            const tint = 0.72 + Math.random() * 0.28;
            colors[i * 3] = tint;
            colors[i * 3 + 1] = tint;
            colors[i * 3 + 2] = Math.min(1, tint + 0.12);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        const mat = new THREE.PointsMaterial({
            size: 0.055,
            vertexColors: true,
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
        });
        this.starPoints = new THREE.Points(geo, mat);
        this.starPoints.xb = { pointerEvents: 'none' };
        this.add(this.starPoints);
    }
    buildEarthAssembly() {
        this.textures = createProceduralEarthTextures();
        this.earthGroup.position.set(0, 1.38, -1.42);
        this.add(this.earthGroup);
        // 1. Core Earth Surface Sphere
        const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 72, 72);
        const earthMat = new THREE.MeshPhysicalMaterial({
            map: this.textures.albedoMap,
            roughnessMap: this.textures.roughnessMap,
            bumpMap: this.textures.bumpMap,
            bumpScale: 0.018,
            roughness: 0.85,
            metalness: 0.05,
            clearcoat: 0.14,
            clearcoatRoughness: 0.55,
        });
        this.earthMesh = new THREE.Mesh(earthGeo, earthMat);
        this.earthMesh.name = 'ASTRA_Earth_Surface';
        this.earthGroup.add(this.earthMesh);
        // 2. Cloud Shell
        const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS + 0.008, 48, 48);
        const cloudMat = new THREE.MeshStandardMaterial({
            map: this.textures.cloudsMap,
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
            roughness: 1,
        });
        this.cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
        this.cloudMesh.xb = { pointerEvents: 'none' };
        this.earthGroup.add(this.cloudMesh);
        // 3. Fresnel Atmosphere Glow Shader
        const atmoGeo = new THREE.SphereGeometry(EARTH_RADIUS + 0.042, 48, 48);
        const atmoMat = new THREE.ShaderMaterial({
            side: THREE.BackSide,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
            fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(0.62 - dot(vNormal, vViewDir), 3.2);
          gl_FragColor = vec4(0.22, 0.68, 1.0, 1.0) * clamp(rim, 0.0, 1.0) * 0.85;
        }
      `,
        });
        this.atmosphereMesh = new THREE.Mesh(atmoGeo, atmoMat);
        this.atmosphereMesh.xb = { pointerEvents: 'none' };
        this.earthGroup.add(this.atmosphereMesh);
        // 4. Khuzestan Regional Orbital Highlight Ring
        const khuzPos = latLonToVector3(31.5, 48.6, EARTH_RADIUS + 0.004);
        const ringGeo = new THREE.RingGeometry(0.036, 0.043, 40);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.75,
            depthWrite: false,
        });
        this.khuzestanRing = new THREE.Mesh(ringGeo, ringMat);
        this.khuzestanRing.position.copy(khuzPos);
        this.khuzestanRing.lookAt(khuzPos.clone().multiplyScalar(2));
        this.khuzestanRing.xb = { pointerEvents: 'none' };
        this.earthGroup.add(this.khuzestanRing);
        // 5. Custom Clicked Coordinate Marker (initially hidden)
        const customGeo = new THREE.ConeGeometry(0.011, 0.034, 16);
        customGeo.rotateX(Math.PI);
        const customMat = new THREE.MeshStandardMaterial({
            color: 0xf43f5e,
            emissive: 0xf43f5e,
            emissiveIntensity: 1.2,
        });
        this.customMarker = new THREE.Mesh(customGeo, customMat);
        this.customMarker.visible = false;
        this.customMarker.xb = { pointerEvents: 'none' };
        this.earthGroup.add(this.customMarker);
        // 6. Khuzestan Station Beacons
        for (const region of KHUZESTAN_REGIONS) {
            const beacon = new RegionBeacon(region, region.id === 'andimeshk', (selected) => {
                this.selectRegion(selected);
                this.onRegionPicked(selected);
            });
            this.beacons.push(beacon);
            this.earthGroup.add(beacon);
        }
    }
    buildOrbitalSatellites() {
        const createSatelliteMesh = (accentColor) => {
            const sat = new THREE.Group();
            sat.xb = { pointerEvents: 'none' };
            const bus = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.032), new THREE.MeshStandardMaterial({
                color: 0xd4af37,
                metalness: 0.85,
                roughness: 0.25,
            }));
            const wingMat = new THREE.MeshStandardMaterial({
                color: 0x1d4ed8,
                metalness: 0.55,
                roughness: 0.2,
                emissive: accentColor,
                emissiveIntensity: 0.25,
            });
            const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.002, 0.02), wingMat);
            wingL.position.x = -0.048;
            const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.002, 0.02), wingMat);
            wingR.position.x = 0.048;
            const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.002, 0.008, 12), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.2 }));
            dish.position.set(0, -0.012, 0);
            sat.add(bus, wingL, wingR, dish);
            return sat;
        };
        const terraSat = createSatelliteMesh(0x38bdf8);
        terraSat.add(new xb.Orbit({
            target: this.earthGroup,
            radius: EARTH_RADIUS + 0.18,
            period: 18,
            path: 'elliptical',
            eccentricity: 0.08,
            inclination: THREE.MathUtils.degToRad(58),
        }));
        this.satellites.push(terraSat);
        this.add(terraSat);
        const sentinelSat = createSatelliteMesh(0x34d399);
        sentinelSat.add(new xb.Orbit({
            target: this.earthGroup,
            radius: EARTH_RADIUS + 0.25,
            period: 25,
            path: 'circular',
            inclination: THREE.MathUtils.degToRad(-42),
            direction: 'clockwise',
        }));
        this.satellites.push(sentinelSat);
        this.add(sentinelSat);
    }
    attachDesktopCanvasControls() {
        const canvas = xb.core.renderer?.domElement;
        if (!canvas)
            return;
        const onPointerDown = (e) => {
            if (xb.core.simulatorRunning)
                return;
            this.isDraggingGlobe = true;
            this.autoDrift = false;
            this.lastPointerX = e.clientX;
            this.lastPointerY = e.clientY;
            this.pointerDownPos = { x: e.clientX, y: e.clientY };
        };
        const onPointerMove = (e) => {
            if (!this.isDraggingGlobe || xb.core.simulatorRunning)
                return;
            const dx = e.clientX - this.lastPointerX;
            const dy = e.clientY - this.lastPointerY;
            this.lastPointerX = e.clientX;
            this.lastPointerY = e.clientY;
            this.targetRotationYaw += dx * 0.006;
            this.targetRotationPitch = THREE.MathUtils.clamp(this.targetRotationPitch + dy * 0.005, -1.15, 1.15);
        };
        const onPointerUp = (e) => {
            if (!this.isDraggingGlobe)
                return;
            this.isDraggingGlobe = false;
            const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
            if (dist < 6 && !xb.core.simulatorRunning) {
                this.handleCanvasPick(e.clientX, e.clientY);
            }
        };
        canvas.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
    }
    handleCanvasPick(clientX, clientY) {
        const canvas = xb.core.renderer?.domElement;
        const camera = xb.core.camera;
        if (!canvas || !camera)
            return;
        const rect = canvas.getBoundingClientRect();
        this.ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.ndcPointer, camera);
        const beaconHits = this.raycaster.intersectObjects(this.beacons, false);
        if (beaconHits.length > 0) {
            const hitBeacon = beaconHits[0].object;
            this.selectRegion(hitBeacon.region);
            this.onRegionPicked(hitBeacon.region);
            return;
        }
        const globeHits = this.raycaster.intersectObject(this.earthMesh, false);
        if (globeHits.length > 0) {
            _tmpLocal.copy(globeHits[0].point);
            this.earthGroup.worldToLocal(_tmpLocal);
            const { lat, lon } = vector3ToLatLon(_tmpLocal);
            this.placeCustomMarker(lat, lon);
            this.focusOnLatLon(lat, lon);
            this.onCoordinatePicked(lat, lon);
        }
    }
    onSelectEnd(event) {
        if (event.surface === this.earthMesh && event.intersection) {
            _tmpLocal.copy(event.intersection.point);
            this.earthGroup.worldToLocal(_tmpLocal);
            const { lat, lon } = vector3ToLatLon(_tmpLocal);
            this.placeCustomMarker(lat, lon);
            this.focusOnLatLon(lat, lon);
            this.onCoordinatePicked(lat, lon);
        }
    }
    selectRegion(region) {
        this.customMarker.visible = false;
        for (const b of this.beacons) {
            b.setSelected(b.region.id === region.id);
        }
        this.focusOnLatLon(region.lat, region.lon);
    }
    placeCustomMarker(lat, lon) {
        for (const b of this.beacons)
            b.setSelected(false);
        const pos = latLonToVector3(lat, lon, EARTH_RADIUS + 0.018);
        this.customMarker.position.copy(pos);
        this.customMarker.lookAt(pos.clone().multiplyScalar(2));
        this.customMarker.rotateX(-Math.PI / 2);
        this.customMarker.visible = true;
    }
    focusOnLatLon(lat, lon) {
        this.autoDrift = false;
        const localPoint = latLonToVector3(lat, lon, 1).normalize();
        // Compute yaw and pitch so localPoint faces +Z (toward camera)
        const yaw = Math.atan2(-localPoint.x, localPoint.z);
        const pitch = Math.asin(THREE.MathUtils.clamp(localPoint.y, -1, 1));
        this.targetRotationYaw = yaw;
        this.targetRotationPitch = pitch;
    }
    update() {
        const dt = Math.min(0.05, xb.getDeltaTime() || 0.016);
        if (this.autoDrift) {
            this.targetRotationYaw += dt * 0.06;
        }
        _euler.set(this.targetRotationPitch, this.targetRotationYaw, 0, 'YXZ');
        _targetQuat.setFromEuler(_euler);
        const alpha = 1 - Math.exp(-4.5 * dt);
        this.earthGroup.quaternion.slerp(_targetQuat, alpha);
        if (this.cloudMesh) {
            this.cloudMesh.rotation.y += dt * 0.02;
        }
        if (this.starPoints) {
            this.starPoints.rotation.y += dt * 0.004;
        }
        // Keep camera looking gracefully at the Earth on initial desktop frame
        if (!xb.core.simulatorRunning && !xb.core.renderer?.xr?.isPresenting && xb.core.camera) {
            _tmpVec.set(0, 1.38, -1.42);
            xb.core.camera.position.set(0, 1.44, 0.02);
            xb.core.camera.lookAt(_tmpVec);
        }
    }
    dispose() {
        this.textures?.albedoMap.dispose();
        this.textures?.roughnessMap.dispose();
        this.textures?.bumpMap.dispose();
        this.textures?.cloudsMap.dispose();
        this.earthMesh?.geometry.dispose();
        this.earthMesh?.material?.dispose();
        this.cloudMesh?.geometry.dispose();
        this.cloudMesh?.material?.dispose();
        this.atmosphereMesh?.geometry.dispose();
        this.atmosphereMesh?.material?.dispose();
        this.khuzestanRing?.geometry.dispose();
        this.khuzestanRing?.material?.dispose();
        this.customMarker?.geometry.dispose();
        this.customMarker?.material?.dispose();
        this.starPoints?.geometry.dispose();
        this.starPoints?.material?.dispose();
    }
}
