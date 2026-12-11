// Live Telemetry, CelesTrak TLE, NOAA GOES/Himawari Imagery, NASA EPIC & NASA Video Feeds
(function (global) {
  const GEO_FEEDS = [
    {
      id: 'goes18-fd',
      sat: 'GOES-18 WEST',
      region: 'Pacific & Americas • GeoColor Full Disk',
      url: 'https://cdn.star.nesdis.noaa.gov/GOES18/ABI/FD/GEOCOLOR/678x678.jpg',
      hiResUrl: 'https://cdn.star.nesdis.noaa.gov/GOES18/ABI/FD/GEOCOLOR/1808x1808.jpg',
      lonCenter: -137.2,
      badge: 'NOAA / NESDIS'
    },
    {
      id: 'goes16-fd',
      sat: 'GOES-16 EAST',
      region: 'Americas & Atlantic • GeoColor Full Disk',
      url: 'https://cdn.star.nesdis.noaa.gov/GOES16/ABI/FD/GEOCOLOR/678x678.jpg',
      hiResUrl: 'https://cdn.star.nesdis.noaa.gov/GOES16/ABI/FD/GEOCOLOR/1808x1808.jpg',
      lonCenter: -75.2,
      badge: 'NOAA / NESDIS'
    },
    {
      id: 'himawari-fd',
      sat: 'HIMAWARI-9',
      region: 'Asia-Pacific, India & Australia • True Color',
      url: 'https://www.data.jma.go.jp/mscweb/data/himawari/img/fd_/fd__trm_0000.jpg',
      hiResUrl: 'https://www.data.jma.go.jp/mscweb/data/himawari/img/fd_/fd__trm_0000.jpg',
      lonCenter: 140.7,
      badge: 'JMA WEATHER'
    },
    {
      id: 'goes16-conus',
      sat: 'GOES-16 CONUS',
      region: 'Continental United States • Live Sector',
      url: 'https://cdn.star.nesdis.noaa.gov/GOES16/ABI/CONUS/GEOCOLOR/625x375.jpg',
      hiResUrl: 'https://cdn.star.nesdis.noaa.gov/GOES16/ABI/CONUS/GEOCOLOR/1250x750.jpg',
      lonCenter: -95.0,
      badge: 'LIVE SECTOR'
    }
  ];

  async function fetchWithTimeout(url, timeoutMs = 8000, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      return resp;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  function safeSetStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  function safeGetStorage(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  async function fetchLiveIssTelemetry() {
    const resp = await fetchWithTimeout('https://api.wheretheiss.at/v1/satellites/25544', 6500);
    if (!resp.ok) throw new Error('ISS API HTTP ' + resp.status);
    return resp.json();
  }

  function parseTleText(text, category) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const out = [];
    for (let i = 0; i < lines.length - 2; i += 3) {
      if (lines[i + 1].startsWith('1 ') && lines[i + 2].startsWith('2 ')) {
        out.push({
          name: lines[i],
          line1: lines[i + 1],
          line2: lines[i + 2],
          category
        });
      }
    }
    return out;
  }

  async function refreshCelesTrakGroup(groupName, category, limit = 16) {
    const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(groupName)}&FORMAT=tle`;
    const resp = await fetchWithTimeout(url, 9000);
    if (!resp.ok) throw new Error('CelesTrak HTTP ' + resp.status);
    const txt = await resp.text();
    const parsed = parseTleText(txt, category).slice(0, limit);
    if (parsed.length > 0) {
      safeSetStorage('tle_cache_' + category, { ts: Date.now(), items: parsed });
    }
    return parsed;
  }

  function formatNoaaTimestamp(filename) {
    // Example: 20263450320_GOES18-ABI-FD-GEOCOLOR-678x678.jpg
    const m = /^(\d{4})(\d{3})(\d{2})(\d{2})_/.exec(filename);
    if (!m) return 'LIVE GOES-18';
    const year = parseInt(m[1], 10);
    const doy = parseInt(m[2], 10);
    const hh = m[3];
    const mm = m[4];
    const dt = new Date(Date.UTC(year, 0, doy));
    const yyyy = dt.getUTCFullYear();
    const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mo}-${dd} ${hh}:${mm} UTC`;
  }

  function drawProceduralDisk(canvas, title, phase = 0) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#020612';
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) * 0.42;

    // Atmospheric outer glow
    const glow = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.15);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // Earth disk clip
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    const sea = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.25, r * 0.1, cx, cy, r * 1.1);
    sea.addColorStop(0, '#1d6aa8');
    sea.addColorStop(0.55, '#0b3869');
    sea.addColorStop(1, '#04142b');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, w, h);

    // Continents & swirling weather bands
    ctx.fillStyle = 'rgba(52, 118, 72, 0.72)';
    for (let i = 0; i < 6; i++) {
      const ox = cx + Math.sin(i * 1.3 + phase * 0.15) * r * 0.45;
      const oy = cy + Math.cos(i * 1.9) * r * 0.42;
      ctx.beginPath();
      ctx.ellipse(ox, oy, r * 0.24, r * 0.14, i * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Swirling clouds
    for (let c = 0; c < 18; c++) {
      const ang = c * 0.9 + phase * (0.25 + (c % 3) * 0.08);
      const y = cy + ((c / 18) - 0.5) * r * 1.65;
      const x = cx + Math.sin(ang) * r * 0.55;
      const cg = ctx.createRadialGradient(x, y, 2, x, y, r * 0.32);
      cg.addColorStop(0, 'rgba(241, 245, 249, 0.58)');
      cg.addColorStop(1, 'rgba(241, 245, 249, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.38, r * 0.11, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle terminator shading
    const term = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
    term.addColorStop(0, 'rgba(0,0,0,0)');
    term.addColorStop(0.75, 'rgba(2, 6, 20, 0.25)');
    term.addColorStop(1, 'rgba(1, 3, 12, 0.85)');
    ctx.fillStyle = term;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = '600 13px monospace';
    ctx.fillText(title + ' (SIMULATED FALLBACK)', 14, 24);
  }

  class LiveMediaController {
    constructor(opts) {
      this.onOpenLightbox = opts.onOpenLightbox;
      this.onToast = opts.onToast;
      this.epicFrames = [];
      this.epicIndex = 0;
      this.epicTimer = null;

      this.goesFrameNames = (global.MEDIA_SEED && global.MEDIA_SEED.goes18Frames) || [];
      this.goesLoadedImages = [];
      this.goesIdx = 0;
      this.goesPlaying = true;
      this.goesFps = 8;
      this.goesRaf = null;
      this.goesLastTick = 0;
      this.goesFallbackPhase = 0;

      this.videos = (global.MEDIA_SEED && global.MEDIA_SEED.videos) || [];
      this.images = (global.MEDIA_SEED && global.MEDIA_SEED.images) || [];
      this.activeVideoIndex = 0;
      this.geoTimer = null;
    }

    init() {
      this.renderGeoFeeds();
      this.renderGallery(this.images);
      this.renderVideoPlaylist(this.videos);
      if (this.videos.length > 0) {
        this.selectVideo(0, false);
      }

      this.bindEvents();
      this.loadEpicFrames();
      this.loadGoesTimelapseFrames();

      // Auto-refresh geostationary images every 2 minutes if enabled
      this.geoTimer = setInterval(() => {
        const cb = document.getElementById('auto-refresh-images');
        if (cb && cb.checked) {
          this.renderGeoFeeds(true);
        }
      }, 120000);
    }

    bindEvents() {
      document.getElementById('refresh-all-images-btn')?.addEventListener('click', () => {
        this.renderGeoFeeds(true);
        this.loadEpicFrames();
        this.onToast('Refreshing live geostationary & EPIC feeds...');
      });

      document.getElementById('epic-prev-btn')?.addEventListener('click', () => {
        if (!this.epicFrames.length) return;
        this.epicIndex = (this.epicIndex - 1 + this.epicFrames.length) % this.epicFrames.length;
        this.showEpicFrame(this.epicIndex);
      });

      document.getElementById('epic-next-btn')?.addEventListener('click', () => {
        if (!this.epicFrames.length) return;
        this.epicIndex = (this.epicIndex + 1) % this.epicFrames.length;
        this.showEpicFrame(this.epicIndex);
      });

      const epicPlayBtn = document.getElementById('epic-play-btn');
      epicPlayBtn?.addEventListener('click', () => {
        if (this.epicTimer) {
          clearInterval(this.epicTimer);
          this.epicTimer = null;
          epicPlayBtn.textContent = '▶ Spin Loop';
        } else {
          if (!this.epicFrames.length) return;
          epicPlayBtn.textContent = '⏸ Pause Loop';
          this.epicTimer = setInterval(() => {
            this.epicIndex = (this.epicIndex + 1) % this.epicFrames.length;
            this.showEpicFrame(this.epicIndex);
          }, 950);
        }
      });

      document.getElementById('nasa-img-search-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = document.getElementById('nasa-img-query').value.trim();
        if (q) this.searchNasaImages(q);
      });

      document.querySelectorAll('#img-topic-chips .filter-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#img-topic-chips .filter-pill').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.searchNasaImages(btn.dataset.q);
        });
      });

      // GOES Timelapse controls
      const goesPlayBtn = document.getElementById('goes-play-btn');
      goesPlayBtn?.addEventListener('click', () => {
        this.goesPlaying = !this.goesPlaying;
        goesPlayBtn.textContent = this.goesPlaying ? '⏸ Pause' : '▶ Play';
      });

      const scrubber = document.getElementById('goes-scrubber');
      scrubber?.addEventListener('input', (e) => {
        this.goesIdx = parseInt(e.target.value, 10) || 0;
        this.drawGoesFrame(this.goesIdx);
      });

      document.getElementById('goes-fps-select')?.addEventListener('change', (e) => {
        this.goesFps = parseInt(e.target.value, 10) || 8;
      });

      document.getElementById('refresh-videos-btn')?.addEventListener('click', () => {
        this.loadGoesTimelapseFrames();
        this.searchNasaVideos('Earth from International Space Station');
        this.onToast('Syncing live GOES-18 motion frames & NASA streams...');
      });

      document.getElementById('nasa-vid-search-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = document.getElementById('nasa-vid-query').value.trim();
        if (q) this.searchNasaVideos(q);
      });

      // Optional YouTube live ISS drawer
      const ytDrawer = document.getElementById('yt-live-drawer');
      const ytFrame = document.getElementById('yt-live-iframe');
      document.getElementById('toggle-yt-live-btn')?.addEventListener('click', () => {
        const opening = ytDrawer.classList.contains('hidden');
        if (opening) {
          ytDrawer.classList.remove('hidden');
          ytFrame.src = 'https://www.youtube-nocookie.com/embed/xRPjKQtRXR8?autoplay=1&mute=1&rel=0';
        } else {
          ytDrawer.classList.add('hidden');
          ytFrame.src = '';
        }
      });

      document.getElementById('close-yt-live-btn')?.addEventListener('click', () => {
        ytDrawer.classList.add('hidden');
        ytFrame.src = '';
      });
    }

    renderGeoFeeds(bustCache = false) {
      const grid = document.getElementById('geo-feeds-grid');
      if (!grid) return;
      const cacheParam = bustCache ? `?t=${Date.now()}` : `?t=${Math.floor(Date.now() / 120000)}`;
      grid.innerHTML = '';

      GEO_FEEDS.forEach((feed) => {
        const card = document.createElement('article');
        card.className = 'glass-panel geo-feed-card';
        card.innerHTML = `
          <div class="geo-card-top">
            <div>
              <span class="cat-badge">${feed.badge}</span>
              <h3>${feed.sat}</h3>
            </div>
            <span class="live-pill"><span class="live-dot"></span>LIVE</span>
          </div>
          <div class="geo-img-box">
            <img src="${feed.url}${cacheParam}" alt="${feed.sat} live satellite image" loading="lazy" />
            <canvas width="512" height="512" class="hidden"></canvas>
          </div>
          <div class="geo-img-caption">
            <span>${feed.region}</span>
            <span>${feed.lonCenter > 0 ? feed.lonCenter + '°E' : Math.abs(feed.lonCenter) + '°W'}</span>
          </div>
        `;

        const img = card.querySelector('img');
        const cvs = card.querySelector('canvas');
        const box = card.querySelector('.geo-img-box');

        img.addEventListener('error', () => {
          img.classList.add('hidden');
          cvs.classList.remove('hidden');
          drawProceduralDisk(cvs, feed.sat, Math.abs(feed.lonCenter) * 0.05);
          card.querySelector('.live-pill').innerHTML = '<span class="live-dot fallback"></span>SIM';
        });

        box.addEventListener('click', () => {
          const src = img.classList.contains('hidden') ? cvs.toDataURL() : feed.hiResUrl + cacheParam;
          this.onOpenLightbox({
            title: feed.sat,
            subtitle: `${feed.badge} • ${feed.region}`,
            src,
            description: 'Live full-disk/sector geostationary Earth observation imagery. Refresh periodically for updated 10-minute scans.'
          });
        });

        grid.appendChild(card);
      });
    }

    async loadEpicFrames() {
      const metaEl = document.getElementById('epic-meta');
      const imgEl = document.getElementById('epic-main-img');
      const cvsEl = document.getElementById('epic-fallback-canvas');

      try {
        const resp = await fetchWithTimeout('https://epic.gsfc.nasa.gov/api/natural', 8500);
        if (!resp.ok) throw new Error('EPIC HTTP ' + resp.status);
        const data = await resp.json();
        if (Array.isArray(data) && data.length > 0) {
          this.epicFrames = data.slice(0, 14);
          this.epicIndex = 0;
          cvsEl.classList.add('hidden');
          imgEl.classList.remove('hidden');
          this.showEpicFrame(0);
          return;
        }
      } catch (e) {
        // Fallback procedural L1 Earth render
      }

      if (metaEl) {
        metaEl.textContent = 'EPIC server busy — displaying simulated L1 sunlit Earth capture';
      }
      imgEl.classList.add('hidden');
      cvsEl.width = 480;
      cvsEl.height = 480;
      cvsEl.classList.remove('hidden');
      drawProceduralDisk(cvsEl, 'NASA DSCOVR EPIC', 1.4);
    }

    showEpicFrame(idx) {
      const item = this.epicFrames[idx];
      if (!item) return;
      const datePart = item.date.split(' ')[0].replace(/-/g, '/');
      const url = `https://epic.gsfc.nasa.gov/archive/natural/${datePart}/png/${item.image}.png`;
      const thumbUrl = `https://epic.gsfc.nasa.gov/archive/natural/${datePart}/thumbs/${item.image}.jpg`;

      const img = document.getElementById('epic-main-img');
      const cvs = document.getElementById('epic-fallback-canvas');
      img.dataset.fallbackUsed = '0';
      img.src = url;
      img.onerror = () => {
        if (img.dataset.fallbackUsed === '0') {
          img.dataset.fallbackUsed = '1';
          img.src = thumbUrl;
        } else {
          img.classList.add('hidden');
          cvs.width = 480;
          cvs.height = 480;
          cvs.classList.remove('hidden');
          drawProceduralDisk(cvs, 'NASA DSCOVR EPIC', idx * 0.4);
        }
      };

      img.onclick = () => {
        this.onOpenLightbox({
          title: `NASA DSCOVR EPIC • ${item.date} UTC`,
          subtitle: `Centroid: ${item.centroid_coordinates.lat.toFixed(1)}°, ${item.centroid_coordinates.lon.toFixed(1)}°`,
          src: img.src,
          description: item.caption || 'Sunlit Earth captured by NASA EPIC camera aboard NOAA DSCOVR at the Sun-Earth L1 point.'
        });
      };

      document.getElementById('epic-counter').textContent = `${idx + 1} / ${this.epicFrames.length}`;
      document.getElementById('epic-meta').textContent =
        `${item.date} UTC • Centered ${item.centroid_coordinates.lat.toFixed(1)}°N, ${item.centroid_coordinates.lon.toFixed(1)}°E`;
    }

    async searchNasaImages(query) {
      try {
        const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=12`;
        const resp = await fetchWithTimeout(url, 8000);
        if (!resp.ok) throw new Error('NASA img HTTP ' + resp.status);
        const data = await resp.json();
        const items = (data.collection && data.collection.items) || [];
        const mapped = items
          .filter((it) => it.links && it.links[0] && it.data && it.data[0])
          .map((it) => {
            const d = it.data[0];
            return {
              id: d.nasa_id,
              title: d.title || d.nasa_id,
              description: (d.description || '').slice(0, 240),
              date: (d.date_created || '').slice(0, 10),
              url: encodeURI(it.links[0].href.replace('http://', 'https://')),
              center: d.center || 'NASA'
            };
          });
        if (mapped.length > 0) {
          this.images = mapped;
          this.renderGallery(mapped);
          return;
        }
      } catch (e) {
        this.onToast('Using cached NASA Earth gallery (live search offline)');
      }
      this.renderGallery(this.images);
    }

    renderGallery(items) {
      const grid = document.getElementById('nasa-gallery-grid');
      if (!grid) return;
      grid.innerHTML = '';
      items.forEach((item) => {
        const card = document.createElement('div');
        card.className = 'gallery-card';
        card.innerHTML = `
          <img src="${item.url}" alt="${item.title}" loading="lazy" />
          <div class="gallery-card-body">
            <div class="gallery-card-title">${item.title}</div>
            <div class="gallery-card-date">${item.center || 'NASA'} • ${item.date || 'Archive'}</div>
          </div>
        `;
        card.addEventListener('click', () => {
          this.onOpenLightbox({
            title: item.title,
            subtitle: `${item.center || 'NASA'} • ${item.date || ''}`,
            src: item.url,
            description: item.description
          });
        });
        grid.appendChild(card);
      });
    }

    async loadGoesTimelapseFrames() {
      const statusEl = document.getElementById('goes-loop-status');
      if (statusEl) statusEl.textContent = 'SYNCING';

      try {
        const resp = await fetchWithTimeout('https://cdn.star.nesdis.noaa.gov/GOES18/ABI/FD/GEOCOLOR/', 8500);
        if (resp.ok) {
          const html = await resp.text();
          const matches = Array.from(html.matchAll(/href="(\d+_GOES18-ABI-FD-GEOCOLOR-678x678\.jpg)"/g)).map((m) => m[1]);
          const unique = Array.from(new Set(matches)).sort();
          if (unique.length >= 4) {
            this.goesFrameNames = unique.slice(-18);
          }
        }
      } catch (e) {
        // Keep seeded GOES-18 frame names
      }

      const scrubber = document.getElementById('goes-scrubber');
      if (scrubber) {
        scrubber.max = Math.max(0, this.goesFrameNames.length - 1);
      }

      // Preload frame images
      this.goesLoadedImages = new Array(this.goesFrameNames.length).fill(null);
      let loadedCount = 0;
      this.goesFrameNames.forEach((fname, idx) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => {
          this.goesLoadedImages[idx] = im;
          loadedCount += 1;
          if (statusEl) statusEl.textContent = loadedCount >= 3 ? 'LIVE LOOP' : `LOADING ${loadedCount}`;
        };
        im.src = `https://cdn.star.nesdis.noaa.gov/GOES18/ABI/FD/GEOCOLOR/${fname}`;
      });

      this.startGoesLoop();
    }

    drawGoesFrame(idx) {
      const canvas = document.getElementById('goes-timelapse-canvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const img = this.goesLoadedImages[idx];
      const fname = this.goesFrameNames[idx] || '';

      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        document.getElementById('goes-frame-time').textContent = formatNoaaTimestamp(fname);
      } else {
        this.goesFallbackPhase += 0.14;
        drawProceduralDisk(canvas, 'GOES-18 WEST', this.goesFallbackPhase);
        document.getElementById('goes-frame-time').textContent = fname ? formatNoaaTimestamp(fname) : 'SIMULATED MOTION';
      }

      const total = Math.max(1, this.goesFrameNames.length);
      document.getElementById('goes-frame-idx').textContent = `${idx + 1} / ${total}`;
      const scrubber = document.getElementById('goes-scrubber');
      if (scrubber) scrubber.value = idx;
    }

    startGoesLoop() {
      if (this.goesRaf) cancelAnimationFrame(this.goesRaf);
      const tick = (now) => {
        this.goesRaf = requestAnimationFrame(tick);
        const overlay = document.getElementById('videos-view');
        if (!overlay || overlay.classList.contains('hidden')) return;
        if (!this.goesPlaying) return;

        const interval = 1000 / Math.max(1, this.goesFps);
        if (now - this.goesLastTick >= interval) {
          this.goesLastTick = now;
          const total = Math.max(1, this.goesFrameNames.length);
          this.goesIdx = (this.goesIdx + 1) % total;
          this.drawGoesFrame(this.goesIdx);
        }
      };
      this.goesRaf = requestAnimationFrame(tick);
    }

    async searchNasaVideos(query) {
      try {
        const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=video&page_size=6`;
        const resp = await fetchWithTimeout(url, 8000);
        if (!resp.ok) throw new Error('NASA vid HTTP ' + resp.status);
        const data = await resp.json();
        const items = (data.collection && data.collection.items) || [];
        const results = [];

        for (const it of items.slice(0, 6)) {
          const d = it.data && it.data[0];
          if (!d) continue;
          try {
            const aResp = await fetchWithTimeout(`https://images-api.nasa.gov/asset/${encodeURIComponent(d.nasa_id)}`, 7000);
            if (!aResp.ok) continue;
            const aJson = await aResp.json();
            const mp4s = ((aJson.collection && aJson.collection.items) || [])
              .map((x) => x.href.replace('http://', 'https://'))
              .filter((h) => h.endsWith('.mp4'));
            const chosen = mp4s.find((m) => m.includes('~medium.mp4') || m.includes('~mobile.mp4') || m.includes('~large.mp4')) || mp4s[0];
            if (chosen) {
              const thumb = it.links && it.links[0] ? it.links[0].href.replace('http://', 'https://') : '';
              results.push({
                id: d.nasa_id,
                title: d.title || d.nasa_id,
                description: (d.description || '').slice(0, 240),
                date: (d.date_created || '').slice(0, 10),
                thumb: encodeURI(thumb),
                mp4: encodeURI(chosen),
                source: 'NASA Image & Video Library'
              });
            }
          } catch (inner) {}
        }

        if (results.length > 0) {
          this.videos = results;
          this.renderVideoPlaylist(results);
          this.selectVideo(0, true);
          return;
        }
      } catch (e) {
        this.onToast('Using cached NASA orbital video feeds');
      }
    }

    renderVideoPlaylist(videos) {
      const grid = document.getElementById('video-playlist-grid');
      if (!grid) return;
      grid.innerHTML = '';

      videos.forEach((v, idx) => {
        const card = document.createElement('button');
        card.className = 'video-card' + (idx === this.activeVideoIndex ? ' active' : '');
        card.innerHTML = `
          <div class="video-thumb-wrap">
            <img src="${v.thumb}" alt="${v.title}" loading="lazy" />
            <span class="play-badge">▶ MP4</span>
          </div>
          <div class="gallery-card-body">
            <div class="gallery-card-title">${v.title}</div>
            <div class="gallery-card-date">${v.date || 'NASA HD'}</div>
          </div>
        `;
        card.addEventListener('click', () => this.selectVideo(idx, true));
        grid.appendChild(card);
      });
    }

    selectVideo(idx, autoPlay) {
      const v = this.videos[idx];
      if (!v) return;
      this.activeVideoIndex = idx;

      document.querySelectorAll('.video-card').forEach((c, i) => {
        c.classList.toggle('active', i === idx);
      });

      const player = document.getElementById('nasa-video-player');
      document.getElementById('nasa-video-title').textContent = v.title;
      document.getElementById('nasa-video-date').textContent = v.date || 'NASA HD MP4';
      document.getElementById('nasa-video-desc').textContent = v.description || 'NASA orbital video stream.';

      player.poster = v.thumb || '';
      player.src = v.mp4;
      if (autoPlay) {
        player.play().catch(() => {});
      }
    }
  }

  global.LiveFeeds = {
    GEO_FEEDS,
    fetchLiveIssTelemetry,
    refreshCelesTrakGroup,
    safeGetStorage,
    LiveMediaController
  };
})(window);
