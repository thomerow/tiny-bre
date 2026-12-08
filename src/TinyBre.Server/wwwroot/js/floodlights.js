// Apron floodlight masts and their pools of light at night.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { LIGHT_LAYER } from './lights.js';
import { GROUND_TOP } from './style.js';
import { standsFrom } from './demo.js';
import { makeGlowMaterial, radialTexture } from './streetlights.js';

const EDGE_OUT = 4;      // m beyond the apron edge
const MAST_H = 28;       // m
const MERGE = 55;        // masts closer than this are merged
const POOL_R = 42;       // m, radius of the lit area
const POOL_AHEAD = 30;   // m from the mast towards the aircraft
const COLOR = 0xffe6c2;  // warm neutral white

/**
 * Apron floodlight masts. OSM has none here, so each stand gets one at the edge of the apron in
 * front of the aircraft's nose (or at the nearest edge), shared between neighbouring stands; the
 * floodlights shine back over the parked aircraft.
 */
export class ApronFloodlights {
   /**
    * @param {import('./scene.js').Stage} stage Stage the masts and light pools are added to.
    * @param {object} airport The airport.json data (stands and apron areas).
    */
   constructor(stage, airport) {
      this.stage = stage;
      this.masts = placeMasts(standsFrom(airport), airport.areas.filter((a) => a.k === 'apron'));
      this.group = new THREE.Group();
      this.group.name = 'apron-floodlights';
      stage.scene.add(this.group);
      if (!this.masts.length) return;
      this._buildMasts();
      this._buildPools();
      this._buildGlow();
   }

   _buildMasts() {
      const n = this.masts.length;
      const mat = this.stage.toon(0x7b8088);
      const mast = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.45, MAST_H, 8).translate(0, MAST_H / 2, 0), mat, n);
      // head: a frame of floodlights facing the apron, tilted down
      const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1.4, 3.2).rotateZ(-0.35), this.stage.toon(0x4a4f57), n);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      this.masts.forEach((t, i) => {
         q.identity();
         mast.setMatrixAt(i, m.compose(p.set(t.x, GROUND_TOP, -t.y), q, s));
         q.setFromAxisAngle(up, Math.atan2(t.dy, -t.dx)); // face the apron (towards -d)
         head.setMatrixAt(i, m.compose(p.set(t.x - t.dx * 0.6, GROUND_TOP + MAST_H, -(t.y - t.dy * 0.6)), q, s));
      });
      for (const mesh of [mast, head]) {
         mesh.instanceMatrix.needsUpdate = true;
         mesh.computeBoundingSphere();
         mesh.castShadow = true;
         this.group.add(mesh);
      }
      this.poles = [mast, head];
   }

   _buildPools() {
      this.poolMat = new THREE.MeshBasicMaterial({
         map: radialTexture([[0, 0.9], [0.45, 0.6], [0.8, 0.18], [1, 0]]), color: COLOR,
         transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
         polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false,
      });
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.poolMat, this.masts.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(POOL_R * 2, 1, POOL_R * 2), p = new THREE.Vector3();
      this.masts.forEach((t, i) => {
         mesh.setMatrixAt(i, m.compose(p.set(t.x - t.dx * POOL_AHEAD, GROUND_TOP + 0.06, -(t.y - t.dy * POOL_AHEAD)), q, s));
      });
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      mesh.layers.set(LIGHT_LAYER);
      this.group.add(mesh);
      this.pools = mesh;
   }

   _buildGlow() {
      const pos = new Float32Array(this.masts.length * 3), col = new Float32Array(this.masts.length * 3);
      const c = new THREE.Color(COLOR);
      this.masts.forEach((t, i) => {
         pos.set([t.x - t.dx * 1.0, GROUND_TOP + MAST_H - 0.6, -(t.y - t.dy * 1.0)], 3 * i);
         col.set([c.r, c.g, c.b], 3 * i);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.glowMat = makeGlowMaterial();
      const pts = new THREE.Points(geo, this.glowMat);
      pts.frustumCulled = false;
      pts.renderOrder = 5;
      pts.layers.set(LIGHT_LAYER);
      this.group.add(pts);
   }

   /** on: 0…1; viewHeight: visible world height in metres. */
   update(on, viewHeight) {
      if (!this.masts.length) return;
      const pxPerM = this.stage.renderer.domElement.clientHeight / viewHeight;
      for (const m of this.poles) m.visible = viewHeight < 1500;
      this.pools.visible = on > 0.001;
      this.poolMat.opacity = on * 0.38;
      this.glowMat.uniforms.on.value = on;
      this.glowMat.uniforms.px.value = THREE.MathUtils.clamp(9 * pxPerM, 6, 60) * Math.min(window.devicePixelRatio, 2);
   }
}

/** Masts behind the stands: { x, y, dx, dy } with (dx, dy) pointing from the apron towards the mast. */
function placeMasts(stands, aprons) {
   const edges = [];
   for (const a of aprons) for (const r of a.r) for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length;
      edges.push([r[i], r[i + 1], r[j], r[j + 1]]);
   }
   const masts = [];
   for (const s of stands) {
      const h = (s.heading * Math.PI) / 180;
      let dx = Math.sin(h), dy = Math.cos(h); // direction the aircraft faces on its stand
      // apron edge ahead of the nose, else the nearest edge
      let hit = rayToEdge(s.x, s.y, dx, dy, edges, 150);
      if (!hit) {
         hit = nearestOnEdge(s.x, s.y, edges);
         if (!hit) continue;
         const l = Math.hypot(hit.x - s.x, hit.y - s.y) || 1;
         dx = (hit.x - s.x) / l; dy = (hit.y - s.y) / l;
      }
      const x = hit.x + dx * EDGE_OUT, y = hit.y + dy * EDGE_OUT;
      const near = masts.find((m) => Math.hypot(m.x - x, m.y - y) < MERGE);
      if (near) {
         // merge: move the mast to the middle of the stands it serves
         near.n++;
         near.x += (x - near.x) / near.n; near.y += (y - near.y) / near.n;
         near.dx += (dx - near.dx) / near.n; near.dy += (dy - near.dy) / near.n;
      } else {
         masts.push({ x, y, dx, dy, n: 1 });
      }
   }
   for (const m of masts) { const l = Math.hypot(m.dx, m.dy) || 1; m.dx /= l; m.dy /= l; }
   return masts;
}

/** First crossing of the ray (x, y) + t·(dx, dy), 0 < t < max, with an edge. */
function rayToEdge(x, y, dx, dy, edges, max) {
   let best = null, bestT = max;
   for (const [ax, ay, bx, by] of edges) {
      const ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - x) * ey - (ay - y) * ex) / den, u = ((ax - x) * dy - (ay - y) * dx) / den;
      if (t > 1 && t < bestT && u >= 0 && u <= 1) { bestT = t; best = { x: x + dx * t, y: y + dy * t }; }
   }
   return best;
}

function nearestOnEdge(x, y, edges) {
   let best = null, bestD = Infinity;
   for (const [ax, ay, bx, by] of edges) {
      const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey || 1;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / l2));
      const px = ax + ex * u, py = ay + ey * u, d = Math.hypot(px - x, py - y);
      if (d < bestD) { bestD = d; best = { x: px, y: py }; }
   }
   return best;
}
