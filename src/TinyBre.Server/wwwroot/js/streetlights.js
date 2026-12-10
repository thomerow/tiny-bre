// Street lights along lit OSM ways: masts, glowing luminaires and pools of light.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { LIGHT_LAYER } from './lights.js';

const KINDS = {
   // kind: spacing (m), mast height (m), arm length (m), pool radius (m), style
   motorway:    { spacing: 45, height: 10, arm: 2.2, pool: 16, style: 'road' },
   trunk:       { spacing: 40, height: 9, arm: 2.0, pool: 15, style: 'road' },
   link:        { spacing: 40, height: 9, arm: 2.0, pool: 14, style: 'road' },
   primary:     { spacing: 36, height: 8, arm: 1.8, pool: 14, style: 'road' },
   secondary:   { spacing: 36, height: 8, arm: 1.8, pool: 13, style: 'road' },
   tertiary:    { spacing: 34, height: 7, arm: 1.5, pool: 12, style: 'road' },
   residential: { spacing: 32, height: 5.5, arm: 1.0, pool: 10, style: 'road' },
   unclassified:{ spacing: 34, height: 6, arm: 1.2, pool: 11, style: 'road' },
   service:     { spacing: 30, height: 5, arm: 0.8, pool: 9, style: 'road' },
   pedestrian:  { spacing: 24, height: 4, arm: 0, pool: 8, style: 'park' },
   path:        { spacing: 28, height: 4, arm: 0, pool: 7, style: 'park' },
   footway:     { spacing: 28, height: 4, arm: 0, pool: 7, style: 'park' },
   cycleway:    { spacing: 30, height: 4, arm: 0, pool: 7, style: 'park' },
};
const ASSUME_LIT = new Set(['residential', 'living_street']);
const MIN_GAP = 14; // lamps closer than this to another one are left out (junctions, parallel ways)

/** Lamp colours as sRGB hex: warm white LED (3000 K) and orange sodium vapour. */
export const LAMP_COLORS = { led: 0xffd9a0, sodium: 0xff9a3c };

/**
 * Street lights at night. OSM has hardly any single lamps here, but most ways carry lit=yes, so
 * lamps are placed along lit ways (residential streets without the tag count as lit) at typical
 * spacings. Three layers, each can be switched on or off (?lamps=pole,glow,pool):
 *   pole  – low-poly mast with arm and luminaire (only close up)
 *   glow  – glowing point at the luminaire, a soft halo that stays visible from far away
 *   pool  – a pool of light on the ground
 * Colour: ?lampColor=led (warm white, 3000 K) | sodium (orange) | mixed.
 */
export class StreetLights {
   /**
    * @param {import('./scene.js').Stage} stage Stage the lamps are added to.
    * @param {object} airport The airport.json data (lines with their lit tags).
    * @param {(x: number, y: number, kind: string) => number} surfaceAt Height of a line kind's surface at a local position, on bridge decks included.
    * @param {object} [options] Layers and look: pole, glow, pool (booleans), color ('led', 'sodium' or
    *   'mixed'), glowScale, and deckAt (bridge deck height lookup, so lamps on bridges stand on the deck).
    */
   constructor(stage, airport, surfaceAt, options = {}) {
      this.stage = stage;
      this.opt = {
         pole: true, glow: true, pool: true, color: 'led', glowScale: 1,
         ...options,
      };
      this.lamps = placeLamps(airport, surfaceAt, this.opt.deckAt);
      this.group = new THREE.Group();
      this.group.name = 'street-lights';
      stage.scene.add(this.group);
      this.on = 0;
      const colors = this.lamps.map((l, i) => new THREE.Color(this.opt.color === 'mixed'
         ? (hash(i) < 0.35 ? LAMP_COLORS.sodium : LAMP_COLORS.led) : LAMP_COLORS[this.opt.color] ?? LAMP_COLORS.led));
      if (this.opt.pole) this._buildPoles();
      if (this.opt.pool) this._buildPools(colors);
      if (this.opt.glow) this._buildGlow(colors);
   }

   _buildPoles() {
      const mat = this.stage.toon(0x5d636b);
      const make = (style) => {
         const parts = [];
         if (style === 'road') {
            parts.push(new THREE.CylinderGeometry(0.09, 0.14, 1, 6).translate(0, 0.5, 0));            // mast (scaled to height)
         } else {
            parts.push(new THREE.CylinderGeometry(0.07, 0.1, 1, 6).translate(0, 0.5, 0));
         }
         return mergeSimple(parts);
      };
      this.poleMeshes = [];
      for (const style of ['road', 'park']) {
         const lamps = this.lamps.filter((l) => l.style === style);
         if (!lamps.length) continue;
         // mast
         const mast = new THREE.InstancedMesh(make(style), mat, lamps.length);
         // arm + luminaire as a second instanced mesh (not scaled with the height)
         const headGeo = style === 'road'
            ? mergeSimple([
                  new THREE.BoxGeometry(1, 0.08, 0.08).translate(0.5, 0, 0),               // arm, scaled to its length
               ])
            : mergeSimple([new THREE.CylinderGeometry(0.28, 0.18, 0.45, 8).translate(0, 0.22, 0)]); // park lantern
         const head = new THREE.InstancedMesh(headGeo, mat, lamps.length);
         const lum = style === 'road' ? new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 0.16, 0.36), this.stage.toon(0x3a3f47), lamps.length) : null;
         const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
         lamps.forEach((l, i) => {
            p.set(l.x, l.base, -l.y); q.identity(); s.set(1, l.height, 1);
            mast.setMatrixAt(i, m.compose(p, q, s));
            const angle = Math.atan2(l.hy - l.y, l.hx - l.x); // towards the road
            q.setFromAxisAngle(up, angle);
            if (style === 'road') {
               p.set(l.x, l.base + l.height, -l.y); s.set(Math.max(0.01, l.arm), 1, 1);
               head.setMatrixAt(i, m.compose(p, q, s));
               p.set(l.hx, l.base + l.height - 0.08, -l.hy); s.set(1, 1, 1);
               lum.setMatrixAt(i, m.compose(p, q, s));
            } else {
               p.set(l.x, l.base + l.height, -l.y); s.set(1, 1, 1);
               head.setMatrixAt(i, m.compose(p, q, s));
            }
         });
         for (const mesh of [mast, head, lum]) {
            if (!mesh) continue;
            mesh.castShadow = false;
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
            this.group.add(mesh);
            this.poleMeshes.push(mesh);
         }
      }
   }

   _buildPools(colors) {
      const tex = radialTexture([[0, 1], [0.35, 0.55], [0.7, 0.15], [1, 0]]);
      this.poolMat = new THREE.MeshBasicMaterial({
         map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
         polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false,
      });
      const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      const mesh = new THREE.InstancedMesh(geo, this.poolMat, this.lamps.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      this.lamps.forEach((l, i) => {
         p.set(l.hx, l.ground + 0.08, -l.hy); s.set(l.pool * 2, 1, l.pool * 2);
         mesh.setMatrixAt(i, m.compose(p, q, s));
         mesh.setColorAt(i, colors[i]);
      });
      // pools on bridges end at the deck edges instead of hanging in the air beside the bridge:
      // per lamp the across-road direction and the deck's extent along it, from the luminaire
      const clip = new Float32Array(this.lamps.length * 4);
      this.lamps.forEach((l, i) => clip.set(l.clip ?? [1, 0, -1e4, 1e4], 4 * i));
      geo.setAttribute('poolClip', new THREE.InstancedBufferAttribute(clip, 4));
      this.poolMat.onBeforeCompile = (shader) => {
         shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
               attribute vec4 poolClip;
               varying float vPoolLat;
               flat varying vec2 vPoolSpan;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
               {
                  mat4 im = modelMatrix * instanceMatrix;
                  vec3 wp = (im * vec4(transformed, 1.0)).xyz, c = (im * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
                  vPoolLat = dot(wp.xz - c.xz, poolClip.xy);
                  vPoolSpan = poolClip.zw;
               }`);
         shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
               varying float vPoolLat;
               flat varying vec2 vPoolSpan;`)
            .replace('#include <opaque_fragment>', `{
                  float aa = fwidth(vPoolLat);
                  float keep = smoothstep(vPoolSpan.x - aa, vPoolSpan.x + aa, vPoolLat)
                                  * (1.0 - smoothstep(vPoolSpan.y - aa, vPoolSpan.y + aa, vPoolLat));
                  if (keep <= 0.0) discard;
                  outgoingLight *= keep;
               }
               #include <opaque_fragment>`);
      };
      this.poolMat.customProgramCacheKey = () => 'street-light-pool';
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      mesh.layers.set(LIGHT_LAYER); // no ink edges
      this.group.add(mesh);
      this.pools = mesh;
   }

   _buildGlow(colors) {
      const n = this.lamps.length;
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      this.lamps.forEach((l, i) => {
         pos.set([l.hx, l.ground + l.height - 0.25, -l.hy], 3 * i);
         pos[3 * i + 1] = l.base + l.height - 0.25;
         col.set([colors[i].r, colors[i].g, colors[i].b], 3 * i);
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.glowMat = makeGlowMaterial();
      const pts = new THREE.Points(geo, this.glowMat);
      pts.frustumCulled = false;
      pts.layers.set(LIGHT_LAYER);
      pts.renderOrder = 5;
      this.group.add(pts);
      this.glow = pts;
   }

   /**
    * Lets the lamps light up trees standing close to them: every tree instance gets the position
    * of its nearest luminaire, and the tree materials add a warm light from there.
    */
   lightTrees(trees) {
      const { spots, meshes } = trees?.userData ?? {};
      if (!spots?.length) return;
      const CELL = TREE_REACH, grid = new Map();
      for (const l of this.lamps) {
         const k = `${Math.floor(l.hx / CELL)},${Math.floor(l.hy / CELL)}`;
         if (!grid.has(k)) grid.set(k, []);
         grid.get(k).push(l);
      }
      const data = new Float32Array(spots.length * 4);
      let lit = 0;
      spots.forEach(([x, y], i) => {
         let best = null, bd = TREE_REACH;
         const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
         for (let a = cx - 1; a <= cx + 1; a++) {
            for (let b = cy - 1; b <= cy + 1; b++) {
               for (const l of grid.get(`${a},${b}`) ?? []) {
                  const d = Math.hypot(l.hx - x, l.hy - y);
                  if (d < bd) { bd = d; best = l; }
               }
            }
         }
         if (!best) return;
         data.set([best.hx, best.base + best.height, -best.hy, 1 - THREE.MathUtils.smoothstep(bd, TREE_REACH * 0.5, TREE_REACH)], 4 * i);
         lit++;
      });
      this.treeUniforms = { uLampOn: { value: 0 }, uLampColor: { value: new THREE.Color(LAMP_COLORS[this.opt.color] ?? LAMP_COLORS.led) } };
      for (const mesh of [meshes.crowns, meshes.trunks]) {
         mesh.geometry.setAttribute('lampPos', new THREE.InstancedBufferAttribute(data, 4));
         addLampLight(mesh.material, this.treeUniforms);
      }
      this.litTrees = lit;
   }

   /** on: 0…1 (switched by the twilight sensor), viewHeight: visible world height in metres. */
   update(on, viewHeight) {
      this.on = on;
      if (this.treeUniforms) this.treeUniforms.uLampOn.value = on;
      this.group.visible = on > 0.001 || !!this.poleMeshes;
      const close = viewHeight < 700;
      const pxPerM = this.stage.renderer.domElement.clientHeight / viewHeight;
      if (this.poleMeshes) for (const m of this.poleMeshes) m.visible = close;
      if (this.pools) {
         this.pools.visible = on > 0.001;
         this.poolMat.opacity = on * 0.55;
      }
      if (this.glow) {
         this.glowMat.uniforms.on.value = on;
         // a few metres across close up, never smaller than a couple of pixels far away
         const g = this.opt.glowScale;
         this.glowMat.uniforms.px.value = THREE.MathUtils.clamp(4.5 * g * pxPerM, 4 * g, 44 * g) * Math.min(window.devicePixelRatio, 2);
         this.glowMat.uniforms.halo.value = g > 1 ? 1.4 : 0.75;
      }
   }
}

const TREE_REACH = 11; // m: trees closer than this to a luminaire are lit by it

/** Adds a warm point light from the per-instance attribute lampPos (xyz, strength) to a toon material. */
function addLampLight(material, uniforms) {
   material.customProgramCacheKey = () => 'lamp-lit';
   material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
         .replace('#include <common>', `#include <common>
            attribute vec4 lampPos;
            varying vec3 vLampV;      // view space: from the surface to the luminaire
            varying float vLampK;`)
         .replace('#include <project_vertex>', `#include <project_vertex>
            vLampV = (viewMatrix * vec4(lampPos.xyz, 1.0)).xyz - mvPosition.xyz;
            vLampK = lampPos.w;`);
      shader.fragmentShader = shader.fragmentShader
         .replace('#include <common>', `#include <common>
            uniform float uLampOn;
            uniform vec3 uLampColor;
            varying vec3 vLampV;
            varying float vLampK;`)
         .replace('#include <opaque_fragment>', `
            if (uLampOn > 0.001 && vLampK > 0.001) {
               float dist = length(vLampV);
               float lam = dot(normal, vLampV / max(dist, 0.001));
               float band = 0.25 + 0.75 * smoothstep(0.1, 0.3, lam);   // toon: lit side and soft rest
               float fall = 1.0 / (1.0 + dist * dist * 0.025);
               // warm: the surface colour tinted towards the lamp colour
               vec3 lit = uLampColor * mix(diffuseColor.rgb, vec3(0.55), 0.3);
               outgoingLight += lit * band * fall * vLampK * uLampOn * 1.3;
            }
            #include <opaque_fragment>`);
   };
   material.needsUpdate = true;
}

/** Lamp positions along lit ways: { x, y (mast), hx, hy (luminaire), base, ground, height, arm, pool, style }. */
function placeLamps({ lines, areas, box }, surfaceAt, deckAt) {
   const lamps = [];
   const airside = airsideTest(areas, lines);
   const grid = new Map(), CELL = MIN_GAP;
   const near = (x, y) => {
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let i = cx - 1; i <= cx + 1; i++) {
         for (let j = cy - 1; j <= cy + 1; j++) {
            for (const l of grid.get(`${i},${j}`) ?? []) if (Math.hypot(l.x - x, l.y - y) < MIN_GAP) return true;
         }
      }
      return false;
   };
   const add = (lamp) => {
      const k = `${Math.floor(lamp.x / CELL)},${Math.floor(lamp.y / CELL)}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(lamp);
      lamps.push(lamp);
   };
   const [minX, minY, maxX, maxY] = box;
   // main roads first, so their lamps win at junctions
   const order = Object.keys(KINDS);
   const lit = lines
      .filter((l) => KINDS[l.k] && (!l.t?.tunnel || l.t.tunnel === 'no') && (l.t?.lit === 'yes' || (!l.t?.lit && ASSUME_LIT.has(l.k))))
      .sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k));
   for (const l of lit) {
      const spec = KINDS[l.k], p = l.p;
      const both = spec.style === 'road' && l.w >= 14;
      let carry = spec.spacing / 2, side = 1;
      for (let i = 0; i < p.length - 2; i += 2) {
         const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
         const len = Math.hypot(bx - ax, by - ay);
         if (len < 1e-6) continue;
         const tx = (bx - ax) / len, ty = (by - ay) / len, nx = ty, ny = -tx; // n: right-hand side
         for (let s = carry; s < len; s += spec.spacing) {
            const cx = ax + tx * s, cy = ay + ty * s;
            if (both) side = -side;
            const off = l.w / 2 + (spec.style === 'road' ? 0.8 : 0.6);
            const x = cx + nx * off * side, y = cy + ny * off * side;
            if (x < minX || x > maxX || y < minY || y > maxY || near(x, y) || airside(x, y)) continue;
            const arm = Math.min(spec.arm, off);
            const hx = x - nx * arm * side, hy = y - ny * arm * side;
            const ground = surfaceAt(cx, cy, l.k); // on bridges: the deck
            let clip = null;
            if (deckAt?.(cx, cy, [l.k]) != null) {
               // the pool is cut at the deck edges: across-road direction in world xz (z = -y) and
               // the deck's extent along it, relative to the luminaire
               const [lo, hi] = deckSpan(deckAt, cx, cy, nx, ny, ground);
               const lum = (off - arm) * side;
               clip = [nx, -ny, lo - lum, hi - lum];
            }
            add({ x, y, hx, hy, base: ground, ground, height: spec.height, arm, pool: spec.pool, style: spec.style, clip });
         }
         carry = ((carry - len) % spec.spacing + spec.spacing) % spec.spacing;
      }
   }
   return lamps;
}

/**
 * Extent of the bridge deck across a road at (x, y): the distances along (nx, ny) to the deck
 * edges on both sides, as [negative, positive]. Neighbouring decks at the same height (separate
 * carriageways, sidewalks; the gaps between them are filled) count as one deck.
 */
function deckSpan(deckAt, x, y, nx, ny, h) {
   const STEP = 0.25, MAX = 40, GAP = 12;
   const on = (t) => {
      const d = deckAt(x + nx * t, y + ny * t, null);
      return d != null && Math.abs(d - h) < 1.5;
   };
   const edge = (dir) => {
      let last = 0;
      for (let t = STEP; t <= MAX && t - last <= GAP; t += STEP) if (on(dir * t)) last = t;
      return dir * (last + STEP / 2);
   };
   return [edge(-1), edge(1)];
}

/**
 * (x, y) → whether the point is airside: inside the aerodrome, on an apron, taxiway, runway or
 * helipad area, or close to a taxiway or runway line. Aprons are lit by floodlight masts, not by street lights.
 */
function airsideTest(areas, lines) {
   const polys = areas.filter((a) => AIRSIDE_AREAS.has(a.k)).map((a) => {
      const rings = a.r, outer = rings[0];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < outer.length; i += 2) { x0 = Math.min(x0, outer[i]); x1 = Math.max(x1, outer[i]); y0 = Math.min(y0, outer[i + 1]); y1 = Math.max(y1, outer[i + 1]); }
      return { rings, x0, y0, x1, y1 };
   });
   const CELL = 40, grid = new Map();
   for (const l of lines.filter((l) => AIRSIDE_LINES.has(l.k))) {
      const p = l.p;
      for (let i = 0; i < p.length - 2; i += 2) {
         const k = `${Math.floor((p[i] + p[i + 2]) / 2 / CELL)},${Math.floor((p[i + 1] + p[i + 3]) / 2 / CELL)}`;
         if (!grid.has(k)) grid.set(k, []);
         grid.get(k).push([p[i], p[i + 1], p[i + 2], p[i + 3], (l.w ?? 0) / 2 + AIRSIDE_MARGIN]);
      }
   }
   return (x, y) => {
      for (const q of polys) {
         if (x < q.x0 || x > q.x1 || y < q.y0 || y > q.y1) continue;
         if (q.rings.reduce((inside, r) => inside !== inRing(r, x, y), false)) return true; // even-odd: holes stay out
      }
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let i = cx - 2; i <= cx + 2; i++) {
         for (let j = cy - 2; j <= cy + 2; j++) {
            for (const [ax, ay, bx, by, d] of grid.get(`${i},${j}`) ?? []) {
               const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
               const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
               if (Math.hypot(x - ax - dx * u, y - ay - dy * u) < d) return true;
            }
         }
      }
      return false;
   };
}
// the aerodrome area here covers the airside only (the terminal forecourt lies outside it)
const AIRSIDE_AREAS = new Set(['aerodrome', 'apron', 'taxiway', 'runway', 'helipad']);
const AIRSIDE_LINES = new Set(['taxiway', 'taxilane', 'runway', 'stopway']);
const AIRSIDE_MARGIN = 15;

function inRing(r, x, y) {
   let inside = false;
   for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
   }
   return inside;
}

function mergeSimple(geos) {
   if (geos.length === 1) return geos[0];
   const out = new THREE.BufferGeometry();
   const pos = [], nrm = [];
   for (const g of geos) {
      const n = g.index ? g.toNonIndexed() : g;
      pos.push(...n.attributes.position.array);
      nrm.push(...n.attributes.normal.array);
   }
   out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
   out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
   return out;
}

/** Additive point sprites: a bright core with a soft halo (uniforms on, px, halo). */
export function makeGlowMaterial() {
   return new THREE.ShaderMaterial({
      uniforms: { on: { value: 0 }, px: { value: 4 }, halo: { value: 0.75 } },
      vertexShader: /* glsl */ `
         attribute vec3 color;
         uniform float on, px;
         varying vec3 vColor;
         void main() {
            vColor = color;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            mv.z += 2.0; // a little towards the camera, so the luminaire does not hide the glow
            gl_Position = projectionMatrix * mv;
            gl_PointSize = on > 0.001 ? px : 0.0;
         }`,
      fragmentShader: /* glsl */ `
         uniform float on, halo;
         varying vec3 vColor;
         void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            float core = smoothstep(0.28, 0.04, r);
            float glow = exp(-r * r * 5.0) * halo;
            float a = (core * 1.3 + glow) * on;
            if (a < 0.01) discard;
            gl_FragColor = vec4(mix(vColor, vec3(1.0), core * 0.6) * a, 1.0); // additive: brightness linear in the falloff
         }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
   });
}

/**
 * Radial gradient texture for glows, light pools and shadow blobs; by default white, so the colour
 * comes from the material. Computed directly instead of drawn on a 2D canvas: Safari's fingerprinting
 * protection adds noise to canvas pixels, which shows as coloured speckles once the alpha is unpremultiplied.
 * @param {Array<[number, number]>} stops [offset 0…1, alpha] pairs from the centre outwards, offsets ascending.
 * @param {[number, number, number]} [rgb] sRGB colour (0…255) of the texels.
 * @returns {THREE.DataTexture}
 * @example
 * const pool = radialTexture([[0, 0.9], [0.5, 0.4], [1, 0]]);
 */
export function radialTexture(stops, rgb = [255, 255, 255]) {
   const N = 128, data = new Uint8Array(N * N * 4);
   for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
         const t = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2);
         let i = 1;
         while (i < stops.length - 1 && stops[i][0] < t) i++;
         const [t0, a0] = stops[i - 1], [t1, a1] = stops[i];
         const a = a0 + (a1 - a0) * THREE.MathUtils.clamp((t - t0) / (t1 - t0 || 1), 0, 1);
         data.set([...rgb, Math.round(a * 255)], 4 * (y * N + x));
      }
   }
   const tex = new THREE.DataTexture(data, N, N);
   tex.colorSpace = THREE.SRGBColorSpace;
   tex.magFilter = THREE.LinearFilter;
   tex.minFilter = THREE.LinearMipmapLinearFilter;
   tex.generateMipmaps = true;
   tex.needsUpdate = true;
   return tex;
}

function hash(i) {
   const s = Math.sin(i * 12.9898) * 43758.5453;
   return s - Math.floor(s);
}
