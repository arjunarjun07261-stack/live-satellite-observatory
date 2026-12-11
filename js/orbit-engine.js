// SGP4 Orbital Propagator (satellite.js + pure-JS Keplerian fallback), solar geometry & pass prediction
(function (global) {
  const EARTH_RADIUS_KM = 6371.0;
  const MU_EARTH = 398600.4418; // km^3 / s^2
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;

  function julianDate(date) {
    return date.getTime() / 86400000 + 2440587.5;
  }

  function gmstFromDate(date) {
    if (global.satellite && typeof global.satellite.gstime === 'function') {
      return global.satellite.gstime(date);
    }
    const jd = julianDate(date);
    const d = jd - 2451545.0;
    const gmstDeg = (280.46061837 + 360.98564736629 * d) % 360;
    return ((gmstDeg + 360) % 360) * DEG2RAD;
  }

  function parseTleEpoch(line1) {
    const epochStr = line1.substring(18, 32).trim();
    const yr2 = parseInt(epochStr.substring(0, 2), 10);
    const year = yr2 >= 57 ? 1900 + yr2 : 2000 + yr2;
    const dayOfYear = parseFloat(epochStr.substring(2));
    const startOfYear = Date.UTC(year, 0, 1, 0, 0, 0);
    return new Date(startOfYear + (dayOfYear - 1) * 86400000);
  }

  function parseKeplerElements(line1, line2) {
    const epoch = parseTleEpoch(line1);
    const incDeg = parseFloat(line2.substring(8, 16));
    const raanDeg = parseFloat(line2.substring(17, 25));
    const ecc = parseFloat('0.' + line2.substring(26, 33).trim());
    const argpDeg = parseFloat(line2.substring(34, 42));
    const m0Deg = parseFloat(line2.substring(43, 51));
    const meanMotionRevDay = parseFloat(line2.substring(52, 63));
    const nRadSec = (meanMotionRevDay * 2 * Math.PI) / 86400;
    const aKm = Math.cbrt(MU_EARTH / (nRadSec * nRadSec));
    const periodMin = 1440 / meanMotionRevDay;

    return {
      epoch,
      incDeg,
      incRad: incDeg * DEG2RAD,
      raanRad: raanDeg * DEG2RAD,
      ecc,
      argpRad: argpDeg * DEG2RAD,
      m0Rad: m0Deg * DEG2RAD,
      nRadSec,
      aKm,
      periodMin,
      noradId: line1.substring(2, 7).trim()
    };
  }

  function propagateKepler(kep, date) {
    const dtSec = (date.getTime() - kep.epoch.getTime()) / 1000;
    // Slight J2 nodal precession correction for realistic drift
    const j2 = 1.08262668e-3;
    const p = kep.aKm * (1 - kep.ecc * kep.ecc);
    const raanRate = -1.5 * j2 * Math.pow(EARTH_RADIUS_KM / p, 2) * kep.nRadSec * Math.cos(kep.incRad);
    const raan = kep.raanRad + raanRate * dtSec;

    const M = (kep.m0Rad + kep.nRadSec * dtSec) % (2 * Math.PI);
    let E = M;
    for (let i = 0; i < 5; i++) {
      E = E - (E - kep.ecc * Math.sin(E) - M) / (1 - kep.ecc * Math.cos(E));
    }

    const sinE = Math.sin(E);
    const cosE = Math.cos(E);
    const nu = Math.atan2(Math.sqrt(1 - kep.ecc * kep.ecc) * sinE, cosE - kep.ecc);
    const r = kep.aKm * (1 - kep.ecc * cosE);

    const u = kep.argpRad + nu;
    const cosO = Math.cos(raan);
    const sinO = Math.sin(raan);
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);
    const cosI = Math.cos(kep.incRad);
    const sinI = Math.sin(kep.incRad);

    const x = r * (cosO * cosU - sinO * sinU * cosI);
    const y = r * (sinO * cosU + cosO * sinU * cosI);
    const z = r * (sinU * sinI);

    const gmst = gmstFromDate(date);
    const cosG = Math.cos(gmst);
    const sinG = Math.sin(gmst);
    const xEcef = x * cosG + y * sinG;
    const yEcef = -x * sinG + y * cosG;
    const zEcef = z;

    const lonRad = Math.atan2(yEcef, xEcef);
    const latRad = Math.atan2(zEcef, Math.sqrt(xEcef * xEcef + yEcef * yEcef));
    const speedKmS = Math.sqrt(MU_EARTH * (2 / r - 1 / kep.aKm));

    return {
      lat: latRad * RAD2DEG,
      lon: lonRad * RAD2DEG,
      altKm: Math.max(120, r - EARTH_RADIUS_KM),
      speedKmS,
      eci: { x, y, z }
    };
  }

  function createSatelliteRecord(entry) {
    const kep = parseKeplerElements(entry.line1, entry.line2);
    let satrec = null;
    if (global.satellite && typeof global.satellite.twoline2satrec === 'function') {
      try {
        satrec = global.satellite.twoline2satrec(entry.line1, entry.line2);
      } catch (e) {
        satrec = null;
      }
    }
    return {
      id: kep.noradId,
      name: entry.name.trim(),
      category: entry.category || 'science',
      line1: entry.line1,
      line2: entry.line2,
      kep,
      satrec,
      liveOverride: null
    };
  }

  function propagateSatellite(sat, date) {
    // Allow live API override for ISS if synchronized near current real time
    if (sat.liveOverride && Math.abs(Date.now() - date.getTime()) < 25000 && Date.now() - sat.liveOverride.fetchedAt < 12000) {
      // Smoothly blend or fall through to SGP4 with exact telemetry metadata
    }

    if (sat.satrec && global.satellite) {
      try {
        const pv = global.satellite.propagate(sat.satrec, date);
        if (pv && pv.position && typeof pv.position.x === 'number' && !Number.isNaN(pv.position.x)) {
          const gmst = global.satellite.gstime(date);
          const geo = global.satellite.eciToGeodetic(pv.position, gmst);
          const lat = global.satellite.degreesLat(geo.latitude);
          const lon = global.satellite.degreesLong(geo.longitude);
          const altKm = geo.height;
          let speedKmS = 7.66;
          if (pv.velocity) {
            speedKmS = Math.sqrt(
              pv.velocity.x * pv.velocity.x +
              pv.velocity.y * pv.velocity.y +
              pv.velocity.z * pv.velocity.z
            );
          }
          if (!Number.isNaN(lat) && !Number.isNaN(lon) && !Number.isNaN(altKm)) {
            return {
              lat,
              lon,
              altKm: Math.max(120, altKm),
              speedKmS,
              eci: pv.position
            };
          }
        }
      } catch (e) {
        // Fallback to Keplerian propagator
      }
    }
    return propagateKepler(sat.kep, date);
  }

  // Maps Geodetic (lat, lon, altKm) -> Three.js scene coordinates matching SphereGeometry UV
  function latLonAltToVec3(latDeg, lonDeg, altKm, earthSceneRadius, visualScaleMode) {
    const latRad = latDeg * DEG2RAD;
    const lonRad = lonDeg * DEG2RAD;

    // Gentle visual compression for very distant GEO/GPS orbits so LEO + GEO remain legible together
    let r;
    if (visualScaleMode === 'compressed') {
      const ratio = altKm / EARTH_RADIUS_KM;
      const compressedAlt = ratio > 1.2 ? 1.2 + Math.log1p(ratio - 1.2) * 0.85 : ratio;
      r = earthSceneRadius * (1 + compressedAlt);
    } else {
      r = earthSceneRadius * (1 + altKm / EARTH_RADIUS_KM);
    }

    return {
      x: r * Math.cos(latRad) * Math.cos(lonRad),
      y: r * Math.sin(latRad),
      z: -r * Math.cos(latRad) * Math.sin(lonRad)
    };
  }

  function getSolarSubpoint(date) {
    const jd = julianDate(date);
    const n = jd - 2451545.0;
    const L = ((280.460 + 0.9856474 * n) % 360 + 360) % 360;
    const g = (((357.528 + 0.9856003 * n) % 360 + 360) % 360) * DEG2RAD;
    const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG2RAD;
    const epsilon = (23.439 - 0.0000004 * n) * DEG2RAD;

    const declRad = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
    const raRad = Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda));
    const gmst = gmstFromDate(date);
    let lonDeg = (raRad - gmst) * RAD2DEG;
    lonDeg = ((lonDeg + 540) % 360) - 180;

    return {
      lat: declRad * RAD2DEG,
      lon: lonDeg
    };
  }

  function isSatelliteSunlit(satLat, satLon, satAltKm, solarSub) {
    // Dot product of satellite unit vector and sun unit vector
    const s1 = latLonAltToVec3(satLat, satLon, satAltKm, 1, 'true');
    const sun = latLonAltToVec3(solarSub.lat, solarSub.lon, 0, 1, 'true');
    const len = Math.hypot(s1.x, s1.y, s1.z);
    const ux = s1.x / len;
    const uy = s1.y / len;
    const uz = s1.z / len;
    const dot = ux * sun.x + uy * sun.y + uz * sun.z;
    if (dot >= 0) return true;
    // Check cylindrical Earth shadow cone
    const perpDist = len * Math.sqrt(Math.max(0, 1 - dot * dot));
    return perpDist > 1.0;
  }

  function computeGroundSwathKm(altKm) {
    const ratio = EARTH_RADIUS_KM / (EARTH_RADIUS_KM + Math.max(100, altKm));
    const halfAngle = Math.acos(Math.min(1, Math.max(-1, ratio)));
    return EARTH_RADIUS_KM * halfAngle;
  }

  function computeElevationAzimuth(satLat, satLon, satAltKm, obsLat, obsLon) {
    const satV = latLonAltToVec3(satLat, satLon, satAltKm, EARTH_RADIUS_KM, 'true');
    const obsV = latLonAltToVec3(obsLat, obsLon, 0, EARTH_RADIUS_KM, 'true');
    const dx = satV.x - obsV.x;
    const dy = satV.y - obsV.y;
    const dz = satV.z - obsV.z;
    const range = Math.hypot(dx, dy, dz);

    const latR = obsLat * DEG2RAD;
    const lonR = obsLon * DEG2RAD;
    // Local Up, East, North unit vectors in our Three.js Earth frame
    const upX = Math.cos(latR) * Math.cos(lonR);
    const upY = Math.sin(latR);
    const upZ = -Math.cos(latR) * Math.sin(lonR);

    const eastX = -Math.sin(lonR);
    const eastY = 0;
    const eastZ = -Math.cos(lonR);

    const northX = -Math.sin(latR) * Math.cos(lonR);
    const northY = Math.cos(latR);
    const northZ = Math.sin(latR) * Math.sin(lonR);

    const uComp = (dx * upX + dy * upY + dz * upZ) / range;
    const eComp = (dx * eastX + dy * eastY + dz * eastZ) / range;
    const nComp = (dx * northX + dy * northY + dz * northZ) / range;

    const elevDeg = Math.asin(Math.max(-1, Math.min(1, uComp))) * RAD2DEG;
    const azDeg = ((Math.atan2(eComp, nComp) * RAD2DEG) + 360) % 360;
    return { elevDeg, azDeg, rangeKm: range };
  }

  function azimuthToCompass(azDeg) {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return dirs[Math.round(azDeg / 45) % 8];
  }

  function predictNextPass(sat, obsLat, obsLon, startDate) {
    const stepMs = 60 * 1000;
    const totalSteps = 24 * 60;
    let inPass = false;
    let aosTime = null;
    let maxEl = -90;
    let maxAz = 0;

    for (let i = 0; i <= totalSteps; i++) {
      const t = new Date(startDate.getTime() + i * stepMs);
      const pos = propagateSatellite(sat, t);
      const { elevDeg, azDeg } = computeElevationAzimuth(pos.lat, pos.lon, pos.altKm, obsLat, obsLon);

      if (elevDeg >= 10) {
        if (!inPass) {
          inPass = true;
          aosTime = t;
          maxEl = elevDeg;
          maxAz = azDeg;
        } else if (elevDeg > maxEl) {
          maxEl = elevDeg;
          maxAz = azDeg;
        }
      } else if (inPass) {
        return {
          found: true,
          activeNow: aosTime.getTime() === startDate.getTime(),
          aos: aosTime,
          los: t,
          maxElev: maxEl,
          compass: azimuthToCompass(maxAz)
        };
      }
    }

    if (inPass && aosTime) {
      return {
        found: true,
        activeNow: true,
        aos: aosTime,
        los: new Date(startDate.getTime() + totalSteps * stepMs),
        maxElev: maxEl,
        compass: azimuthToCompass(maxAz)
      };
    }

    return { found: false };
  }

  global.OrbitEngine = {
    EARTH_RADIUS_KM,
    createSatelliteRecord,
    propagateSatellite,
    latLonAltToVec3,
    getSolarSubpoint,
    isSatelliteSunlit,
    computeGroundSwathKm,
    computeElevationAzimuth,
    predictNextPass
  };
})(window);
