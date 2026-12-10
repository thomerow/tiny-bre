// The static ground of the diorama: areas, roads, markings, trees and the diorama base.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { FlatBuilder, pointInRing, ringArea } from './meshbuilder.js';
import { planBridges, buildBridges } from './bridges.js';
import { markingsFor, offsetPolyline, subPolyline, polylineLength, junctionTrims } from './roads.js';
import { LIGHT_LAYER } from './lights.js';
import { AREA_STYLE, LINE_STYLE, LAYER_HEIGHT, SUBLAYER_HEIGHT, ROAD_MARKING, MARKING_LINE_W, MARKING_WHITE, MARKING_YELLOW, SOIL, SOIL_DARK, shade } from './style.js';

const LINE_LAYER_BASE = 9;      // line layers sit above all area layers
const MARKING_LAYER = 20;
const OUTLINE_FACTOR = 0.78;    // area outline = fill colour darkened by this factor
const MAX_NESTING = 3;          // sublayers per layer: 0…3 × SUBLAYER_HEIGHT (+ outline) stays below the next layer
const LAYER_TOP = 0.09;         // offset for things that must cover every sublayer of a layer

/** Builds the static ground (areas, roads, markings, trees, diorama base) from airport.json. */
export function buildGround(data, toonMaterial) {
   const group = new THREE.Group();
   group.name = 'ground';
   const [minX, minY, maxX, maxY] = data.box;
   const fb = new FlatBuilder();
   const lh = (layer) => layer * LAYER_HEIGHT;

   // --- base -----------------------------------------------------------------
   fb.polygon([minX, minY, maxX, minY, maxX, maxY, minX, maxY], [], 0, AREA_STYLE.base.color);

   // --- areas, sorted by layer, larger first within a layer ------------------------
   const areas = data.areas
      .filter((a) => AREA_STYLE[a.k])
      .map((a) => ({ ...a, size: Math.abs(ringArea(a.r[0])) }))
      .sort((a, b) => AREA_STYLE[a.k].layer - AREA_STYLE[b.k].layer || b.size - a.size);
   assignNesting(areas);

   for (const a of areas) {
      const style = AREA_STYLE[a.k];
      const h = lh(style.layer) + a.nest * SUBLAYER_HEIGHT;
      const { outers, holes } = splitRings(a.r);
      for (const outer of outers) {
         const own = holes.filter((hole) => pointInRing(hole[0], hole[1], outer));
         fb.polygon(outer, own, h, style.color);
         // comic outline along the edge (slightly inset so neighbours don't double up)
         if (a.size > 200) fb.line([...outer, outer[0], outer[1]], 1.4, h + SUBLAYER_HEIGHT / 2, shade(style.color, OUTLINE_FACTOR), { caps: false });
      }
   }

   // --- lines (roads with casing, rails, water, aeroways) -----------------------------
   // bridges are built in 3D (bridges.js) instead of being painted on the ground
   const bridges = planBridges(data);
   const lines = data.lines.filter((l) => LINE_STYLE[l.k] && l.t?.tunnel !== 'yes' && l.t?.tunnel !== 'building_passage' && !bridges.lines.has(l));
   lines.sort((a, b) => LINE_STYLE[a.k].layer - LINE_STYLE[b.k].layer);

   // casings first so every road fill sits on top of every casing (clean junctions).
   // Minor roads ("under") are drawn below apron/taxiway areas: airside service roads
   // on the apron are just paint there, and the paved area should win.
   const baseOf = (s) => (s.under ? lh(5) + LAYER_TOP - 0.01 : lh(LINE_LAYER_BASE));
   // height of a line kind's fill (road surface)
   const fillHeight = (k) => {
      const s = LINE_STYLE[k];
      if (k === 'taxiway' || k === 'taxilane') return lh(7) + LAYER_TOP;
      if (k === 'runway' || k === 'stopway') return lh(8) + LAYER_TOP;
      return s.under ? lh(5) + LAYER_TOP : lh(LINE_LAYER_BASE + 1) + (s.layer - LINE_LAYER_BASE) * 0.01;
   };
   for (const l of lines) {
      const s = LINE_STYLE[l.k];
      if (s.casing) fb.line(l.p, l.w + 2.2, baseOf(s), s.casing);
   }
   for (const l of lines) {
      const s = LINE_STYLE[l.k];
      const w = Math.max(l.w, s.minWidth ?? 0);
      const h = fillHeight(l.k);
      if (l.k === 'rail') {
         fb.line(l.p, w, h, s.color);
         fb.dashed(l.p, w * 0.45, 2.5, 2.5, h + 0.005, s.ties);
      } else if (l.k === 'tram') {
         fb.line(l.p, w, h, shade(s.color, 0.8));
         fb.line(l.p, w * 0.5, h + 0.005, s.color);
      } else if (l.k === 'taxiway' || l.k === 'taxilane') {
         fb.line(l.p, w, lh(7) + LAYER_TOP, s.color); // on top of taxiway areas
      } else if (l.k === 'runway' || l.k === 'stopway') {
         fb.line(l.p, w, lh(8) + LAYER_TOP, s.color, { caps: false });
      } else {
         fb.line(l.p, w, h, s.color);
      }
   }

   // road markings just above their own road surface: higher-class roads (drawn 1 cm
   // higher) cover them at crossings; gaps at junction ends keep lines off the crossing
   const trimsOf = junctionTrims(lines);
   for (const l of lines) {
      const marks = markingsFor(l);
      if (marks.length === 0) continue;
      const [t0, t1] = trimsOf(l);
      const part = subPolyline(l.p, t0, polylineLength(l.p) - t1);
      if (!part) continue;
      const h = fillHeight(l.k) + 0.004;
      for (const m of marks) {
         const p = offsetPolyline(part, m.off);
         if (m.dash) fb.dashed(p, MARKING_LINE_W, m.dash, m.gap, h, ROAD_MARKING);
         else fb.line(p, MARKING_LINE_W, h, ROAD_MARKING, { caps: false, joins: false });
      }
   }

   // --- aeroway markings ---------------------------------------------------------------
   // Painted lines: their own mesh, left out of the ink pass. They float a little above the
   // pavement (layering), and that step would otherwise give them dark comic edges.
   const markH = lh(MARKING_LAYER);
   const mfb = new FlatBuilder();
   const decals = [];
   for (const l of data.lines) {
      if (l.k === 'taxiway' || l.k === 'taxilane') mfb.line(l.p, 0.8, markH, MARKING_YELLOW);
      if (l.k === 'stand_line') mfb.line(l.p, 0.6, markH, MARKING_YELLOW);
      if (l.k === 'runway' && l.t?.ref?.includes('/')) decals.push(...runwayMarkings(mfb, l, markH));
   }
   for (const p of data.points) {
      if (p.k === 'stand') mfb.disc(p.x, p.y, 1.6, markH, MARKING_YELLOW);
   }

   const groundMesh = new THREE.Mesh(fb.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
   groundMesh.name = 'ground-flat';
   groundMesh.receiveShadow = true;
   group.add(groundMesh);

   const markMesh = new THREE.Mesh(mfb.build(), groundMesh.material);
   markMesh.name = 'aeroway-markings';
   markMesh.receiveShadow = true;
   markMesh.layers.set(LIGHT_LAYER); // no ink edges
   group.add(markMesh);
   for (const d of decals) {
      d.traverse((o) => o.layers.set(LIGHT_LAYER));
      group.add(d);
   }

   const waterTop = Math.max(...['river', 'canal', 'stream', 'ditch'].map(fillHeight));
   const bridgeGroup = buildBridges(bridges, fillHeight, waterTop);
   group.add(bridgeGroup);
   // height of a line kind's surface at a point, on bridges included (for vehicles on tracks)
   group.userData.surfaceAt = (x, y, kind) => bridgeGroup.userData.deckAt?.(x, y, [kind]) ?? fillHeight(kind);
   // deck height at a point (any bridge with kinds = null), or null off the bridges
   group.userData.deckAt = (x, y, kinds = null) => bridgeGroup.userData.deckAt?.(x, y, kinds) ?? null;

   // --- diorama base -----------------------------------------------------------------
   group.add(dioramaBase(data.box));

   // --- trees ------------------------------------------------------------------------
   const trees = buildTrees(data, toonMaterial);
   group.add(trees);
   group.userData.trees = trees;

   return group;
}

/** Separates outer rings and holes: a ring inside another ring of the same feature is a hole. */
function splitRings(rings) {
   if (rings.length === 1) return { outers: rings, holes: [] };
   const outers = [], holes = [];
   rings.forEach((r, i) => {
      const insideOther = rings.some((o, j) => j !== i && Math.abs(ringArea(o)) > Math.abs(ringArea(r)) && pointInRing(r[0], r[1], o));
      (insideOther ? holes : outers).push(r);
   });
   return { outers, holes };
}

/** Paints threshold bars, designators, aiming points, centreline and edge lines. */
function runwayMarkings(fb, l, h) {
   const p = l.p;
   const ax = p[0], ay = p[1], bx = p[p.length - 2], by = p[p.length - 1];
   const len = Math.hypot(bx - ax, by - ay);
   const ux = (bx - ax) / len, uy = (by - ay) / len;     // along runway, from first to last point
   const nx = -uy, ny = ux;                               // to the left
   const w = l.w || 45;
   const angle = Math.atan2(uy, ux);
   const at = (s, o) => [ax + ux * s + nx * o, ay + uy * s + ny * o];

   // edge lines and dashed centreline (slightly exaggerated widths for the miniature look)
   fb.line([...at(0, w / 2 - 1), ...at(len, w / 2 - 1)], 1.2, h, MARKING_WHITE, { caps: false });
   fb.line([...at(0, -w / 2 + 1), ...at(len, -w / 2 + 1)], 1.2, h, MARKING_WHITE, { caps: false });
   fb.dashed([...at(80, 0), ...at(len - 80, 0)], 1.4, 30, 20, h, MARKING_WHITE);

   const [refA, refB] = l.t.ref.split('/');
   const decals = [];
   for (const [start, dir, ref] of [[0, 1, refA], [len, -1, refB]]) {
      // threshold "piano keys": 12 bars, 30 m long
      const bars = 12;
      const usable = w - 6;
      for (let i = 0; i < bars; i++) {
         const off = -usable / 2 + (usable / bars) * (i + 0.5) + (i >= bars / 2 ? 1.5 : -1.5);
         const [cx, cy] = at(start + dir * 21, off);
         fb.rect(cx, cy, 30, 1.8, angle, h, MARKING_WHITE);
      }
      // aiming point markers
      for (const side of [-1, 1]) {
         const [cx, cy] = at(start + dir * 370, side * 11);
         fb.rect(cx, cy, 45, 6, angle, h, MARKING_WHITE);
      }
      // touchdown zone bars (three pairs)
      for (const s of [150, 450, 600]) {
         for (const side of [-1, 1]) {
            const count = s === 150 ? 3 : s === 450 ? 2 : 1;
            for (let k = 0; k < count; k++) {
               const [cx, cy] = at(start + dir * s, side * (9 + k * 3));
               fb.rect(cx, cy, 22, 1.8, angle, h, MARKING_WHITE);
            }
         }
      }
      // designator, readable for an aircraft landing in direction `dir`
      const [dx, dy] = at(start + dir * 60, 0);
      decals.push(textDecal(ref, dx, dy, angle + (dir > 0 ? 0 : Math.PI), h + 0.01));
   }
   return decals;
}

/** Flat text decal lying on the ground; `angle` is the reading direction (local radians). */
function textDecal(text, x, y, angle, h) {
   const canvas = document.createElement('canvas');
   canvas.width = 256; canvas.height = 128;
   const ctx = canvas.getContext('2d');
   ctx.fillStyle = '#ffffff';
   ctx.font = 'bold 120px system-ui, sans-serif';
   ctx.textAlign = 'center';
   ctx.textBaseline = 'middle';
   ctx.fillText(text, 128, 70);
   const tex = new THREE.CanvasTexture(canvas);
   tex.colorSpace = THREE.SRGBColorSpace;
   tex.anisotropy = 4;
   const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
   // 9 m tall characters as on real runways (plane is 32 × 16 m)
   const mesh = new THREE.Mesh(new THREE.PlaneGeometry(32, 16), mat);
   mesh.rotation.x = -Math.PI / 2;
   // readable for the approaching aircraft: the top of the characters points in the landing
   // direction (rotation.z = θ turns the texture's "up" to the local direction θ + 90°)
   mesh.rotation.z = angle - Math.PI / 2;
   mesh.position.set(x, h, -y);
   mesh.renderOrder = 1;
   return mesh;
}

function dioramaBase([minX, minY, maxX, maxY]) {
   const depth = 70;
   const geo = new THREE.BoxGeometry(maxX - minX, depth, maxY - minY);
   // darker bottom band via vertex colours
   const colors = [];
   const pos = geo.attributes.position;
   const top = new THREE.Color(SOIL), bottom = new THREE.Color(SOIL_DARK);
   for (let i = 0; i < pos.count; i++) {
      const c = pos.getY(i) > 0 ? top : bottom;
      colors.push(c.r, c.g, c.b);
   }
   geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
   const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
   mesh.position.set((minX + maxX) / 2, -depth / 2 - 0.05, -(minY + maxY) / 2);
   mesh.name = 'diorama-base';
   return mesh;
}

const TREE_SPACING = { forest: 11, scrub: 16, park: 26, cemetery: 18 };
const MAX_SCATTER_PARK_M2 = 50_000;
const MASK_RES = 2; // metres per mask pixel

// Where scattered trees must not grow (areas by kind, lines get their width plus a margin)
const NO_TREE_AREAS = new Set(['water', 'pitch', 'parking', 'apron', 'taxiway', 'runway', 'helipad']);
const NO_TREE_LINE_MARGIN = 3;
const MASK_ALPHA_MIN = 16; // mask pixels with at most this alpha (of 255) count as empty

/**
 * Rasterises water, paved and built-up surfaces into a coarse mask (2D canvas) and returns
 * a lookup (x, y in local metres) → true if no tree should be placed there.
 */
function treeMask(data) {
   const [minX, minY, maxX, maxY] = data.box;
   const w = Math.ceil((maxX - minX) / MASK_RES), h = Math.ceil((maxY - minY) / MASK_RES);
   const canvas = document.createElement('canvas');
   canvas.width = w; canvas.height = h;
   const g = canvas.getContext('2d', { willReadFrequently: true });
   g.setTransform(1 / MASK_RES, 0, 0, -1 / MASK_RES, -minX / MASK_RES, maxY / MASK_RES); // y up
   g.fillStyle = g.strokeStyle = '#000';
   g.lineCap = g.lineJoin = 'round';

   const ringPath = (r) => {
      g.moveTo(r[0], r[1]);
      for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]);
      g.closePath();
   };
   const fillRings = (rings) => { g.beginPath(); rings.forEach(ringPath); g.fill('evenodd'); };

   for (const a of data.areas) if (NO_TREE_AREAS.has(a.k)) fillRings(a.r);
   for (const b of data.buildings ?? []) fillRings(b.r);
   for (const l of data.lines) {
      if (!LINE_STYLE[l.k] || l.k === 'stand_line') continue;
      g.lineWidth = Math.max(l.w, LINE_STYLE[l.k].minWidth ?? 0) + 2 * NO_TREE_LINE_MARGIN;
      g.beginPath();
      g.moveTo(l.p[0], l.p[1]);
      for (let i = 2; i < l.p.length; i += 2) g.lineTo(l.p[i], l.p[i + 1]);
      g.stroke();
   }

   const alpha = g.getImageData(0, 0, w, h).data;
   return (x, y) => {
      const px = Math.floor((x - minX) / MASK_RES), py = Math.floor((maxY - y) / MASK_RES);
      if (px < 0 || py < 0 || px >= w || py >= h) return true;
      // not > 0: Safari's fingerprinting protection may add a little noise to the read-back pixels
      return alpha[(py * w + px) * 4 + 3] > MASK_ALPHA_MIN;
   };
}

/**
 * Overlapping areas of the same layer (pitch inside a sports centre, commercial on farmland)
 * would sit at exactly the same height and z-fight. Each area gets a nesting level one above
 * the highest larger same-layer area it overlaps (areas arrive sorted larger first).
 */
function assignNesting(areas) {
   for (const a of areas) {
      const r = a.r[0];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < r.length; i += 2) {
         x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]);
         y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]);
      }
      a.bbox = [x0, y0, x1, y1];
      a.nest = 0;
   }
   for (let i = 0; i < areas.length; i++) {
      const a = areas[i], layer = AREA_STYLE[a.k].layer;
      for (let j = i - 1; j >= 0; j--) {
         const b = areas[j];
         if (AREA_STYLE[b.k].layer !== layer) break; // sorted by layer
         if (b.nest < a.nest) continue;              // cannot raise a any further
         if (!bboxOverlap(a.bbox, b.bbox) || !ringsOverlap(a.r[0], b.r[0])) continue;
         a.nest = Math.min(MAX_NESTING, b.nest + 1);
      }
   }
}

function bboxOverlap(a, b) {
   return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

/**
 * Cheap overlap test: some vertex of one ring lies inside the other. Vertices shared by both
 * rings (neighbouring areas glued along a common OSM border) are ignored, since a point on the
 * boundary gives an arbitrary inside/outside answer.
 */
function ringsOverlap(r1, r2) {
   const key = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
   const shared = new Set();
   for (let i = 0; i < r1.length; i += 2) shared.add(key(r1[i], r1[i + 1]));
   const common = new Set();
   for (let i = 0; i < r2.length; i += 2) { const k = key(r2[i], r2[i + 1]); if (shared.has(k)) common.add(k); }
   const test = (from, into) => {
      for (let i = 0; i < from.length; i += 2) {
         if (common.has(key(from[i], from[i + 1]))) continue;
         if (pointInRing(from[i], from[i + 1], into)) return true;
      }
      return false;
   };
   return test(r1, r2) || test(r2, r1);
}

/** Lollipop trees: OSM single trees plus a jittered scatter inside forests, scrub and small parks. */
function buildTrees(data, toonMaterial) {
   const spots = [];
   for (const p of data.points) if (p.k === 'tree') spots.push([p.x, p.y, 1]);

   // deterministic pseudo-random so the forest looks the same on every load
   let seed = 1234567;
   const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
   const blocked = treeMask(data);

   for (const a of data.areas) {
      const spacing = TREE_SPACING[a.k];
      if (!spacing) continue;
      const outer = a.r[0];
      // Large parks are mostly meadow (e.g. "Park Links der Weser", 176 ha incl. the Ochtum);
      // their woods are mapped separately in OSM.
      if (a.k === 'park' && Math.abs(ringArea(outer)) > MAX_SCATTER_PARK_M2) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < outer.length; i += 2) { x0 = Math.min(x0, outer[i]); x1 = Math.max(x1, outer[i]); y0 = Math.min(y0, outer[i + 1]); y1 = Math.max(y1, outer[i + 1]); }
      for (let x = x0; x <= x1; x += spacing) {
         for (let y = y0; y <= y1; y += spacing) {
            const px = x + (rnd() - 0.5) * spacing * 0.8, py = y + (rnd() - 0.5) * spacing * 0.8;
            const size = a.k === 'scrub' ? 0.6 : 0.8 + rnd() * 0.5;
            if (pointInRing(px, py, outer) && !blocked(px, py)) spots.push([px, py, size]);
         }
      }
   }

   const group = new THREE.Group();
   group.name = 'trees';
   const crownGeo = new THREE.IcosahedronGeometry(3.6, 1);
   const trunkGeo = new THREE.CylinderGeometry(0.45, 0.6, 4, 6);
   const crowns = new THREE.InstancedMesh(crownGeo, toonMaterial(0x58a84f), spots.length);
   const trunks = new THREE.InstancedMesh(trunkGeo, toonMaterial(0x7a5a3e), spots.length);
   const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
   const tint = new THREE.Color();
   spots.forEach(([x, y, k], i) => {
      s.setScalar(k);
      m.compose(v.set(x, 6.2 * k, -y), q, s);
      crowns.setMatrixAt(i, m);
      tint.setHex(0x58a84f).offsetHSL((rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.08);
      crowns.setColorAt(i, tint);
      m.compose(v.set(x, 2 * k, -y), q, s);
      trunks.setMatrixAt(i, m);
   });
   crowns.castShadow = trunks.castShadow = true;
   group.add(crowns, trunks);
   group.userData.spots = spots; // [x, y, scale] per instance
   group.userData.meshes = { crowns, trunks };
   return group;
}
