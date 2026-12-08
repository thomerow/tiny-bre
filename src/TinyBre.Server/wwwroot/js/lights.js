// Airfield lighting from OSM and the aircraft lights, plus the shared light material and layer.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { GROUND_TOP } from './style.js';

// Airfield lighting from OSM (aeroway=navigationaid). There is no public source for the real
// switching state, so it is simulated (see lighting.js): on at night/twilight or in poor
// visibility during operating hours, directional lights only for the landing direction in use.

export const LIGHT_LAYER = 1; // excluded from the normal/depth pass used for ink outlines

const COLORS = {
   white: 0xfff3cf,
   red: 0xff3b30,
   green: 0x3dff7a,
   blue: 0x4f86ff,
   yellow: 0xffd23f,
};

const RUNWAY_LANDING_HEADING = { '08': 88, '26': 268 };

const vertexShader = /* glsl */ `
   attribute vec3 color;
   attribute float dir;     // compass direction the light faces, -1 = omnidirectional
   attribute float seq;     // position in the sequenced-flasher run (0 = threshold … 1 = far end), -1 = none
   attribute float size;    // base size in CSS px
   attribute float blink;   // 0 steady, 1 beacon, 2 strobe
   uniform float on, activeDir, time, pixelRatio, scale, level, rabbit;
   varying vec3 vColor;
   varying float vAlpha;
   void main() {
      vColor = color;
      float vis = 1.0;
      if (dir >= 0.0) {
         float d = abs(mod(dir - activeDir + 540.0, 360.0) - 180.0);
         vis = d < 30.0 ? 1.0 : 0.0;
      }
      float boost = 1.0;
      if (seq >= 0.0 && rabbit > 0.5) {
         // "rabbit": a bright pulse running towards the threshold twice per second
         float phase = fract(time * 2.0);
         float flash = smoothstep(0.07, 0.0, abs((1.0 - seq) - phase));
         vColor += vec3(1.5) * flash;
         boost += flash * 1.2;
      }
      if (blink > 0.5 && blink < 1.5) vis *= step(0.55, fract(time * 1.1));               // beacon ~1 Hz
      if (blink > 1.5) { float f = fract(time * 0.9); vis *= step(f, 0.05) + step(0.12, f) * step(f, 0.17); } // double strobe
      vAlpha = vis * on * mix(0.45, 1.0, level);   // brightness stage set by the tower
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = vAlpha > 0.0 ? size * boost * pixelRatio * scale * mix(0.6, 1.0, level) : 0.0;
   }`;

const fragmentShader = /* glsl */ `
   uniform float glow;
   varying vec3 vColor;
   varying float vAlpha;
   void main() {
      float r = length(gl_PointCoord - 0.5) * 2.0;
      float core = smoothstep(0.45, 0.1, r);
      float halo = exp(-r * r * 5.0) * glow;
      float a = (core + halo) * vAlpha;
      if (a < 0.01) discard;
      gl_FragColor = vec4(vColor * (core * 1.4 + halo), a);
   }`;

/**
 * Point sprite material shared by the airfield and aircraft lights. Its uniforms are driven per
 * frame: on (0…1), level (brightness stage), rabbit (sequenced flashers running), activeDir (the
 * direction directional lights face, in degrees), time, scale and glow.
 * @returns {THREE.ShaderMaterial}
 */
export function makeLightMaterial() {
   return new THREE.ShaderMaterial({
      uniforms: {
         on: { value: 0 },
         activeDir: { value: 88 },
         time: { value: 0 },
         pixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
         scale: { value: 1 },
         level: { value: 1 },   // brightness stage 0…1
         rabbit: { value: 0 },  // sequenced flashers running
         glow: { value: 0.55 }, // strength of the soft halo around the core
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
   });
}

/** Builds point geometry from a list of { x, y (local), h, color, dir, seq, size, blink }. */
export function lightGeometry(list, localCoords = true) {
   const n = list.length;
   const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
   const dir = new Float32Array(n), seq = new Float32Array(n), size = new Float32Array(n), blink = new Float32Array(n);
   const c = new THREE.Color();
   list.forEach((l, i) => {
      if (localCoords) pos.set([l.x, l.h, -l.y], i * 3);
      else pos.set([l.x, l.y, l.z], i * 3);
      c.setHex(l.color);
      col.set([c.r, c.g, c.b], i * 3);
      dir[i] = l.dir ?? -1;
      seq[i] = l.seq ?? -1;
      size[i] = l.size ?? 6;
      blink[i] = l.blink ?? 0;
   });
   const g = new THREE.BufferGeometry();
   g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
   g.setAttribute('color', new THREE.BufferAttribute(col, 3));
   g.setAttribute('dir', new THREE.BufferAttribute(dir, 1));
   g.setAttribute('seq', new THREE.BufferAttribute(seq, 1));
   g.setAttribute('size', new THREE.BufferAttribute(size, 1));
   g.setAttribute('blink', new THREE.BufferAttribute(blink, 1));
   g.computeBoundingSphere();
   return g;
}

/** Airfield lights: runway, approach, threshold, taxiway edge and PAPI. */
export class AirfieldLights {
   /** @param {object} airport The airport.json data (runway, navigation aids, taxiways). */
   constructor(airport) {
      this.material = makeLightMaterial();
      const runway = airport.lines.find((l) => l.k === 'runway' && l.t?.ref === '08/26');
      const rp = runway?.p ?? [0, 0, 1, 0];
      const ax = rp[0], ay = rp[1], bx = rp[rp.length - 2], by = rp[rp.length - 1];
      const len = Math.hypot(bx - ax, by - ay);
      const ux = (bx - ax) / len, uy = (by - ay) / len;

      // longest approach-light run per direction, for the rabbit sequence
      const list = [];
      for (const p of airport.points) {
         if (p.k !== 'navaid') continue;
         const kind = p.t?.navigationaid;
         const colour = p.t?.['light:colour'];
         const dir = p.t?.['light:direction'] != null ? +p.t['light:direction'] : undefined;
         const base = { x: p.x, y: p.y, h: GROUND_TOP + 0.6, dir };
         switch (kind) {
            case 'als': {
               const along = (p.x - ax) * ux + (p.y - ay) * uy;
               const lateral = Math.abs(-(p.x - ax) * uy + (p.y - ay) * ux);
               const fromThreshold = along < 0 ? -along : along - len; // metres beyond the runway end
               const centre = colour !== 'red' && lateral < 2.5;
               list.push({ ...base, color: COLORS[colour] ?? COLORS.white, size: 8, seq: centre && fromThreshold > 300 ? Math.min(1, (fromThreshold - 300) / 600) : -1 });
               break;
            }
            case 'rwc': list.push({ ...base, color: COLORS.white, size: 5 }); break;
            case 'rwe': list.push({ ...base, color: colour === 'red' ? COLORS.red : COLORS.white, size: 7 }); break;
            case 'rwt': list.push({ ...base, color: COLORS[colour] ?? COLORS.green, size: 8 }); break;
            case 'txe': list.push({ ...base, color: COLORS.blue, size: 6 }); break;
            case 'papi':
               // four boxes across, two white over two red for a correct glide path
               for (let i = 0; i < 4; i++) list.push({ x: p.x + uy * (i * 9), y: p.y - ux * (i * 9), h: GROUND_TOP + 0.8, color: i < 2 ? COLORS.white : COLORS.red, size: 6 });
               break;
         }
      }
      this.points = new THREE.Points(lightGeometry(list), this.material);
      this.points.name = 'airfield-lights';
      this.points.frustumCulled = false;
      this.points.layers.set(LIGHT_LAYER);
   }

   /** on: 0…1; level: brightness stage 0…1; rabbit: sequenced flashers; runway: "08"/"26"; viewHeight drives the glow size. */
   update(time, { on, level = 1, rabbit = false, runway, viewHeight }) {
      const u = this.material.uniforms;
      u.time.value = time;
      u.on.value = on;
      u.level.value = level;
      u.rabbit.value = rabbit ? 1 : 0;
      const landing = RUNWAY_LANDING_HEADING[runway] ?? 268;
      u.activeDir.value = (landing + 180) % 360; // lights face the approaching aircraft
      u.scale.value = THREE.MathUtils.clamp(1600 / viewHeight, 1, 3.2);
   }
}

/** Navigation lights for one aircraft model, placed from its bounding box (model space). */
export function aircraftLights(model, material) {
   const n = model.userData.lamps;
   if (n?.left) {
      // positions from the model itself
      const at = ([x, y, z], color, size, blink = 0) => ({ x, y, z, color, size, blink });
      const pts = new THREE.Points(lightGeometry([
         at(n.left, COLORS.red, 7), at(n.right, COLORS.green, 7), at(n.tail, COLORS.white, 6),
         at(n.beacon, COLORS.red, 8, 1), at(n.left, 0xffffff, 11, 2), at(n.right, 0xffffff, 11, 2),
      ], false), material);
      pts.layers.set(LIGHT_LAYER);
      pts.frustumCulled = false;
      return pts;
   }
   const box = new THREE.Box3().setFromObject(model);
   const tipX = (box.min.x + box.max.x) / 2 - (box.max.x - box.min.x) * 0.12;
   const list = [
      { x: tipX, y: (box.min.y + box.max.y) / 2, z: box.min.z, color: COLORS.red, size: 5 },      // left wingtip
      { x: tipX, y: (box.min.y + box.max.y) / 2, z: box.max.z, color: COLORS.green, size: 5 },    // right wingtip
      { x: box.min.x, y: box.max.y * 0.55, z: 0, color: COLORS.white, size: 4 },                 // tail
      { x: (box.min.x + box.max.x) / 2, y: box.max.y * 0.62, z: 0, color: COLORS.red, size: 6, blink: 1 }, // beacon
      { x: tipX, y: (box.min.y + box.max.y) / 2, z: box.min.z, color: 0xffffff, size: 9, blink: 2 }, // strobes
      { x: tipX, y: (box.min.y + box.max.y) / 2, z: box.max.z, color: 0xffffff, size: 9, blink: 2 },
   ];
   const pts = new THREE.Points(lightGeometry(list, false), material);
   pts.layers.set(LIGHT_LAYER);
   pts.frustumCulled = false;
   return pts;
}
