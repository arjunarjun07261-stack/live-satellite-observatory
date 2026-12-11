// Procedural 3D Three.js spacecraft models with shared materials for high FPS
(function (global) {
  const CATEGORY_COLORS = {
    stations: 0x38bdf8,
    weather: 0x34d399,
    science: 0xa78bfa,
    gps: 0xfbbf24,
    starlink: 0xe2e8f0,
    geo: 0xf472b6
  };

  function createSharedMaterials(THREE) {
    return {
      solar: new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        emissive: 0x0f275c,
        emissiveIntensity: 0.45,
        metalness: 0.72,
        roughness: 0.28,
        side: THREE.DoubleSide
      }),
      gold: new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0x451a03,
        emissiveIntensity: 0.25,
        metalness: 0.88,
        roughness: 0.25
      }),
      hull: new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.65,
        roughness: 0.35
      }),
      darkHull: new THREE.MeshStandardMaterial({
        color: 0x475569,
        metalness: 0.7,
        roughness: 0.4
      })
    };
  }

  function buildISSModel(THREE, mats) {
    const group = new THREE.Group();

    // Integrated truss structure
    const truss = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.014, 0.014), mats.hull);
    group.add(truss);

    // Pressurized modules spine
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.11, 10), mats.hull);
    spine.rotation.x = Math.PI / 2;
    group.add(spine);

    // Cross lab modules
    const crossMod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.055, 8), mats.darkHull);
    crossMod.rotation.z = Math.PI / 2;
    crossMod.position.z = 0.02;
    group.add(crossMod);

    // 4 Pairs of Solar Array Wings
    const wingOffsets = [-0.078, -0.055, 0.055, 0.078];
    wingOffsets.forEach((xPos) => {
      const wingTop = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.003, 0.068), mats.solar);
      wingTop.position.set(xPos, 0, 0.044);
      const wingBot = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.003, 0.068), mats.solar);
      wingBot.position.set(xPos, 0, -0.044);
      group.add(wingTop, wingBot);
    });

    // Thermal radiators
    [-0.026, 0.026].forEach((xPos) => {
      const rad = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.036, 0.002), mats.hull);
      rad.position.set(xPos, 0.02, -0.01);
      group.add(rad);
    });

    return group;
  }

  function buildScienceModel(THREE, mats) {
    const group = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.075, 12), mats.hull);
    tube.rotation.x = Math.PI / 2;
    group.add(tube);

    const aperture = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 12), mats.gold);
    aperture.rotation.x = Math.PI / 2;
    aperture.position.z = 0.038;
    group.add(aperture);

    [-0.048, 0.048].forEach((xPos) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.003, 0.022), mats.solar);
      panel.position.set(xPos, 0, 0);
      group.add(panel);
    });
    return group;
  }

  function buildWeatherGeoModel(THREE, mats) {
    const group = new THREE.Group();
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.036), mats.gold);
    group.add(bus);

    const dish = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.014, 12, 1, true), mats.hull);
    dish.position.set(0, -0.024, 0);
    dish.rotation.x = Math.PI;
    group.add(dish);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.003, 0.026), mats.solar);
    wing.position.set(0.06, 0, 0);
    group.add(wing);

    return group;
  }

  function buildGenericSatModel(THREE, mats) {
    const group = new THREE.Group();
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.016, 0.026), mats.gold);
    group.add(bus);

    const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.002, 0.018), mats.solar);
    wingL.position.set(-0.04, 0, 0);
    const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.002, 0.018), mats.solar);
    wingR.position.set(0.04, 0, 0);
    group.add(wingL, wingR);

    return group;
  }

  function createSpacecraftMesh(THREE, sat, mats) {
    const root = new THREE.Group();
    const upper = sat.name.toUpperCase();
    let craft;

    if (upper.includes('ISS') || upper.includes('ZARYA') || upper.includes('CSS') || upper.includes('TIANHE')) {
      craft = buildISSModel(THREE, mats);
      craft.scale.setScalar(1.35);
    } else if (sat.category === 'science') {
      craft = buildScienceModel(THREE, mats);
      craft.scale.setScalar(1.1);
    } else if (sat.category === 'weather' || sat.category === 'geo') {
      craft = buildWeatherGeoModel(THREE, mats);
    } else {
      craft = buildGenericSatModel(THREE, mats);
      if (sat.category === 'starlink') craft.scale.setScalar(0.75);
    }
    root.add(craft);

    const colorHex = CATEGORY_COLORS[sat.category] || 0x38bdf8;
    const beaconMat = new THREE.MeshBasicMaterial({ color: colorHex });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), beaconMat);
    root.add(beacon);

    // Selection halo ring (visible only when selected)
    const haloGeo = new THREE.RingGeometry(0.09, 0.115, 24);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.visible = false;
    halo.name = 'selectionHalo';
    root.add(halo);

    root.userData = {
      satId: sat.id,
      beacon,
      halo,
      colorHex
    };

    return root;
  }

  global.SpacecraftModels = {
    CATEGORY_COLORS,
    createSharedMaterials,
    createSpacecraftMesh
  };
})(window);
