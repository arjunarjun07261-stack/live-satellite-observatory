// Procedural Earth texture generator + asynchronous 2K NASA/Three.js texture loader
(function (global) {
  const CONTINENTS = [
    // North America
    {
      color: '#2d5a3c',
      accent: '#7c6f4b',
      pts: [
        [-168, 65], [-160, 71], [-135, 70], [-110, 74], [-85, 72], [-64, 62],
        [-55, 51], [-66, 44], [-75, 36], [-81, 25], [-88, 21], [-83, 10],
        [-78, 8], [-86, 12], [-96, 16], [-105, 20], [-112, 28], [-118, 33],
        [-124, 42], [-130, 54], [-148, 60], [-162, 56]
      ]
    },
    // Greenland
    {
      color: '#dbeafe',
      accent: '#cbd5e1',
      pts: [
        [-52, 60], [-44, 60], [-22, 71], [-18, 81], [-45, 83], [-68, 77], [-55, 68]
      ]
    },
    // South America
    {
      color: '#25603b',
      accent: '#6a623f',
      pts: [
        [-78, 9], [-71, 12], [-61, 10], [-50, 1], [-35, -6], [-39, -18],
        [-48, -28], [-58, -38], [-66, -48], [-68, -55], [-74, -52], [-72, -38],
        [-71, -18], [-81, -5]
      ]
    },
    // Africa
    {
      color: '#8a7347',
      accent: '#2f633e',
      pts: [
        [-17, 15], [-13, 28], [-6, 36], [10, 37], [25, 32], [33, 31],
        [43, 12], [51, 12], [41, -1], [40, -15], [33, -27], [20, -35],
        [15, -26], [12, -12], [9, 4], [2, 6], [-8, 5], [-16, 11]
      ]
    },
    // Madagascar
    {
      color: '#3c6e47',
      accent: '#7a6f47',
      pts: [[44, -25], [47, -25], [50, -15], [49, -12], [44, -18]]
    },
    // Europe
    {
      color: '#346342',
      accent: '#4f7348',
      pts: [
        [-9, 37], [-9, 43], [-2, 43], [-5, 48], [2, 51], [8, 55],
        [6, 61], [18, 70], [32, 70], [42, 66], [42, 50], [36, 45],
        [27, 41], [23, 37], [15, 38], [12, 43], [4, 43], [-4, 36]
      ]
    },
    // UK & Ireland
    {
      color: '#3a6b46',
      accent: '#4d7c55',
      pts: [[-6, 50], [1, 51], [-2, 58], [-6, 57], [-10, 53]]
    },
    // Asia & Middle East
    {
      color: '#5a6f43',
      accent: '#8f774d',
      pts: [
        [28, 41], [40, 42], [46, 44], [52, 55], [60, 68], [85, 74],
        [125, 73], [168, 67], [174, 63], [160, 54], [142, 52], [132, 42],
        [124, 35], [121, 24], [110, 20], [105, 10], [100, 14], [97, 16],
        [91, 22], [85, 19], [79, 9], [73, 19], [67, 24], [56, 26],
        [44, 13], [35, 29], [34, 36]
      ]
    },
    // Japan
    {
      color: '#3c6e46',
      accent: '#597a4f',
      pts: [[130, 32], [136, 34], [141, 38], [145, 44], [140, 42], [136, 37]]
    },
    // Indonesia / Borneo / Sumatra
    {
      color: '#255e37',
      accent: '#2f6c41',
      pts: [[96, 5], [105, -6], [118, -8], [117, 4], [109, 2]]
    },
    // Australia
    {
      color: '#9c683d',
      accent: '#4f6d3c',
      pts: [
        [114, -22], [122, -17], [131, -12], [137, -14], [143, -11],
        [153, -26], [150, -37], [138, -36], [128, -32], [115, -34]
      ]
    },
    // Antarctica
    {
      color: '#e2e8f0',
      accent: '#cbd5e1',
      pts: [
        [-180, -72], [-120, -73], [-62, -64], [-40, -74], [20, -70],
        [75, -68], [135, -67], [175, -72], [180, -90], [-180, -90]
      ]
    }
  ];

  // Major world metropolitan hubs [lon, lat, radius] for realistic night lights
  const CITY_HUBS = [
    [-74, 40.7, 14], [-87.6, 41.8, 10], [-118.2, 34.0, 11], [-122.4, 37.7, 8],
    [-80.2, 25.7, 8], [-99.1, 19.4, 11], [-46.6, -23.5, 11], [-58.4, -34.6, 9],
    [-0.1, 51.5, 13], [2.3, 48.8, 12], [13.4, 52.5, 10], [12.5, 41.9, 9],
    [-3.7, 40.4, 8], [37.6, 55.7, 11], [29.0, 41.0, 9], [31.2, 30.0, 12],
    [3.4, 6.5, 8], [28.0, -26.2, 8], [55.3, 25.2, 9], [46.7, 24.7, 8],
    [77.2, 28.6, 14], [72.8, 19.0, 12], [77.6, 12.9, 10], [88.3, 22.5, 11],
    [67.0, 24.8, 9], [90.4, 23.8, 9], [100.5, 13.7, 10], [106.8, -6.2, 10],
    [103.8, 1.3, 9], [116.4, 39.9, 14], [121.4, 31.2, 14], [113.2, 23.1, 13],
    [126.9, 37.5, 11], [139.7, 35.7, 14], [135.5, 34.7, 10], [151.2, -33.8, 7]
  ];

  function lonToX(lon, w) {
    return ((lon + 180) / 360) * w;
  }

  function latToY(lat, h) {
    return ((90 - lat) / 180) * h;
  }

  function hash2(x, y) {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  }

  function valueNoise(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi);
    const b = hash2(xi + 1, yi);
    const c = hash2(xi, yi + 1);
    const d = hash2(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  function fbm(x, y, octaves) {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    for (let i = 0; i < octaves; i++) {
      val += amp * valueNoise(x * freq, y * freq);
      freq *= 2.02;
      amp *= 0.5;
    }
    return val;
  }

  function drawPolygon(ctx, pts, w, h) {
    ctx.beginPath();
    pts.forEach(([lon, lat], idx) => {
      const x = lonToX(lon, w);
      const y = latToY(lat, h);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }

  function createProceduralTextures() {
    const w = 1024;
    const h = 512;

    // 1. Day & Specular canvases
    const dayCanvas = document.createElement('canvas');
    dayCanvas.width = w;
    dayCanvas.height = h;
    const dctx = dayCanvas.getContext('2d');

    const specCanvas = document.createElement('canvas');
    specCanvas.width = w;
    specCanvas.height = h;
    const sctx = specCanvas.getContext('2d');

    // Deep ocean gradient
    const oceanGrad = dctx.createLinearGradient(0, 0, 0, h);
    oceanGrad.addColorStop(0, '#0d2c4c');
    oceanGrad.addColorStop(0.18, '#08264c');
    oceanGrad.addColorStop(0.5, '#0b3668');
    oceanGrad.addColorStop(0.82, '#08264c');
    oceanGrad.addColorStop(1, '#102e4e');
    dctx.fillStyle = oceanGrad;
    dctx.fillRect(0, 0, w, h);

    sctx.fillStyle = '#4f7ea8';
    sctx.fillRect(0, 0, w, h);

    // Subtle ocean bathymetry ridges
    for (let i = 0; i < 60; i++) {
      const rx = hash2(i, 3) * w;
      const ry = hash2(i, 9) * h;
      const rad = 35 + hash2(i, 15) * 90;
      const rg = dctx.createRadialGradient(rx, ry, 2, rx, ry, rad);
      rg.addColorStop(0, 'rgba(30, 96, 155, 0.22)');
      rg.addColorStop(1, 'rgba(11, 54, 104, 0)');
      dctx.fillStyle = rg;
      dctx.beginPath();
      dctx.arc(rx, ry, rad, 0, Math.PI * 2);
      dctx.fill();
    }

    // Coastal continental shelf + landmasses
    CONTINENTS.forEach((cont, idx) => {
      // Continental shelf halo
      dctx.save();
      drawPolygon(dctx, cont.pts, w, h);
      dctx.lineJoin = 'round';
      dctx.lineWidth = 10;
      dctx.strokeStyle = 'rgba(20, 118, 158, 0.45)';
      dctx.stroke();

      const grad = dctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, cont.color);
      grad.addColorStop(1, cont.accent);
      dctx.fillStyle = grad;
      dctx.fill();
      dctx.lineWidth = 1.5;
      dctx.strokeStyle = 'rgba(186, 230, 253, 0.22)';
      dctx.stroke();
      dctx.restore();

      // Matte land in specular mask
      sctx.save();
      drawPolygon(sctx, cont.pts, w, h);
      sctx.fillStyle = '#090909';
      sctx.fill();
      sctx.restore();
    });

    // Subtle terrain speckles on land
    for (let i = 0; i < 900; i++) {
      const px = hash2(i, 41) * w;
      const py = hash2(i, 73) * h;
      const sample = sctx.getImageData(Math.floor(px), Math.floor(py), 1, 1).data[0];
      if (sample < 30) {
        dctx.fillStyle = hash2(i, 99) > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
        dctx.fillRect(px, py, 3, 2);
      }
    }

    // 2. Night city lights canvas
    const nightCanvas = document.createElement('canvas');
    nightCanvas.width = w;
    nightCanvas.height = h;
    const nctx = nightCanvas.getContext('2d');
    nctx.fillStyle = '#02040a';
    nctx.fillRect(0, 0, w, h);

    // Subtle faint night landmass silhouettes
    CONTINENTS.forEach((cont) => {
      drawPolygon(nctx, cont.pts, w, h);
      nctx.fillStyle = 'rgba(10, 18, 36, 0.7)';
      nctx.fill();
    });

    CITY_HUBS.forEach(([lon, lat, r], idx) => {
      const cx = lonToX(lon, w);
      const cy = latToY(lat, h);
      const g = nctx.createRadialGradient(cx, cy, 0.5, cx, cy, r * 1.4);
      g.addColorStop(0, 'rgba(255, 224, 145, 0.95)');
      g.addColorStop(0.35, 'rgba(251, 176, 64, 0.45)');
      g.addColorStop(1, 'rgba(251, 146, 60, 0)');
      nctx.fillStyle = g;
      nctx.beginPath();
      nctx.arc(cx, cy, r * 1.4, 0, Math.PI * 2);
      nctx.fill();

      // Surrounding satellite towns
      for (let k = 0; k < 14; k++) {
        const ang = hash2(idx * 17 + k, 11) * Math.PI * 2;
        const dist = hash2(idx * 17 + k, 23) * r * 1.8;
        const tx = cx + Math.cos(ang) * dist;
        const ty = cy + Math.sin(ang) * dist * 0.75;
        nctx.fillStyle = 'rgba(253, 224, 140, 0.75)';
        nctx.fillRect(tx, ty, 1.5, 1.5);
      }
    });

    // 3. Clouds canvas (alpha-mapped swirling atmosphere)
    const cw = 512;
    const ch = 256;
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = cw;
    cloudCanvas.height = ch;
    const cctx = cloudCanvas.getContext('2d');
    const imgData = cctx.createImageData(cw, ch);
    for (let y = 0; y < ch; y++) {
      const latFactor = Math.sin((y / ch) * Math.PI);
      for (let x = 0; x < cw; x++) {
        const nx = (x / cw) * 7.5;
        const ny = (y / ch) * 3.8;
        // Seamless horizontal blend approximation
        const swirl = fbm(nx + Math.sin((y / ch) * 8) * 0.45, ny, 4);
        const alpha = Math.max(0, Math.min(255, (swirl - 0.46) * 620 * (0.45 + 0.55 * latFactor)));
        const idx = (y * cw + x) * 4;
        imgData.data[idx] = 242;
        imgData.data[idx + 1] = 248;
        imgData.data[idx + 2] = 255;
        imgData.data[idx + 3] = alpha;
      }
    }
    cctx.putImageData(imgData, 0, 0);

    return {
      dayCanvas,
      nightCanvas,
      specCanvas,
      cloudCanvas
    };
  }

  function loadRemoteEarthTextures(THREE, onUpdate) {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');

    const base = 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/';
    const urls = {
      day: base + 'earth_atmos_2048.jpg',
      spec: base + 'earth_specular_2048.jpg',
      clouds: base + 'earth_clouds_1024.png'
    };

    Object.entries(urls).forEach(([key, url]) => {
      loader.load(
        url,
        (tex) => {
          if (key === 'day') {
            tex.encoding = THREE.sRGBEncoding || THREE.LinearEncoding;
          }
          tex.anisotropy = 4;
          onUpdate(key, tex);
        },
        undefined,
        () => {
          // Procedural fallback remains active seamlessly
        }
      );
    });
  }

  global.EarthTextures = {
    createProceduralTextures,
    loadRemoteEarthTextures
  };
})(window);
