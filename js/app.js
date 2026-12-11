// Orbital Atlas — Main 3D WebGL Observatory, Sat-Eye Camera & Telemetry Controller
(function (global) {
  const EARTH_RADIUS = 3.0;
  const DEFAULT_SAT_ID = '25544'; // ISS (ZARYA)

  const state = {
    viewMode: 'globe', // 'globe' | 'images' | 'videos' | 'sateye'
    satellites: [],
    satMap: new Map(),
    selectedSatId: DEFAULT_SAT_ID,
    filterCategory: 'all',
    searchQuery: '',
    simTimeMs: Date.now(),
    lastFrameMs: performance.now(),
    timeWarp: 1,
    followSelected: false,
    showOrbits: true,
    showTrack: true,
    showClouds: true,
    showLabels: true,
    showPip: true,
    observer: { lat: 28.6139, lon: 77.2090 },
    liveIssData: null,
    isOnlineLive: false,
    hasWebGL: false
  };

  let renderer, mainScene, mainCam, satEyeCam, controls;
  let earthMat, earthMesh, cloudMesh, sunSprite;
  let satMeshes = new Map();
  let selectedTrackLine, selectedOrbitLine, selectedNadirLine, selectedFootprintRing;
  let passiveOrbitGroup;
  let lastTrackUpdateMs = 0;
  let lastTrackSatId = null;
  let lastUiUpdateMs = 0;
  let lastPassCalcKey = '';
  let mediaController = null;

  // Toast helper (replaces alert/confirm/prompt)
  function showToast(msg) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

  function openLightbox({ title, subtitle, src, description }) {
    const modal = document.getElementById('lightbox-modal');
    if (!modal) return;
    document.getElementById('lightbox-title').textContent = title || 'Satellite Capture';
    document.getElementById('lightbox-subtitle').textContent = subtitle || '';
    document.getElementById('lightbox-img').src = src;
    document.getElementById('lightbox-desc').textContent = description || '';
    modal.classList.remove('hidden');
  }

  function closeLightbox() {
    document.getElementById('lightbox-modal')?.classList.add('hidden');
  }

  function setApiStatus(live, label) {
    state.isOnlineLive = live;
    const dot = document.getElementById('api-status-dot');
    const txt = document.getElementById('api-status-text');
    if (dot) dot.classList.toggle('fallback', !live);
    if (txt) txt.textContent = label || (live ? 'LIVE API' : 'SEED SIM');
  }

  function formatLat(lat) {
    const dir = lat >= 0 ? 'N' : 'S';
    return `${Math.abs(lat).toFixed(2)}° ${dir}`;
  }

  function formatLon(lon) {
    const dir = lon >= 0 ? 'E' : 'W';
    return `${Math.abs(lon).toFixed(2)}° ${dir}`;
  }

  function formatUtcTime(date) {
    const hh = String(date.getUTCHours()).padStart(2, '0');
    const mm = String(date.getUTCMinutes()).padStart(2, '0');
    const ss = String(date.getUTCSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss} UTC`;
  }

  function formatSolarTime(date, lonDeg) {
    const solarMs = date.getTime() + (lonDeg / 15) * 3600 * 1000;
    const d = new Date(solarMs);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm} Solar`;
  }

  function loadInitialSatellites() {
    const seed = Array.isArray(global.TLE_SEED) ? global.TLE_SEED : [];
    const byId = new Map();

    seed.forEach((entry) => {
      const rec = global.OrbitEngine.createSatelliteRecord(entry);
      byId.set(rec.id, rec);
    });

    // Merge cached live CelesTrak groups if available and recent (< 24h)
    ['stations', 'science', 'weather', 'gps', 'starlink', 'geo'].forEach((cat) => {
      const cached = global.LiveFeeds.safeGetStorage('tle_cache_' + cat);
      if (cached && Array.isArray(cached.items) && Date.now() - cached.ts < 86400000) {
        cached.items.forEach((entry) => {
          const rec = global.OrbitEngine.createSatelliteRecord(entry);
          byId.set(rec.id, rec);
        });
      }
    });

    state.satellites = Array.from(byId.values());
    state.satMap = byId;

    if (!state.satMap.has(state.selectedSatId) && state.satellites.length > 0) {
      state.selectedSatId = state.satellites[0].id;
    }

    document.getElementById('tracked-count').textContent = String(state.satellites.length);
  }

  function renderSatelliteCatalog() {
    const listEl = document.getElementById('sat-list');
    if (!listEl) return;
    const q = state.searchQuery.toLowerCase();
    const simDate = new Date(state.simTimeMs);

    const filtered = state.satellites.filter((sat) => {
      if (state.filterCategory !== 'all' && sat.category !== state.filterCategory) return false;
      if (q && !sat.name.toLowerCase().includes(q) && !sat.id.includes(q)) return false;
      return true;
    });

    listEl.innerHTML = '';
    filtered.forEach((sat) => {
      const pos = global.OrbitEngine.propagateSatellite(sat, simDate);
      const colorHex = global.SpacecraftModels.CATEGORY_COLORS[sat.category] || 0x38bdf8;
      const cssColor = '#' + colorHex.toString(16).padStart(6, '0');

      const btn = document.createElement('button');
      btn.className = 'sat-item' + (sat.id === state.selectedSatId ? ' selected' : '');
      btn.dataset.satId = sat.id;
      btn.innerHTML = `
        <div class="sat-item-left">
          <span class="sat-dot" style="background:${cssColor}; box-shadow: 0 0 8px ${cssColor}"></span>
          <div style="min-width:0">
            <div class="sat-item-name">${sat.name}</div>
            <div class="sat-item-sub">${sat.category.toUpperCase()} • #${sat.id}</div>
          </div>
        </div>
        <div class="sat-item-alt">${Math.round(pos.altKm)} km</div>
      `;

      btn.addEventListener('click', () => {
        selectSatellite(sat.id, true);
        if (window.innerWidth <= 960) {
          document.getElementById('catalog-drawer')?.classList.add('collapsed');
          document.getElementById('toggle-catalog-btn')?.classList.remove('active-mobile-toggle');
        }
      });

      listEl.appendChild(btn);
    });
  }

  function selectSatellite(satId, flyTo = false) {
    if (!state.satMap.has(satId)) return;
    state.selectedSatId = satId;
    lastTrackSatId = null;
    lastPassCalcKey = '';

    document.querySelectorAll('.sat-item').forEach((el) => {
      el.classList.toggle('selected', el.dataset.satId === satId);
    });

    satMeshes.forEach((mesh, id) => {
      const halo = mesh.getObjectByName('selectionHalo');
      if (halo) halo.visible = id === satId;
    });

    if (flyTo && state.hasWebGL && mainCam && controls) {
      const sat = state.satMap.get(satId);
      const pos = global.OrbitEngine.propagateSatellite(sat, new Date(state.simTimeMs));
      const v = global.OrbitEngine.latLonAltToVec3(pos.lat, pos.lon, pos.altKm, EARTH_RADIUS, 'compressed');
      const len = Math.hypot(v.x, v.y, v.z);
      const camDist = Math.max(len + 3.4, EARTH_RADIUS * 2.25);
      mainCam.position.set((v.x / len) * camDist, (v.y / len) * camDist, (v.z / len) * camDist);
      controls.target.set(0, 0, 0);
      controls.update();
    }

    updateTelemetryUI(new Date(state.simTimeMs), true);
  }

  function updateTelemetryUI(simDate, forcePassUpdate = false) {
    const sat = state.satMap.get(state.selectedSatId);
    if (!sat) return;

    const pos = global.OrbitEngine.propagateSatellite(sat, simDate);
    const solarSub = global.OrbitEngine.getSolarSubpoint(simDate);
    const sunlit = global.OrbitEngine.isSatelliteSunlit(pos.lat, pos.lon, pos.altKm, solarSub);
    const swathKm = global.OrbitEngine.computeGroundSwathKm(pos.altKm);

    document.getElementById('sel-name').textContent = sat.name;
    document.getElementById('sel-norad').textContent = sat.id;
    document.getElementById('sel-cat-badge').textContent = sat.category.toUpperCase();
    document.getElementById('sel-source').textContent =
      sat.id === '25544' && state.liveIssData ? 'WhereTheISS + CelesTrak' : 'CelesTrak SGP4';

    const sunBadge = document.getElementById('sel-sun-badge');
    if (sunBadge) {
      sunBadge.textContent = sunlit ? 'DAYLIGHT' : 'ECLIPSED';
      sunBadge.classList.toggle('eclipsed', !sunlit);
    }

    document.getElementById('tel-lat').textContent = formatLat(pos.lat);
    document.getElementById('tel-lon').textContent = formatLon(pos.lon);
    document.getElementById('tel-alt').textContent = `${pos.altKm.toFixed(1)} km`;
    document.getElementById('tel-vel').textContent = `${pos.speedKmS.toFixed(2)} km/s`;
    document.getElementById('tel-period').textContent = `${sat.kep.periodMin.toFixed(1)} min`;
    document.getElementById('tel-inc').textContent = `${sat.kep.incDeg.toFixed(1)}°`;
    document.getElementById('tel-footprint').textContent = `${Math.round(swathKm).toLocaleString()} km`;
    document.getElementById('tel-local-solar').textContent = formatSolarTime(simDate, pos.lon);

    document.getElementById('pip-title').textContent = `SAT-EYE • ${sat.name.split(' ')[0]}`;
    document.getElementById('pip-coords').textContent = `${Math.round(pos.altKm)} km • ${formatLat(pos.lat)}`;
    document.getElementById('sat-eye-full-title').textContent = `SAT-EYE NADIR CAM • ${sat.name}`;
    document.getElementById('sat-eye-full-coords').textContent =
      `${formatLat(pos.lat)} • ${formatLon(pos.lon)} • ALT ${pos.altKm.toFixed(1)} km • ${pos.speedKmS.toFixed(2)} km/s`;

    const passKey = `${sat.id}|${state.observer.lat.toFixed(2)}|${state.observer.lon.toFixed(2)}`;
    if (forcePassUpdate || passKey !== lastPassCalcKey) {
      lastPassCalcKey = passKey;
      const passEl = document.getElementById('tel-next-pass');
      if (sat.category === 'geo') {
        passEl.textContent = 'Geostationary orbit — fixed longitude relative to Earth.';
      } else {
        const res = global.OrbitEngine.predictNextPass(sat, state.observer.lat, state.observer.lon, simDate);
        if (!res.found) {
          passEl.textContent = 'No >10° overhead pass in next 24h.';
        } else if (res.activeNow) {
          passEl.textContent = `OVERHEAD NOW • Max ${Math.round(res.maxElev)}° (${res.compass})`;
        } else {
          const mins = Math.max(1, Math.round((res.aos.getTime() - simDate.getTime()) / 60000));
          const hh = String(res.aos.getUTCHours()).padStart(2, '0');
          const mm = String(res.aos.getUTCMinutes()).padStart(2, '0');
          passEl.textContent = `In ${mins} min (${hh}:${mm} UTC) • Max ${Math.round(res.maxElev)}° ${res.compass}`;
        }
      }
    }
  }

  function initThreeScene() {
    const THREE = global.THREE;
    if (!THREE) return false;

    const canvas = document.getElementById('webgl-canvas');
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (e) {
      return false;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x020612, 1);

    mainScene = new THREE.Scene();
    mainCam = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 240);
    mainCam.position.set(0, 3.6, 8.8);

    satEyeCam = new THREE.PerspectiveCamera(58, 16 / 10, 0.02, 100);

    if (typeof THREE.OrbitControls === 'function') {
      controls = new THREE.OrbitControls(mainCam, canvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.07;
      controls.minDistance = EARTH_RADIUS * 1.24;
      controls.maxDistance = 36;
      controls.rotateSpeed = 0.72;
      controls.zoomSpeed = 0.9;
      controls.enablePan = false;
    }

    // Lighting
    mainScene.add(new THREE.AmbientLight(0x8bb4e6, 0.45));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
    dirLight.position.set(18, 6, 12);
    mainScene.add(dirLight);

    // Starfield
    const starCount = 3200;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 65 + Math.random() * 65;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const tint = Math.random();
      starCol[i * 3] = tint > 0.85 ? 1.0 : tint > 0.4 ? 0.88 : 0.75;
      starCol[i * 3 + 1] = tint > 0.85 ? 0.86 : 0.92;
      starCol[i * 3 + 2] = tint > 0.85 ? 0.72 : 1.0;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    const starMat = new THREE.PointsMaterial({ size: 0.28, vertexColors: true, transparent: true, opacity: 0.9 });
    mainScene.add(new THREE.Points(starGeo, starMat));

    // Procedural Earth Textures (instant boot!)
    const proc = global.EarthTextures.createProceduralTextures();
    const dayTex = new THREE.CanvasTexture(proc.dayCanvas);
    const nightTex = new THREE.CanvasTexture(proc.nightCanvas);
    const specTex = new THREE.CanvasTexture(proc.specCanvas);
    const cloudTex = new THREE.CanvasTexture(proc.cloudCanvas);

    // Custom Day/Night Terminator Shader Material for Earth
    earthMat = new THREE.ShaderMaterial({
      uniforms: {
        dayTexture: { value: dayTex },
        nightTexture: { value: nightTex },
        specTexture: { value: specTex },
        sunDir: { value: new THREE.Vector3(1, 0.2, 0.3).normalize() }
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D dayTexture;
        uniform sampler2D nightTexture;
        uniform sampler2D specTexture;
        uniform vec3 sunDir;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotl = dot(N, normalize(sunDir));
          float dayFactor = smoothstep(-0.16, 0.22, ndotl);
          float twilightBand = exp(-pow(ndotl * 6.5, 2.0));

          vec3 dayCol = texture2D(dayTexture, vUv).rgb;
          vec3 nightCol = texture2D(nightTexture, vUv).rgb;
          float specMask = texture2D(specTexture, vUv).r;

          // Day diffuse + soft twilight scattering
          vec3 litDay = dayCol * (0.22 + 0.92 * max(ndotl, 0.0));
          litDay += vec3(0.18, 0.34, 0.55) * twilightBand * 0.28;

          // Ocean specular sun glint
          vec3 H = normalize(normalize(sunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 36.0) * specMask * max(ndotl, 0.0);
          litDay += vec3(0.55, 0.78, 1.0) * spec * 0.48;

          // Night city lights + faint ambient Earthshine
          vec3 darkSide = nightCol * 1.45 + dayCol * 0.065;

          // Subtle atmospheric rim scattering
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 rimCol = vec3(0.22, 0.62, 0.98) * fresnel * (0.28 + 0.55 * dayFactor);

          vec3 finalCol = mix(darkSide, litDay, dayFactor) + rimCol;
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `
    });

    earthMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS, 72, 48), earthMat);
    mainScene.add(earthMesh);

    // 3D Cloud Layer
    const cloudMat = new THREE.MeshPhongMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS * 1.013, 64, 42), cloudMat);
    mainScene.add(cloudMesh);

    // Outer Rayleigh Atmospheric Glow Halo
    const atmoMat = new THREE.ShaderMaterial({
      uniforms: {
        sunDir: { value: new THREE.Vector3(1, 0.2, 0.3).normalize() }
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 sunDir;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          float intensity = pow(0.68 - dot(vNormal, V), 3.2);
          float dayWeight = smoothstep(-0.35, 0.5, dot(-vNormal, normalize(sunDir)));
          gl_FragColor = vec4(0.25, 0.68, 1.0, 1.0) * intensity * (0.35 + 0.65 * dayWeight) * 0.9;
        }
      `,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false
    });
    mainScene.add(new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS * 1.11, 54, 36), atmoMat));

    // Distant Sun glow marker
    const sunCanvas = document.createElement('canvas');
    sunCanvas.width = 128;
    sunCanvas.height = 128;
    const sg = sunCanvas.getContext('2d');
    const grad = sg.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,252,235,1)');
    grad.addColorStop(0.2, 'rgba(253,224,140,0.85)');
    grad.addColorStop(0.55, 'rgba(56,189,248,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sg.fillStyle = grad;
    sg.fillRect(0, 0, 128, 128);
    sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(sunCanvas), blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sunSprite.scale.set(7.5, 7.5, 1);
    mainScene.add(sunSprite);

    // Hot-swap in 2K NASA/Three.js Earth textures asynchronously
    global.EarthTextures.loadRemoteEarthTextures(THREE, (key, tex) => {
      if (key === 'day') earthMat.uniforms.dayTexture.value = tex;
      if (key === 'spec') earthMat.uniforms.specTexture.value = tex;
      if (key === 'clouds') {
        cloudMat.map = tex;
        cloudMat.opacity = 0.62;
        cloudMat.needsUpdate = true;
      }
    });

    // Satellite 3D Meshes + Passive Orbit Group
    const sharedMats = global.SpacecraftModels.createSharedMaterials(THREE);
    passiveOrbitGroup = new THREE.Group();
    mainScene.add(passiveOrbitGroup);

    state.satellites.forEach((sat) => {
      const mesh = global.SpacecraftModels.createSpacecraftMesh(THREE, sat, sharedMats);
      const halo = mesh.getObjectByName('selectionHalo');
      if (halo) halo.visible = sat.id === state.selectedSatId;
      mainScene.add(mesh);
      satMeshes.set(sat.id, mesh);
    });

    buildPassiveOrbits(THREE);

    // Selected Satellite Dynamic Orbit, Ground Track, Nadir Line & Footprint
    selectedOrbitLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88 })
    );
    selectedTrackLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.82 })
    );
    selectedNadirLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.72 })
    );
    selectedFootprintRing = new THREE.LineLoop(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 })
    );

    mainScene.add(selectedOrbitLine, selectedTrackLine, selectedNadirLine, selectedFootprintRing);

    setupRaycasting(THREE, canvas);
    return true;
  }

  function buildPassiveOrbits(THREE) {
    if (!passiveOrbitGroup) return;
    while (passiveOrbitGroup.children.length > 0) {
      const c = passiveOrbitGroup.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }

    const now = new Date(state.simTimeMs);
    const featured = state.satellites.filter(
      (s) => s.category === 'stations' || s.category === 'science' || s.category === 'weather'
    ).slice(0, 14);

    featured.forEach((sat) => {
      const pts = [];
      const periodMs = Math.min(sat.kep.periodMin, 1440) * 60000;
      const steps = 64;
      for (let i = 0; i <= steps; i++) {
        const t = new Date(now.getTime() + (i / steps) * periodMs);
        const pos = global.OrbitEngine.propagateSatellite(sat, t);
        const v = global.OrbitEngine.latLonAltToVec3(pos.lat, pos.lon, pos.altKm, EARTH_RADIUS, 'compressed');
        pts.push(new THREE.Vector3(v.x, v.y, v.z));
      }
      const colorHex = global.SpacecraftModels.CATEGORY_COLORS[sat.category] || 0x38bdf8;
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.16 })
      );
      passiveOrbitGroup.add(line);
    });
  }

  function updateSelectedOrbitAndTrack(simDate) {
    const THREE = global.THREE;
    const sat = state.satMap.get(state.selectedSatId);
    if (!sat || !THREE) return;

    const periodMs = Math.min(sat.kep.periodMin, 1440) * 60000;
    const steps = 96;
    const orbitPts = [];
    const trackPts = [];

    for (let i = 0; i <= steps; i++) {
      const t = new Date(simDate.getTime() - periodMs * 0.25 + (i / steps) * periodMs);
      const pos = global.OrbitEngine.propagateSatellite(sat, t);
      const v3 = global.OrbitEngine.latLonAltToVec3(pos.lat, pos.lon, pos.altKm, EARTH_RADIUS, 'compressed');
      orbitPts.push(new THREE.Vector3(v3.x, v3.y, v3.z));

      const g3 = global.OrbitEngine.latLonAltToVec3(pos.lat, pos.lon, 28, EARTH_RADIUS, 'true');
      trackPts.push(new THREE.Vector3(g3.x, g3.y, g3.z));
    }

    selectedOrbitLine.geometry.dispose();
    selectedOrbitLine.geometry = new THREE.BufferGeometry().setFromPoints(orbitPts);

    selectedTrackLine.geometry.dispose();
    selectedTrackLine.geometry = new THREE.BufferGeometry().setFromPoints(trackPts);
  }

  function updateSelectedNadirAndFootprint(satPos) {
    const THREE = global.THREE;
    if (!THREE) return;

    const satV = global.OrbitEngine.latLonAltToVec3(satPos.lat, satPos.lon, satPos.altKm, EARTH_RADIUS, 'compressed');
    const gndV = global.OrbitEngine.latLonAltToVec3(satPos.lat, satPos.lon, 15, EARTH_RADIUS, 'true');

    selectedNadirLine.geometry.dispose();
    selectedNadirLine.geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(satV.x, satV.y, satV.z),
      new THREE.Vector3(gndV.x, gndV.y, gndV.z)
    ]);

    // Build ground swath ring around nadir point
    const swathKm = global.OrbitEngine.computeGroundSwathKm(satPos.altKm);
    const angularRad = Math.min(1.15, swathKm / global.OrbitEngine.EARTH_RADIUS_KM);
    const normal = new THREE.Vector3(gndV.x, gndV.y, gndV.z).normalize();
    const refUp = Math.abs(normal.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const tangent1 = new THREE.Vector3().crossVectors(normal, refUp).normalize();
    const tangent2 = new THREE.Vector3().crossVectors(normal, tangent1).normalize();

    const ringPts = [];
    const ringRadius = Math.sin(angularRad) * EARTH_RADIUS * 1.006;
    const ringHeight = Math.cos(angularRad) * EARTH_RADIUS * 1.006;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const pt = new THREE.Vector3()
        .addScaledVector(normal, ringHeight)
        .addScaledVector(tangent1, Math.cos(a) * ringRadius)
        .addScaledVector(tangent2, Math.sin(a) * ringRadius);
      ringPts.push(pt);
    }

    selectedFootprintRing.geometry.dispose();
    selectedFootprintRing.geometry = new THREE.BufferGeometry().setFromPoints(ringPts);
  }

  function setupRaycasting(THREE, canvas) {
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    canvas.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
    });

    canvas.addEventListener('pointerup', (e) => {
      if (state.viewMode !== 'globe') return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 7) return;

      const rect = canvas.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, mainCam);
      const targets = [];
      satMeshes.forEach((mesh) => {
        if (mesh.visible) targets.push(mesh);
      });

      const hits = raycaster.intersectObjects(targets, true);
      if (hits.length > 0) {
        let obj = hits[0].object;
        while (obj && !obj.userData.satId) obj = obj.parent;
        if (obj && obj.userData.satId) {
          selectSatellite(obj.userData.satId, false);
        }
      }
    });
  }

  function update3DLabels() {
    const layer = document.getElementById('sat-labels-layer');
    if (!layer || !mainCam) return;
    if (!state.showLabels || state.viewMode !== 'globe') {
      layer.innerHTML = '';
      return;
    }

    const THREE = global.THREE;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const camPos = mainCam.position;

    const labelIds = new Set([state.selectedSatId, '25544', '48274', '20580']);
    const existingNodes = new Map();
    layer.querySelectorAll('.sat-3d-label').forEach((n) => existingNodes.set(n.dataset.satId, n));

    const keep = new Set();
    state.satellites.forEach((sat) => {
      const mesh = satMeshes.get(sat.id);
      if (!mesh || !mesh.visible) return;
      if (!labelIds.has(sat.id) && sat.category !== 'stations') return;

      const p = mesh.position;
      // Occlusion test against Earth sphere
      const toSat = p.clone().sub(camPos);
      const dist = toSat.length();
      const dir = toSat.clone().divideScalar(dist);
      const proj = -camPos.dot(dir);
      let occluded = false;
      if (proj > 0 && proj < dist) {
        const closestSq = camPos.lengthSq() - proj * proj;
        if (closestSq < EARTH_RADIUS * EARTH_RADIUS * 0.96) {
          occluded = true;
        }
      }

      const ndc = p.clone().project(mainCam);
      if (occluded || ndc.z > 1 || ndc.x < -1 || ndc.x > 1 || ndc.y < -1 || ndc.y > 1) return;

      const x = (ndc.x * 0.5 + 0.5) * w;
      const y = (-ndc.y * 0.5 + 0.5) * h;

      keep.add(sat.id);
      let node = existingNodes.get(sat.id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'sat-3d-label';
        node.dataset.satId = sat.id;
        node.textContent = sat.name;
        node.addEventListener('click', () => selectSatellite(sat.id, true));
        layer.appendChild(node);
      }
      node.classList.toggle('selected', sat.id === state.selectedSatId);
      node.style.left = `${x.toFixed(1)}px`;
      node.style.top = `${y.toFixed(1)}px`;
    });

    existingNodes.forEach((node, id) => {
      if (!keep.has(id)) node.remove();
    });
  }

  function renderFallback2D(simDate) {
    const cvs = document.getElementById('fallback-2d-canvas');
    if (!cvs) return;
    if (cvs.width !== window.innerWidth || cvs.height !== window.innerHeight) {
      cvs.width = window.innerWidth;
      cvs.height = window.innerHeight;
    }

    const ctx = cvs.getContext('2d');
    const w = cvs.width;
    const h = cvs.height;
    ctx.fillStyle = '#03060f';
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) * 0.31;

    const glow = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.2);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0a2b56';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.4)';
    ctx.stroke();

    state.satellites.forEach((sat) => {
      const pos = global.OrbitEngine.propagateSatellite(sat, simDate);
      const latR = (pos.lat * Math.PI) / 180;
      const lonR = (pos.lon * Math.PI) / 180;
      const scale = r * (1 + Math.min(0.45, pos.altKm / 12000));
      const sx = cx + Math.sin(lonR) * Math.cos(latR) * scale;
      const sy = cy - Math.sin(latR) * scale;
      const front = Math.cos(lonR) * Math.cos(latR) >= -0.15;
      if (!front) return;

      const isSel = sat.id === state.selectedSatId;
      ctx.fillStyle = isSel ? '#38bdf8' : 'rgba(226, 232, 240, 0.8)';
      ctx.beginPath();
      ctx.arc(sx, sy, isSel ? 5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
      if (isSel) {
        ctx.font = '600 11px monospace';
        ctx.fillText(sat.name, sx + 8, sy + 4);
      }
    });
  }

  function animate(nowMs) {
    requestAnimationFrame(animate);

    const dtMs = Math.min(100, nowMs - state.lastFrameMs);
    state.lastFrameMs = nowMs;
    state.simTimeMs += dtMs * state.timeWarp;
    const simDate = new Date(state.simTimeMs);

    document.getElementById('utc-clock').textContent = formatUtcTime(simDate);

    if (!state.hasWebGL) {
      renderFallback2D(simDate);
      if (nowMs - lastUiUpdateMs > 250) {
        lastUiUpdateMs = nowMs;
        updateTelemetryUI(simDate, false);
      }
      return;
    }

    const THREE = global.THREE;
    const solarSub = global.OrbitEngine.getSolarSubpoint(simDate);
    const sunV = global.OrbitEngine.latLonAltToVec3(solarSub.lat, solarSub.lon, 0, 1, 'true');
    const sunDir = new THREE.Vector3(sunV.x, sunV.y, sunV.z).normalize();

    if (earthMat) earthMat.uniforms.sunDir.value.copy(sunDir);
    if (sunSprite) sunSprite.position.copy(sunDir).multiplyScalar(42);
    if (cloudMesh) {
      cloudMesh.visible = state.showClouds;
      cloudMesh.rotation.y += dtMs * 0.000018;
    }

    if (passiveOrbitGroup) passiveOrbitGroup.visible = state.showOrbits;
    if (selectedOrbitLine) selectedOrbitLine.visible = state.showOrbits;
    if (selectedTrackLine) selectedTrackLine.visible = state.showTrack;
    if (selectedNadirLine) selectedNadirLine.visible = state.showTrack;
    if (selectedFootprintRing) selectedFootprintRing.visible = state.showTrack;

    let selectedPos = null;
    let selectedVec = null;
    const q = state.searchQuery.toLowerCase();

    state.satellites.forEach((sat) => {
      const mesh = satMeshes.get(sat.id);
      if (!mesh) return;

      const visible =
        (state.filterCategory === 'all' || sat.category === state.filterCategory) &&
        (!q || sat.name.toLowerCase().includes(q) || sat.id.includes(q));
      mesh.visible = visible || sat.id === state.selectedSatId;

      const pos = global.OrbitEngine.propagateSatellite(sat, simDate);
      const v = global.OrbitEngine.latLonAltToVec3(pos.lat, pos.lon, pos.altKm, EARTH_RADIUS, 'compressed');
      mesh.position.set(v.x, v.y, v.z);
      mesh.lookAt(0, 0, 0);

      const halo = mesh.getObjectByName('selectionHalo');
      if (halo && halo.visible) {
        halo.rotation.z += dtMs * 0.002;
      }

      if (sat.id === state.selectedSatId) {
        selectedPos = pos;
        selectedVec = mesh.position.clone();
      }
    });

    if (selectedPos && selectedVec) {
      updateSelectedNadirAndFootprint(selectedPos);

      // Recompute full selected orbital arc every 1.2s or on sat switch
      if (lastTrackSatId !== state.selectedSatId || Math.abs(nowMs - lastTrackUpdateMs) > 1200) {
        lastTrackSatId = state.selectedSatId;
        lastTrackUpdateMs = nowMs;
        updateSelectedOrbitAndTrack(simDate);
      }

      // Camera follow mode
      if (state.followSelected && state.viewMode === 'globe' && controls) {
        const len = selectedVec.length();
        const camDist = Math.max(mainCam.position.length(), EARTH_RADIUS * 1.9);
        const desired = selectedVec.clone().divideScalar(len).multiplyScalar(camDist);
        mainCam.position.lerp(desired, 0.045);
      }

      // Position Sat-Eye Nadir Camera looking slightly ahead along orbit toward Earth
      const futureDate = new Date(simDate.getTime() + 45000);
      const satObj = state.satMap.get(state.selectedSatId);
      const futurePos = global.OrbitEngine.propagateSatellite(satObj, futureDate);
      const futureVec = global.OrbitEngine.latLonAltToVec3(futurePos.lat, futurePos.lon, 0, EARTH_RADIUS, 'true');
      const nadirSurface = global.OrbitEngine.latLonAltToVec3(selectedPos.lat, selectedPos.lon, 0, EARTH_RADIUS, 'true');
      const lookTarget = new THREE.Vector3(nadirSurface.x, nadirSurface.y, nadirSurface.z)
        .lerp(new THREE.Vector3(futureVec.x, futureVec.y, futureVec.z), 0.35);

      satEyeCam.position.copy(selectedVec).multiplyScalar(0.992);
      satEyeCam.lookAt(lookTarget);
    }

    if (controls) controls.update();

    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);

    if (state.viewMode === 'sateye') {
      satEyeCam.aspect = w / h;
      satEyeCam.updateProjectionMatrix();
      renderer.render(mainScene, satEyeCam);
    } else {
      mainCam.aspect = w / h;
      mainCam.updateProjectionMatrix();
      renderer.render(mainScene, mainCam);

      // Render Live 3D Sat-Eye PiP inside bottom-right glass frame
      const pipSpacer = document.getElementById('pip-viewport-spacer');
      const pipWrap = document.getElementById('sat-eye-pip');
      if (state.viewMode === 'globe' && state.showPip && pipSpacer && pipWrap && !pipWrap.classList.contains('hidden')) {
        const rect = pipSpacer.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) {
          const glY = h - rect.bottom;
          renderer.setScissorTest(true);
          renderer.setViewport(rect.left, glY, rect.width, rect.height);
          renderer.setScissor(rect.left, glY, rect.width, rect.height);
          satEyeCam.aspect = rect.width / rect.height;
          satEyeCam.updateProjectionMatrix();
          renderer.render(mainScene, satEyeCam);
          renderer.setScissorTest(false);
        }
      }
    }

    if (nowMs - lastUiUpdateMs > 250) {
      lastUiUpdateMs = nowMs;
      updateTelemetryUI(simDate, false);
      update3DLabels();
    }
  }

  function switchViewMode(view) {
    state.viewMode = view;
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      const active = btn.dataset.view === view;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    document.getElementById('globe-hud')?.classList.toggle('hidden', view !== 'globe' && view !== 'sateye');
    document.getElementById('catalog-drawer')?.classList.toggle('hidden', view === 'sateye');
    document.getElementById('telemetry-card')?.classList.toggle('hidden', view === 'sateye');
    document.getElementById('sat-eye-pip')?.classList.toggle('hidden', view !== 'globe' || !state.showPip);
    document.getElementById('sat-eye-fullscreen-hud')?.classList.toggle('hidden', view !== 'sateye');
    document.getElementById('images-view')?.classList.toggle('hidden', view !== 'images');
    document.getElementById('videos-view')?.classList.toggle('hidden', view !== 'videos');
    document.getElementById('sat-labels-layer')?.classList.toggle('hidden', view !== 'globe');
  }

  async function pollLiveIss() {
    try {
      const data = await global.LiveFeeds.fetchLiveIssTelemetry();
      const iss = state.satMap.get('25544');
      if (iss && data && typeof data.latitude === 'number') {
        state.liveIssData = data;
        iss.liveOverride = { ...data, fetchedAt: Date.now() };
        setApiStatus(true, 'LIVE API');
      }
    } catch (e) {
      setApiStatus(false, 'SEED SIM');
    }
  }

  async function refreshAllLiveTles() {
    showToast('Syncing live CelesTrak orbital TLEs...');
    const targets = [
      ['stations', 'stations', 10],
      ['science', 'science', 12],
      ['weather', 'weather', 14]
    ];

    let updated = 0;
    for (const [grp, cat, limit] of targets) {
      try {
        const list = await global.LiveFeeds.refreshCelesTrakGroup(grp, cat, limit);
        list.forEach((entry) => {
          const rec = global.OrbitEngine.createSatelliteRecord(entry);
          state.satMap.set(rec.id, rec);
        });
        updated += list.length;
      } catch (e) {
        // Ignore individual timeouts
      }
    }

    if (updated > 0) {
      state.satellites = Array.from(state.satMap.values());
      renderSatelliteCatalog();
      if (global.THREE) buildPassiveOrbits(global.THREE);
      setApiStatus(true, 'LIVE API');
      showToast(`Updated ${updated} live satellite TLEs from CelesTrak.`);
    } else {
      showToast('CelesTrak busy — continuing with verified SGP4 seed.');
    }
  }

  function bindUI() {
    // View mode tabs
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchViewMode(btn.dataset.view));
    });

    // Mobile default collapsed drawers
    if (window.innerWidth <= 960) {
      document.getElementById('catalog-drawer')?.classList.add('collapsed');
      document.getElementById('telemetry-card')?.classList.add('collapsed');
    }

    const catDrawer = document.getElementById('catalog-drawer');
    const telCard = document.getElementById('telemetry-card');

    document.getElementById('toggle-catalog-btn')?.addEventListener('click', () => {
      catDrawer?.classList.toggle('collapsed');
      if (!catDrawer?.classList.contains('collapsed') && window.innerWidth <= 960) {
        telCard?.classList.add('collapsed');
      }
    });

    document.getElementById('close-catalog-btn')?.addEventListener('click', () => {
      catDrawer?.classList.add('collapsed');
    });

    document.getElementById('toggle-telemetry-btn')?.addEventListener('click', () => {
      telCard?.classList.toggle('collapsed');
      if (!telCard?.classList.contains('collapsed') && window.innerWidth <= 960) {
        catDrawer?.classList.add('collapsed');
      }
    });

    document.getElementById('close-telemetry-btn')?.addEventListener('click', () => {
      telCard?.classList.add('collapsed');
    });

    // Search & Category filter
    document.getElementById('sat-search')?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderSatelliteCatalog();
    });

    document.querySelectorAll('#category-filters .filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#category-filters .filter-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.filterCategory = btn.dataset.cat;
        renderSatelliteCatalog();
      });
    });

    document.getElementById('refresh-tle-btn')?.addEventListener('click', refreshAllLiveTles);

    // Observer Location Selector
    document.getElementById('observer-select')?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val === 'gps') {
        if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              state.observer = { lat: pos.coords.latitude, lon: pos.coords.longitude };
              updateTelemetryUI(new Date(state.simTimeMs), true);
              showToast('Pass predictor updated to device GPS coordinates.');
            },
            () => {
              showToast('Location permission unavailable — keeping city coordinates.');
            }
          );
        }
      } else {
        const [lat, lon] = val.split(',').map(Number);
        state.observer = { lat, lon };
        updateTelemetryUI(new Date(state.simTimeMs), true);
      }
    });

    // Follow / Sat-Eye POV
    const followBtn = document.getElementById('btn-follow-sat');
    followBtn?.addEventListener('click', () => {
      state.followSelected = !state.followSelected;
      followBtn.classList.toggle('active', state.followSelected);
      followBtn.textContent = state.followSelected ? '🎯 Following' : '🎯 Lock Camera';
    });

    document.getElementById('btn-open-sateye')?.addEventListener('click', () => switchViewMode('sateye'));
    document.getElementById('sat-eye-pip')?.addEventListener('click', () => switchViewMode('sateye'));

    // Time Warp
    document.querySelectorAll('.warp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.warp-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.timeWarp = parseFloat(btn.dataset.warp) || 0;
      });
    });

    document.getElementById('btn-sync-now')?.addEventListener('click', () => {
      state.simTimeMs = Date.now();
      state.timeWarp = 1;
      document.querySelectorAll('.warp-btn').forEach((b) => b.classList.toggle('active', b.dataset.warp === '1'));
      lastTrackSatId = null;
      showToast('Synchronized to live UTC time.');
    });

    // Layer toggles
    document.getElementById('toggle-orbits-btn')?.addEventListener('click', (e) => {
      state.showOrbits = !state.showOrbits;
      e.currentTarget.classList.toggle('active', state.showOrbits);
    });
    document.getElementById('toggle-tracks-btn')?.addEventListener('click', (e) => {
      state.showTrack = !state.showTrack;
      e.currentTarget.classList.toggle('active', state.showTrack);
    });
    document.getElementById('toggle-clouds-btn')?.addEventListener('click', (e) => {
      state.showClouds = !state.showClouds;
      e.currentTarget.classList.toggle('active', state.showClouds);
    });
    document.getElementById('toggle-labels-btn')?.addEventListener('click', (e) => {
      state.showLabels = !state.showLabels;
      e.currentTarget.classList.toggle('active', state.showLabels);
    });
    document.getElementById('toggle-pip-btn')?.addEventListener('click', (e) => {
      state.showPip = !state.showPip;
      e.currentTarget.classList.toggle('active', state.showPip);
      document.getElementById('sat-eye-pip')?.classList.toggle('hidden', !state.showPip || state.viewMode !== 'globe');
    });
    document.getElementById('reset-cam-btn')?.addEventListener('click', () => {
      state.followSelected = false;
      if (followBtn) {
        followBtn.classList.remove('active');
        followBtn.textContent = '🎯 Lock Camera';
      }
      if (mainCam && controls) {
        mainCam.position.set(0, 3.6, 8.8);
        controls.target.set(0, 0, 0);
        controls.update();
      }
      switchViewMode('globe');
    });

    // Lightbox close
    document.getElementById('lightbox-close')?.addEventListener('click', closeLightbox);
    document.getElementById('lightbox-backdrop')?.addEventListener('click', closeLightbox);

    window.addEventListener('resize', () => {
      if (state.hasWebGL && renderer) {
        renderer.setSize(window.innerWidth, window.innerHeight);
      }
    });
  }

  function boot() {
    loadInitialSatellites();
    renderSatelliteCatalog();

    state.hasWebGL = initThreeScene();
    if (!state.hasWebGL) {
      document.getElementById('webgl-canvas')?.classList.add('hidden');
      document.getElementById('fallback-2d-canvas')?.classList.remove('hidden');
      showToast('Using 2D orbital projection fallback');
    }

    bindUI();
    selectSatellite(state.selectedSatId, true);

    mediaController = new global.LiveFeeds.LiveMediaController({
      onOpenLightbox: openLightbox,
      onToast: showToast
    });
    mediaController.init();

    // Live ISS API check + periodic polling
    pollLiveIss();
    setInterval(pollLiveIss, 8000);

    requestAnimationFrame(animate);
  }

  document.addEventListener('DOMContentLoaded', boot);
})(window);
