// Bridges as 3D decks with ramps, parapets and piers.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { LINE_STYLE, ROAD_MARKING, MARKING_LINE_W } from './style.js';
import { markingsFor, miterNormal, pointKey } from './roads.js';

// Bridges (OSM bridge=*) as 3D decks: lifted above whatever they cross, with ramps where a
// bridge meets the ground road, parapets and piers. Lines handled here are left out of the
// flat ground (ground.js).

const OVER_TRAFFIC = 6.5;   // deck height per OSM layer above roads and railways (m)
const OVER_RIVER = 1.8;    // Bremen is flat: river bridges barely rise above the banks
const OVER_STREAM = 0.9;
const LOW = 0.6;            // bridges over nothing mapped (small culverts, field paths)
const BOARDWALK = 0.4;
const DECK = 1.3;           // deck thickness
const PARAPET_H = 0.9, PARAPET_W = 0.35;
const PIER_SPACING = 32;
const STEP = 6;             // densify bridge lines so ramps can bend smoothly

const CONCRETE = 0xd9d4cb, CONCRETE_SIDE = 0xc9c3b9, PIER = 0xbdb7ad;
const TRAFFIC = new Set(['motorway', 'trunk', 'link', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'pedestrian', 'track', 'path', 'rail', 'tram']);
const RIVER = new Set(['river', 'canal']);
const FOOT = new Set(['path', 'track', 'pedestrian']); // only these arch over water
const STREAM = new Set(['stream', 'ditch']);

/**
 * Whether an airport.json line is drawn as a bridge deck (rivers and streams on bridges, i.e. aqueducts, are not).
 * @param {{k: string, t?: object}} l Line with kind and tags.
 */
export const isBridge = (l) => l.t?.bridge && l.t.bridge !== 'no' && LINE_STYLE[l.k] && !RIVER.has(l.k) && !STREAM.has(l.k);

/** Finds bridges, how high each must be (what it crosses) and which ones form one structure. */
export function planBridges(data) {
   const bridges = data.lines.filter(isBridge);
   const layerOf = (l) => Math.max(1, parseFloat(l.t?.layer) || 1);

   // grid of all line segments a bridge could cross
   const CELL = 60, grid = new Map();
   const cellsOf = (x0, y0, x1, y1, fn) => {
      for (let cx = Math.floor(Math.min(x0, x1) / CELL); cx <= Math.floor(Math.max(x0, x1) / CELL); cx++) {
         for (let cy = Math.floor(Math.min(y0, y1) / CELL); cy <= Math.floor(Math.max(y0, y1) / CELL); cy++) fn(`${cx},${cy}`);
      }
   };
   for (const l of data.lines) {
      if (!TRAFFIC.has(l.k) && !RIVER.has(l.k) && !STREAM.has(l.k)) continue;
      for (let i = 0; i < l.p.length / 2 - 1; i++) {
         const s = [l.p[2 * i], l.p[2 * i + 1], l.p[2 * i + 2], l.p[2 * i + 3], l];
         cellsOf(s[0], s[1], s[2], s[3], (k) => { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); });
      }
   }

   const waterAreas = data.areas.filter((a) => a.k === 'water').map((a) => ({ rings: a.r, box: boundsOf(a.r) }));
   const clearance = new Map();
   for (const b of bridges) {
      const layer = layerOf(b);
      // road and rail bridges stay at road level unless they cross traffic (in flat Bremen they
      // barely rise over the water); foot bridges get a small arch
      const foot = FOOT.has(b.k);
      let h = !foot ? 0 : b.t.bridge === 'boardwalk' ? BOARDWALK : LOW;
      for (let i = 0; i < b.p.length / 2 - 1; i++) {
         const ax = b.p[2 * i], ay = b.p[2 * i + 1], bx = b.p[2 * i + 2], by = b.p[2 * i + 3];
         cellsOf(ax, ay, bx, by, (k) => {
            for (const [cx, cy, dx, dy, o] of grid.get(k) ?? []) {
               if (o === b) continue;
               if (isBridge(o) && layerOf(o) >= layer) continue; // same level or above: not under us
               if (!segmentsCross(ax, ay, bx, by, cx, cy, dx, dy)) continue;
               // road and rail decks rise only over roads and rails: a riverside path simply runs
               // under the flat deck (otherwise short river bridges become 6 m humps)
               if (TRAFFIC.has(o.k) && (foot || !FOOT.has(o.k))) h = Math.max(h, OVER_TRAFFIC * layer);
               else if (foot) h = Math.max(h, RIVER.has(o.k) ? OVER_RIVER : OVER_STREAM);
            }
         });
      }
      // rivers mapped as water areas (their centre lines are dropped in prep)
      if (foot && h < OVER_RIVER && crossesWater(b.p, waterAreas)) h = OVER_RIVER;
      clearance.set(b, h);
   }

   // sidewalks and cycle tracks on a flat road bridge stay flat with it
   const flatRoads = bridges.filter((b) => !FOOT.has(b.k) && clearance.get(b) === 0);
   for (const b of bridges) {
      if (!FOOT.has(b.k) || clearance.get(b) === 0) continue;
      const n = b.p.length / 2, mx = (b.p[0] + b.p[2 * n - 2]) / 2, my = (b.p[1] + b.p[2 * n - 1]) / 2;
      if (flatRoads.some((r) => distToPolyline(mx, my, r.p) < r.w / 2 + 6)) clearance.set(b, 0);
   }

   // bridge ways sharing an end point are one structure (OSM splits long viaducts)
   const parent = new Map(bridges.map((b) => [b, b]));
   const find = (b) => { while (parent.get(b) !== b) { parent.set(b, parent.get(parent.get(b))); b = parent.get(b); } return b; };
   const byEnd = new Map();
   for (const b of bridges) {
      for (const k of [pointKey(b.p[0], b.p[1]), pointKey(b.p[b.p.length - 2], b.p[b.p.length - 1])]) {
         if (byEnd.has(k)) parent.set(find(b), find(byEnd.get(k)));
         else byEnd.set(k, b);
      }
   }
   const chainHeight = new Map();
   for (const b of bridges) chainHeight.set(find(b), Math.max(chainHeight.get(find(b)) ?? 0, clearance.get(b)));
   const heightOf = new Map(bridges.map((b) => [b, chainHeight.get(find(b))]));

   return { lines: new Set(bridges), bridges, heightOf, box: data.box };
}

function boundsOf(rings) {
   const b = [Infinity, Infinity, -Infinity, -Infinity];
   for (const r of rings) for (let i = 0; i < r.length; i += 2) {
      b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]);
   }
   return b;
}

function inRing(x, y, r) {
   let c = false;
   for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
   }
   return c;
}

/** Whether the middle part of a line (not its ends on the banks) lies over a water area. */
function crossesWater(p, areas) {
   const n = p.length / 2;
   for (let i = 0; i < n - 1; i++) {
      for (const t of [0.25, 0.5, 0.75]) {
         const x = p[2 * i] + (p[2 * i + 2] - p[2 * i]) * t, y = p[2 * i + 1] + (p[2 * i + 3] - p[2 * i + 1]) * t;
         for (const a of areas) {
            if (x < a.box[0] || x > a.box[2] || y < a.box[1] || y > a.box[3]) continue;
            if (a.rings.filter((r) => inRing(x, y, r)).length % 2 === 1) return true;
         }
      }
   }
   return false;
}

function distToPolyline(x, y, p) {
   let best = Infinity;
   for (let i = 0; i < p.length / 2 - 1; i++) {
      const ax = p[2 * i], ay = p[2 * i + 1], dx = p[2 * i + 2] - ax, dy = p[2 * i + 3] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
   }
   return best;
}

/** Proper crossing (touching end points do not count: connected ways share them). */
function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
   const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
   const den = rx * sy - ry * sx;
   if (Math.abs(den) < 1e-9) return false;
   const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
   const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
   return t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99;
}

/**
 * Builds the bridge meshes. baseHeight(kind) is the height of that kind's flat road surface,
 * which the ramps run down to.
 */
export function buildBridges(plan, baseHeight, waterTop) {
   const group = new THREE.Group();
   group.name = 'bridges';
   if (plan.bridges.length === 0) return group;

   // --- densify and connect all bridge lines into one graph -----------------------------
   const paths = plan.bridges.map((l) => ({ l, pts: densify(l.p) }));
   const adj = new Map();
   const link = (a, b, d) => {
      if (!adj.has(a)) adj.set(a, []);
      if (!adj.has(b)) adj.set(b, []);
      adj.get(a).push([b, d]); adj.get(b).push([a, d]);
   };
   const endUse = new Map();
   for (const { pts } of paths) {
      for (let i = 0; i < pts.length - 1; i++) link(pointKey(pts[i].x, pts[i].y), pointKey(pts[i + 1].x, pts[i + 1].y), pts[i + 1].s - pts[i].s);
      for (const p of [pts[0], pts[pts.length - 1]]) { const k = pointKey(p.x, p.y); endUse.set(k, (endUse.get(k) ?? 0) + 1); }
   }
   // free ends (used by a single bridge way) are where the structure meets the ground, except
   // where the data was clipped at the model edge: there the deck is cut off at full height
   const [minX, minY, maxX, maxY] = plan.box;
   const onEdge = (p) => Math.min(Math.abs(p.x - minX), Math.abs(p.x - maxX), Math.abs(p.y - minY), Math.abs(p.y - maxY)) < 1;
   const edgeEnds = new Set();
   for (const { pts } of paths) for (const p of [pts[0], pts[pts.length - 1]]) if (onEdge(p)) edgeEnds.add(pointKey(p.x, p.y));
   const free = [...endUse].filter(([k, n]) => n === 1 && !edgeEnds.has(k)).map(([k]) => k);
   const distToEnd = dijkstra(adj, free);

   // --- heights and outlines -----------------------------------------------------------------
   for (const path of paths) {
      const { l, pts } = path;
      const H = plan.heightOf.get(l);
      const ramp = THREE.MathUtils.clamp(H * 9, 6, 70);
      // ends sit on their ground road, but never below water drawn as a line (rivers, ditches)
      const base = Math.max(baseHeight(l.k), waterTop + 0.03);
      for (const p of pts) {
         const d = distToEnd.get(pointKey(p.x, p.y)) ?? Infinity;
         const t = Math.min(1, d / ramp);
         p.rel = H * t * t * (3 - 2 * t);
         p.h = base + p.rel;
      }
      const flat = pts.flatMap((p) => [p.x, p.y]);
      pts.forEach((p, i) => { [p.nx, p.ny] = miterNormal(flat, i); });
      path.fillHalf = l.w / 2;
      path.half = path.fillHalf + (LINE_STYLE[l.k].casing ? 1.1 : 0.6) + PARAPET_W;
   }

   // parapets are left out where they would stand on another deck's carriageway at the same
   // level (slip roads merging into a bridge, ways crossing each other on one structure)
   const onOtherDeck = deckLookup(paths);

   // --- geometry ---------------------------------------------------------------------------
   const geo = new GeometryBuilder();
   fillGaps(paths.filter((p) => plan.heightOf.get(p.l) === 0), geo);
   for (const path of paths) {
      const { l, pts, fillHalf, half } = path;
      const style = LINE_STYLE[l.k];

      // segment filter: keep a segment's piece at lateral offset o unless it lies on another deck
      const keepAt = (o) => (i) => {
         const a = pts[i], b = pts[i + 1];
         const x = (a.x + b.x) / 2 + ((a.nx + b.nx) / 2) * o, y = (a.y + b.y) / 2 + ((a.ny + b.ny) / 2) * o;
         return !onOtherDeck(path, x, y, (a.h + b.h) / 2);
      };

      // deck top (concrete edge strips), road surface, parapets, outer faces
      geo.band(pts, -half, half, 0, CONCRETE, 'up');
      geo.band(pts, -fillHalf, fillHalf, 0.03, style.color, 'up');
      for (const side of [1, -1]) {
         const outer = side * half, inner = side * (half - PARAPET_W);
         const keep = keepAt(side * (half - PARAPET_W / 2));
         geo.wall(pts, inner, 0, PARAPET_H, CONCRETE, -side, keep);           // inner parapet face
         geo.band(pts, Math.min(inner, outer), Math.max(inner, outer), PARAPET_H, CONCRETE, 'up', null, keep);
         geo.wall(pts, outer, -DECK, PARAPET_H, CONCRETE_SIDE, side, keep);  // outer face incl. deck edge
      }

      // what runs on the deck
      if (l.k === 'rail') geo.band(pts, -l.w * 0.225, l.w * 0.225, 0.05, style.ties, 'up', [2.5, 2.5]);
      else if (l.k === 'tram') geo.band(pts, -l.w * 0.25, l.w * 0.25, 0.05, style.color, 'up');
      else {
         for (const m of markingsFor(l)) {
            geo.band(pts, m.off - MARKING_LINE_W / 2, m.off + MARKING_LINE_W / 2, 0.05, ROAD_MARKING, 'up', m.dash ? [m.dash, m.gap] : null, keepAt(m.off));
         }
      }

      // cut face where the deck leaves the model
      for (const [p, q] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
         if (!edgeEnds.has(pointKey(p.x, p.y)) || p.rel < 1) continue;
         const out = [p.x - q.x, p.y - q.y], ol = Math.hypot(...out) || 1;
         geo.cap(p, -half, half, -DECK, PARAPET_H, CONCRETE_SIDE, [out[0] / ol, 0, -out[1] / ol]);
      }

      // piers where the deck is high enough to need them
      const across = Math.min(half * 0.55, 4);
      for (let s = PIER_SPACING / 2; s < pts[pts.length - 1].s; s += PIER_SPACING) {
         const p = sampleAt(pts, s);
         if (p.rel > 3) geo.pier(p, 0.8, across, p.h - DECK);
      }
   }

   // same material as the flat ground, so asphalt on and off the bridge matches
   const mesh = new THREE.Mesh(geo.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
   mesh.name = 'bridge-decks';
   mesh.castShadow = mesh.receiveShadow = true;
   group.add(mesh);
   group.userData.deckAt = deckHeightLookup(paths);
   return group;
}

/**
 * Closes the water gaps between parallel flat decks of one crossing (carriageways, slip
 * roads, sidewalks and tram tracks are separate OSM ways): a slab between each pair of
 * neighbouring decks over the length they run side by side.
 */
function fillGaps(flat, geo) {
   const MAX_GAP = 12, MAX_ANGLE = Math.sin(THREE.MathUtils.degToRad(15));
   const chord = (p) => {
      const a = p.pts[0], b = p.pts[p.pts.length - 1], len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { a, ux: (b.x - a.x) / len, uy: (b.y - a.y) / len, len };
   };
   for (let i = 0; i < flat.length; i++) {
      const A = flat[i], ca = chord(A);
      for (let j = 0; j < flat.length; j++) {
         if (i === j) continue;
         const B = flat[j], cb = chord(B);
         if (Math.abs(ca.ux * cb.uy - ca.uy * cb.ux) > MAX_ANGLE) continue;
         const bEnd = { x: cb.a.x + cb.ux * cb.len, y: cb.a.y + cb.uy * cb.len };
         const along = (p) => (p.x - ca.a.x) * ca.ux + (p.y - ca.a.y) * ca.uy;
         const lateral = (p) => -(p.x - ca.a.x) * ca.uy + (p.y - ca.a.y) * ca.ux;
         const lat = (lateral(cb.a) + lateral(bEnd)) / 2;
         if (lat <= 0) continue; // each pair once: fill from A towards its left neighbour B
         const gap = lat - A.half - B.half;
         if (gap <= 0 || gap > MAX_GAP) continue;
         // over the length both decks run side by side, extended (a little) to the longer one so no
         // water wedge shows between their ends
         const b0 = Math.min(along(cb.a), along(bEnd)), b1 = Math.max(along(cb.a), along(bEnd));
         const o0 = Math.max(0, b0), o1 = Math.min(ca.len, b1);
         if (o1 - o0 < 2) continue;
         const s0 = Math.max(o0 - 15, Math.min(0, b0)), s1 = Math.min(o1 + 15, Math.max(ca.len, b1));
         const h = Math.min(A.pts[0].h, B.pts[0].h) - 0.01;
         const at = (s, o) => [ca.a.x + ca.ux * s - ca.uy * o, h, -(ca.a.y + ca.uy * s + ca.ux * o)];
         geo.quad(at(s0, A.half - 0.2), at(s1, A.half - 0.2), at(s1, lat - B.half + 0.2), at(s0, lat - B.half + 0.2), CONCRETE, [0, 1, 0]);
      }
   }
}

/**
 * (x, y, kinds) → height of the deck surface of a bridge of one of the given kinds at that
 * point, or null if there is none (used to run trams over their viaducts).
 */
/** (x, y, kinds) → deck height at the point for bridges of these line kinds (null: any), else null. */
function deckHeightLookup(paths) {
   const CELL = 30, grid = new Map();
   for (const path of paths) {
      const { pts } = path;
      for (let i = 0; i < pts.length - 1; i++) {
         const a = pts[i], b = pts[i + 1];
         const k = `${Math.floor((a.x + b.x) / 2 / CELL)},${Math.floor((a.y + b.y) / 2 / CELL)}`;
         if (!grid.has(k)) grid.set(k, []);
         grid.get(k).push([path, a, b]);
      }
   }
   return (x, y, kinds) => {
      let best = null, bestD = Infinity;
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let i = cx - 1; i <= cx + 1; i++) {
         for (let j = cy - 1; j <= cy + 1; j++) {
            for (const [path, a, b] of grid.get(`${i},${j}`) ?? []) {
               if (kinds && !kinds.includes(path.l.k)) continue;
               const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
               const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
               const d = Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
               if (d < path.half && d < bestD) { bestD = d; best = a.h + (b.h - a.h) * t + 0.03; }
            }
         }
      }
      return best;
   };
}

/** (path, x, y, h) → whether the point lies on the carriageway of another deck at about height h. */
function deckLookup(paths) {
   const CELL = 30, grid = new Map();
   for (const path of paths) {
      const { pts } = path;
      for (let i = 0; i < pts.length - 1; i++) {
         const a = pts[i], b = pts[i + 1], r = path.fillHalf;
         for (let cx = Math.floor((Math.min(a.x, b.x) - r) / CELL); cx <= Math.floor((Math.max(a.x, b.x) + r) / CELL); cx++) {
            for (let cy = Math.floor((Math.min(a.y, b.y) - r) / CELL); cy <= Math.floor((Math.max(a.y, b.y) + r) / CELL); cy++) {
               const k = `${cx},${cy}`;
               if (!grid.has(k)) grid.set(k, []);
               grid.get(k).push([path, a, b]);
            }
         }
      }
   }
   return (self, x, y, h) => {
      for (const [path, a, b] of grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []) {
         if (path === self) continue;
         const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
         const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
         if (Math.abs(a.h + (b.h - a.h) * t - h) > 1.5) continue;
         if (Math.hypot(x - a.x - dx * t, y - a.y - dy * t) < path.fillHalf + 0.3) return true;
      }
      return false;
   };
}

function densify(p) {
   const out = [{ x: p[0], y: p[1], s: 0 }];
   let s = 0;
   for (let i = 0; i < p.length / 2 - 1; i++) {
      const x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * i + 2], y1 = p[2 * i + 3];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1e-6) continue;
      const n = Math.max(1, Math.ceil(len / STEP));
      for (let k = 1; k <= n; k++) out.push({ x: x0 + ((x1 - x0) * k) / n, y: y0 + ((y1 - y0) * k) / n, s: s + (len * k) / n });
      s += len;
   }
   return out;
}

function sampleAt(pts, s) {
   for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (s <= b.s) {
         const t = (s - a.s) / Math.max(1e-6, b.s - a.s);
         const lerp = (k) => a[k] + (b[k] - a[k]) * t;
         const tx = b.x - a.x, ty = b.y - a.y, tl = Math.hypot(tx, ty) || 1;
         return { x: lerp('x'), y: lerp('y'), h: lerp('h'), rel: lerp('rel'), tx: tx / tl, ty: ty / tl };
      }
   }
   return pts[pts.length - 1];
}

/** Multi-source shortest path lengths over the bridge graph. */
function dijkstra(adj, sources) {
   const dist = new Map(sources.map((k) => [k, 0]));
   const heap = sources.map((k) => [0, k]);
   const push = (item) => {
      heap.push(item);
      for (let i = heap.length - 1; i > 0;) {
         const j = (i - 1) >> 1;
         if (heap[j][0] <= heap[i][0]) break;
         [heap[i], heap[j]] = [heap[j], heap[i]]; i = j;
      }
   };
   const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
         heap[0] = last;
         for (let i = 0; ;) {
            const l = 2 * i + 1, r = l + 1;
            let m = i;
            if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
            if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
            if (m === i) break;
            [heap[i], heap[m]] = [heap[m], heap[i]]; i = m;
         }
      }
      return top;
   };
   heap.sort((a, b) => a[0] - b[0]);
   while (heap.length) {
      const [d, k] = pop();
      if (d > (dist.get(k) ?? Infinity)) continue;
      for (const [n, w] of adj.get(k) ?? []) {
         const nd = d + w;
         if (nd < (dist.get(n) ?? Infinity)) { dist.set(n, nd); push([nd, n]); }
      }
   }
   return dist;
}

/** Vertex-coloured triangles with explicit facing (front faces point where asked). */
class GeometryBuilder {
   constructor() { this.pos = []; this.col = []; this.c = new THREE.Color(); }

   /** Quad from four three.js points; flipped if its normal does not point along `want`. */
   quad(a, b, c, d, hex, want) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * want[0] + ny * want[1] + nz * want[2] < 0) [b, d] = [d, b];
      this.c.setHex(hex);
      for (const p of [a, b, c, a, c, d]) { this.pos.push(...p); this.col.push(this.c.r, this.c.g, this.c.b); }
   }

   /**
    * Horizontal strip between lateral offsets o1…o2 (left normal), dz above the deck. With a
    * dash pattern [dash, gap] only the dashes are drawn.
    */
   band(pts, o1, o2, dz, hex, _up, dash = null, keep = null) {
      const up = [0, 1, 0];
      const corner = (p, o) => [p.x + p.nx * o, p.h + dz, -(p.y + p.ny * o)];
      for (let i = 0; i < pts.length - 1; i++) {
         if (keep && !keep(i)) continue;
         const a = pts[i], b = pts[i + 1];
         const pieces = dash ? dashPieces(a.s, b.s, dash) : [[0, 1]];
         for (const [t0, t1] of pieces) {
            const p0 = lerpPoint(a, b, t0), p1 = lerpPoint(a, b, t1);
            this.quad(corner(p0, o1), corner(p0, o2), corner(p1, o2), corner(p1, o1), hex, up);
         }
      }
   }

   /** Vertical face at lateral offset o from dz0 to dz1 relative to the deck, facing side (±1 = left/right). */
   wall(pts, o, dz0, dz1, hex, side, keep = null) {
      for (let i = 0; i < pts.length - 1; i++) {
         if (keep && !keep(i)) continue;
         const a = pts[i], b = pts[i + 1];
         const at = (p, dz) => [p.x + p.nx * o, Math.max(0, p.h + dz), -(p.y + p.ny * o)];
         const want = [a.nx * side, 0, -a.ny * side];
         this.quad(at(a, dz0), at(b, dz0), at(b, dz1), at(a, dz1), hex, want);
      }
   }

   /** Vertical face across the deck at p, from lateral o1 to o2 and dz0 to dz1 above the deck. */
   cap(p, o1, o2, dz0, dz1, hex, want) {
      const at = (o, dz) => [p.x + p.nx * o, p.h + dz, -(p.y + p.ny * o)];
      this.quad(at(o1, dz0), at(o2, dz0), at(o2, dz1), at(o1, dz1), hex, want);
   }

   /** Box pier centred on p (tangent tx/ty), from the ground up to top. */
   pier(p, halfAlong, halfAcross, top) {
      const nx = -p.ty, ny = p.tx;
      const c = (sa, sc) => [p.x + p.tx * halfAlong * sa + nx * halfAcross * sc, p.y + p.ty * halfAlong * sa + ny * halfAcross * sc];
      const faces = [[[1, -1], [1, 1], [p.tx, p.ty]], [[-1, 1], [-1, -1], [-p.tx, -p.ty]], [[1, 1], [-1, 1], [nx, ny]], [[-1, -1], [1, -1], [-nx, -ny]]];
      for (const [[a1, b1], [a2, b2], [wx, wy]] of faces) {
         const [x1, y1] = c(a1, b1), [x2, y2] = c(a2, b2);
         this.quad([x1, 0, -y1], [x2, 0, -y2], [x2, top, -y2], [x1, top, -y1], PIER, [wx, 0, -wy]);
      }
   }

   /** @returns {THREE.BufferGeometry} The collected faces with vertex colours and normals. */
   build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
      g.computeVertexNormals();
      g.computeBoundingSphere();
      return g;
   }
}

function lerpPoint(a, b, t) {
   const f = (k) => a[k] + (b[k] - a[k]) * t;
   return { x: f('x'), y: f('y'), h: f('h'), nx: f('nx'), ny: f('ny') };
}

/** Parts (as 0…1 of the segment) of [s0, s1] covered by dashes of a pattern starting at 0. */
function dashPieces(s0, s1, [dash, gap]) {
   const period = dash + gap, out = [], len = s1 - s0;
   if (len <= 0) return out;
   for (let start = Math.floor(s0 / period) * period; start < s1; start += period) {
      const a = Math.max(start, s0), b = Math.min(start + dash, s1);
      if (b > a) out.push([(a - s0) / len, (b - s0) / len]);
   }
   return out;
}
