// Road marking layout and polyline helpers shared by the ground roads and the bridge decks.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import { LINE_STYLE, MARKING_DASH } from './style.js';

// Road marking layout (German style) and small polyline helpers shared by the flat ground
// roads (ground.js) and the 3D bridge decks (bridges.js).

const ONEWAY = new Set(['yes', '1', '-1']);
const EDGE_INSET = 0.5;       // edge lines sit this far inside the carriageway edge
const JUNCTION_TRIM = 9;      // metres of marking left out where a way ends at a junction

/**
 * Markings of a road line as lateral stripes: { off (m, + = left of travel direction),
 * dash, gap } with dash = 0 for a solid line. Empty for roads that carry none.
 */
export function markingsFor(l) {
   const style = LINE_STYLE[l.k];
   if (!style?.markings || l.w < 4) return [];
   const motorwayStyle = style.markings === 'motorway';
   const oneway = ONEWAY.has(l.t?.oneway) || l.k === 'motorway' || l.k === 'link';
   const tagged = parseInt(l.t?.lanes, 10);
   const lanes = tagged > 0 ? tagged : l.k === 'link' ? 1 : oneway && l.k !== 'motorway' ? 1 : 2;
   const [dash, gap] = MARKING_DASH[style.markings];
   const half = l.w / 2 - EDGE_INSET;
   const out = [];
   if (motorwayStyle) out.push({ off: half, dash: 0, gap: 0 }, { off: -half, dash: 0, gap: 0 });
   // lane lines evenly across the carriageway between the edge lines
   const laneW = (2 * half) / lanes;
   for (let i = 1; i < lanes; i++) out.push({ off: -half + i * laneW, dash, gap });
   return out;
}

/** Polyline offset sideways by d metres (+ = left), with mitred joins. */
export function offsetPolyline(p, d) {
   const n = p.length / 2;
   const out = new Array(p.length);
   for (let i = 0; i < n; i++) {
      const [nx, ny] = miterNormal(p, i);
      out[2 * i] = p[2 * i] + nx * d;
      out[2 * i + 1] = p[2 * i + 1] + ny * d;
   }
   return out;
}

/** Left normal at vertex i, scaled so offset lines stay parallel (limited at sharp corners). */
export function miterNormal(p, i) {
   const n = p.length / 2;
   const seg = (a) => {
      const dx = p[2 * a + 2] - p[2 * a], dy = p[2 * a + 3] - p[2 * a + 1];
      const len = Math.hypot(dx, dy) || 1;
      return [-dy / len, dx / len];
   };
   if (i === 0) return seg(0);
   if (i === n - 1) return seg(n - 2);
   const [ax, ay] = seg(i - 1), [bx, by] = seg(i);
   let mx = ax + bx, my = ay + by;
   const ml = Math.hypot(mx, my);
   if (ml < 1e-6) return [ax, ay];
   mx /= ml; my /= ml;
   const scale = Math.min(2, 1 / Math.max(0.5, mx * ax + my * ay));
   return [mx * scale, my * scale];
}

/** Part of a polyline between distance `from` (start) and `to` (from the start), or null. */
export function subPolyline(p, from, to) {
   if (to - from < 0.5) return null;
   const out = [];
   let walked = 0;
   for (let i = 0; i < p.length / 2 - 1; i++) {
      const x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * i + 2], y1 = p[2 * i + 3];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const a = walked, b = walked + len;
      if (b > from && a < to && len > 1e-6) {
         const t0 = Math.max(0, (from - a) / len), t1 = Math.min(1, (to - a) / len);
         if (out.length === 0) out.push(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0);
         out.push(x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1);
      }
      walked = b;
   }
   return out.length >= 4 ? out : null;
}

/**
 * Length of a polyline.
 * @param {number[]} p Flat [x0, y0, x1, y1, …] in metres.
 * @returns {number} Length in metres.
 */
export function polylineLength(p) {
   let s = 0;
   for (let i = 0; i < p.length / 2 - 1; i++) s += Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]);
   return s;
}

/**
 * Map key for a point, rounded to 0.1 m, so that way ends sharing an OSM node compare equal.
 * @returns {string}
 */
export const pointKey = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;

/**
 * For each line: how much marking to leave out at its start and end. A way end shared by
 * exactly two road ways is just a split of the same road (no gap); three or more meet at a
 * junction (gap so lines do not run across the crossing).
 */
export function junctionTrims(lines) {
   const ends = new Map();
   const count = (x, y) => ends.set(pointKey(x, y), (ends.get(pointKey(x, y)) ?? 0) + 1);
   for (const l of lines) {
      if (!LINE_STYLE[l.k]?.casing) continue; // roads only
      count(l.p[0], l.p[1]);
      count(l.p[l.p.length - 2], l.p[l.p.length - 1]);
   }
   const trim = (x, y) => ((ends.get(pointKey(x, y)) ?? 0) >= 3 ? JUNCTION_TRIM : 0);
   return (l) => [trim(l.p[0], l.p[1]), trim(l.p[l.p.length - 2], l.p[l.p.length - 1])];
}
