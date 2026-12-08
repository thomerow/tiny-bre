// Demo traffic for development (?demo=1): synthetic aircraft mixed into the live feed so
// models and motion can be checked when Bremen is quiet. Never enabled by default.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

const RUNWAY_26_THRESHOLD = [1217, -26];   // local metres, east end of runway 08/26 (from OSM)
const RUNWAY_HEADING_26 = 268;

/**
 * Creates the demo traffic.
 * @param {object} airport The airport.json data; its stands take the parked demo aircraft.
 * @returns {(snapshot: object) => object} Function that returns a copy of an /api/live snapshot with the demo aircraft added.
 * @example
 * const demo = createDemo(airport);
 * snapshot = demo(snapshot);
 */
export function createDemo(airport) {
   const stands = standsFrom(airport);
   const parked = [
      ['DLH2111', 'A20N', 'DLH', 'D-AINK', 'A3'],
      ['EWG7KM', 'A320', 'EWG', 'D-AEWM', 'A3'],
      ['KLM1766', 'E190', 'KLC', 'PH-EZA', 'A3'],
      ['RYR3633', 'B38M', 'RYR', 'EI-HEA', 'A3'],
      ['SXS7TQ', 'B738', 'SXS', 'TC-SPC', 'A3'],
      ['DLH9AV', 'CRJ9', 'CLH', 'D-ACNA', 'A3'],
      ['DEXYZ', 'C172', null, 'D-EXYZ', 'A1'],
   ];
   const t0 = Date.now();

   return function augment(snapshot) {
      const now = Date.now();
      const t = (now - t0) / 1000;
      const extra = [];
      parked.forEach(([callsign, type, livery, reg, category], i) => {
         const s = stands[Math.floor((i * stands.length) / parked.length)];
         if (!s) return;
         extra.push(plane(`demo${i}`, callsign, type, livery, reg, category, [s.x, s.y], 0, 0, s.heading, true, now));
      });

      // aircraft on a 3° approach to runway 26, looping every 120 s
      const k = (t % 120) / 120;
      const dist = 9000 * (1 - k);
      const rad = (RUNWAY_HEADING_26 * Math.PI) / 180;
      const ax = RUNWAY_26_THRESHOLD[0] - Math.sin(rad) * dist, ay = RUNWAY_26_THRESHOLD[1] - Math.cos(rad) * dist;
      extra.push(plane('demoapp', 'TUI4BU', 'B38M', 'TUI', 'D-AMAX', 'A3', [ax, ay], Math.round((dist * Math.tan(0.0524)) / 0.3048), 140, RUNWAY_HEADING_26, false, now, -700));

      // Beluga flying a wide circle over the Airbus plant
      const a = t * 0.05;
      extra.push(plane('demobga', 'BGA114C', 'A3ST', 'BGA', 'F-GSTC', 'A5', [1200 + Math.cos(a) * 1300, 200 + Math.sin(a) * 1300], 1800, 170, -(a * 180) / Math.PI, false, now)); // CCW circle → heading = -angle

      // police helicopter hovering around
      extra.push(plane('demoheli', 'DHBPA', 'EC35', null, 'D-HBPA', 'A7', [-600 + Math.cos(t * 0.1) * 400, 900 + Math.sin(t * 0.1) * 400], 600, 60, -(t * 0.1 * 180) / Math.PI, false, now));

      return { ...snapshot, aircraft: [...snapshot.aircraft, ...extra] };
   };
}

/** Stands from OSM parking_position ways: the stop point is the last node, nose along the last segment. */
export function standsFrom(airport) {
   return airport.lines
      .filter((l) => l.k === 'stand_line' && l.t?.ref)
      .map((l) => {
         const p = l.p, n = p.length;
         const dx = p[n - 2] - p[n - 4], dy = p[n - 1] - p[n - 3];
         return { ref: l.t.ref, x: p[n - 2], y: p[n - 1], heading: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360 };
      })
      .sort((a, b) => a.ref.localeCompare(b.ref));
}

function plane(hex, callsign, type, livery, reg, category, pos, alt, speed, heading, ground, now, climb = 0) {
   return { hex, callsign, reg, type, desc: `${type} (demo)`, category, pos, alt, ground, speed, heading: ((heading % 360) + 360) % 360, climb, seenAt: now, flight: null, route: null, livery, source: 'demo' };
}
