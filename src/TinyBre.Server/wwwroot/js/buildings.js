// Building meshes: the LoD2 mesh from the prep tool and extruded OSM footprints outside Bremen.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { BUILDING_COLORS } from './style.js';
import { ringArea } from './meshbuilder.js';
import { BUILDING_CATEGORIES, ROOF, addWallDirections } from './windows.js';

/**
 * Loads the LoD2 mesh written by TinyBre.Prep.
 * buildings.bin: Int16[3·V] (x, y, h in decimetres) | Uint8[V] (category·2 + roof) | pad to 4 | Uint32[I]
 */
export async function loadLod2(material) {
   const [meta, buf] = await Promise.all([
      fetch('data/buildings.json').then((r) => r.json()),
      fetch('data/buildings.bin').then((r) => r.arrayBuffer()),
   ]);
   const V = meta.vertexCount, I = meta.indexCount;
   const q = new Int16Array(buf, 0, V * 3);
   const kinds = new Uint8Array(buf, V * 6, V);
   const idxOffset = Math.ceil((V * 7) / 4) * 4;
   const index = new Uint32Array(buf, idxOffset, I);

   const pos = new Float32Array(V * 3);
   const col = new Float32Array(V * 3);
   const bcat = new Float32Array(V); // category (+ROOF on roofs) for the lit windows
   const catIndex = meta.categories.map((name) => Math.max(0, BUILDING_CATEGORIES.indexOf(name)));
   const palette = meta.categories.map((name) => (BUILDING_COLORS[name] ?? BUILDING_COLORS.unknown).map((h) => new THREE.Color(h)));
   for (let i = 0; i < V; i++) {
      const x = q[3 * i] * meta.scale, y = q[3 * i + 1] * meta.scale, h = q[3 * i + 2] * meta.scale;
      pos[3 * i] = x; pos[3 * i + 1] = h; pos[3 * i + 2] = -y;
      const k = kinds[i];
      const c = palette[k >> 1][k & 1];
      col[3 * i] = c.r; col[3 * i + 1] = c.g; col[3 * i + 2] = c.b;
      bcat[i] = catIndex[k >> 1] + (k & 1 ? ROOF : 0);
   }

   const geo = new THREE.BufferGeometry();
   geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
   geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
   geo.setAttribute('bcat', new THREE.BufferAttribute(bcat, 1));
   geo.setIndex(new THREE.BufferAttribute(index, 1));
   geo.computeVertexNormals(); // vertices are per polygon, so normals stay flat
   addWallDirections(geo);
   geo.computeBoundingSphere();

   const mesh = new THREE.Mesh(geo, material);
   mesh.name = 'buildings-lod2';
   mesh.castShadow = mesh.receiveShadow = true;
   return mesh;
}

/** Simple extruded blocks for OSM buildings outside LoD2 coverage (Lower Saxony side). */
export function buildOsmBuildings(buildings, material) {
   const pos = [], col = [], cat = [];
   const wallC = new THREE.Color(), roofC = new THREE.Color();
   let wallCat = 0;
   const push = (c, ...pts) => {
      for (const p of pts) { pos.push(...p); col.push(c.r, c.g, c.b); cat.push(c === roofC ? wallCat + ROOF : wallCat); }
   };

   for (const b of buildings) {
      const r = b.r.slice();
      if (ringArea(r) < 0) reverseRing(r); // make CCW
      const kind = /garage|shed|carport|roof|hut/.test(b.k) ? 'small' : /industrial|warehouse|commercial|retail|hangar/.test(b.k) ? 'work' : 'residential';
      const [wallHex, roofHex] = BUILDING_COLORS[kind];
      wallC.setHex(wallHex); roofC.setHex(roofHex);
      wallCat = BUILDING_CATEGORIES.indexOf(kind);
      const h = b.h;
      const n = r.length / 2;
      for (let i = 0; i < n; i++) {
         const j = (i + 1) % n;
         const ax = r[2 * i], ay = r[2 * i + 1], bx = r[2 * j], by = r[2 * j + 1];
         // wall quad, outward facing for a CCW ring
         push(wallC, [ax, 0, -ay], [bx, 0, -by], [bx, h, -by]);
         push(wallC, [ax, 0, -ay], [bx, h, -by], [ax, h, -ay]);
      }
      const contour = [];
      for (let i = 0; i < r.length; i += 2) contour.push(new THREE.Vector2(r[i], r[i + 1]));
      for (let [a, bI, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
         const A = contour[a], B = contour[bI], C = contour[c];
         if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0) [bI, c] = [c, bI]; // face up
         push(roofC, [A.x, h, -A.y], [contour[bI].x, h, -contour[bI].y], [contour[c].x, h, -contour[c].y]);
      }
   }

   const geo = new THREE.BufferGeometry();
   geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
   geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
   geo.setAttribute('bcat', new THREE.Float32BufferAttribute(cat, 1));
   geo.computeVertexNormals();
   addWallDirections(geo);
   const mesh = new THREE.Mesh(geo, material);
   mesh.name = 'buildings-osm';
   mesh.castShadow = mesh.receiveShadow = true;
   return mesh;
}

function reverseRing(r) {
   for (let i = 0, j = r.length - 2; i < j; i += 2, j -= 2) {
      [r[i], r[j]] = [r[j], r[i]];
      [r[i + 1], r[j + 1]] = [r[j + 1], r[i + 1]];
   }
}
