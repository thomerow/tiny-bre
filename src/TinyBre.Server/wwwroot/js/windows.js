// Lit windows at dusk and at night, projected onto the building walls by the material.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';

// Lit windows for the buildings at dusk and at night, without extra geometry: the building
// material projects a window grid onto every wall (layout per building category) and lights a
// share of the windows. Each window has a fixed random value and is lit while that value is
// below the share for its category, so windows go dark one by one as the evening goes on.
// Far away, where the grid is finer than a pixel, it fades into an even glow.

/** Building categories by index, as in buildings.json. */
export const BUILDING_CATEGORIES = ['residential', 'small', 'work', 'public', 'transport', 'unknown'];
/** Added to the category on roof surfaces. */
export const ROOF = 10;

const MIN_WALL_AREA = 6; // m², largest triangle of a wall

/**
 * Adds the attribute `wdir` (vec2): the horizontal outward direction of the wall a vertex belongs
 * to, taken from its largest triangle so that it is the same all over a wall even where the
 * polygon is not quite planar; (0, 0) on roofs, other non-vertical faces and small faces.
 * @param {THREE.BufferGeometry} geo Building geometry, indexed or not; changed in place.
 */
export function addWallDirections(geo) {
   const pos = geo.attributes.position.array;
   const n = geo.attributes.position.count;
   const index = geo.index?.array;
   const tris = index ? index.length / 3 : n / 3;
   const best = new Float32Array(n), dir = new Float32Array(n * 2);
   for (let t = 0; t < tris; t++) {
      const a = index ? index[3 * t] : 3 * t, b = index ? index[3 * t + 1] : 3 * t + 1, c = index ? index[3 * t + 2] : 3 * t + 2;
      const ux = pos[3 * b] - pos[3 * a], uy = pos[3 * b + 1] - pos[3 * a + 1], uz = pos[3 * b + 2] - pos[3 * a + 2];
      const vx = pos[3 * c] - pos[3 * a], vy = pos[3 * c + 1] - pos[3 * a + 1], vz = pos[3 * c + 2] - pos[3 * a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-6) continue;
      // small faces (dormer cheeks, steps in the roof) only get cut windows: leave them out
      const wall = Math.abs(ny) / len < 0.3 && len > 2 * MIN_WALL_AREA;
      const h = Math.hypot(nx, nz);
      for (const v of [a, b, c]) {
         if (len <= best[v]) continue;
         best[v] = len;
         dir[2 * v] = wall ? nx / h : 0;
         dir[2 * v + 1] = wall ? nz / h : 0;
      }
   }
   geo.setAttribute('wdir', new THREE.BufferAttribute(dir, 2));
}

/** Toon material with vertex colours and the window glow; set .userData.windows.update(). */
export function makeBuildingMaterial(stage) {
   const material = stage.toon(0xffffff, { vertexColors: true });
   const uniforms = {
      uGlow: { value: 0 },
      uShare: { value: new Float32Array(6) },
   };
   material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
         .replace('#include <common>', `#include <common>
            attribute float bcat;
            attribute vec2 wdir;
            varying vec3 vWPos;         // world position
            flat varying vec2 vWDir;    // wall direction of the triangle (one value, no interpolation)
            flat varying float vFace;   // id of the facade, for the random lit pattern
            varying float vBCat;`)
         .replace('#include <begin_vertex>', `#include <begin_vertex>
            {
               // the meshes are placed in world coordinates (identity model matrix)
               vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
               vWPos = wp;
               vWDir = wdir;
               vFace = floor(dot(wp.xz, wdir) * 0.25 + 0.5) + floor(atan(wdir.y, wdir.x) * 6.0 + 0.5) * 131.0;
               vBCat = bcat;
            }`);
      shader.fragmentShader = shader.fragmentShader
         .replace('#include <common>', `#include <common>
            uniform float uGlow;
            uniform float uShare[6];
            varying vec3 vWPos;
            flat varying vec2 vWDir;
            flat varying float vFace;
            varying float vBCat;
            float windowHash(vec3 p) {
               p = fract(p * vec3(0.1031, 0.1030, 0.0973));
               p += dot(p, p.yxz + 33.33);
               return fract((p.x + p.y) * p.z);
            }`)
         .replace('#include <opaque_fragment>', `
            if (uGlow > 0.001 && vBCat < 9.5 && dot(vWDir, vWDir) > 0.25) {
               int ci = int(vBCat + 0.5);
               // layout: floor height, column width, window width share, sill and lintel (share of floor), light colour
               float fh = 2.9, cw = 3.2, ww = 0.42, y0 = 0.36, y1 = 0.78;
               vec3 lc = vec3(1.0, 0.7, 0.36);
               if (ci == 2 || ci == 3) { fh = 3.6; cw = 1.9; ww = 0.78; y0 = 0.3; y1 = 0.8; lc = vec3(0.86, 0.93, 1.0); }
               if (ci == 4) { fh = 4.2; cw = 2.4; ww = 0.86; y0 = 0.18; y1 = 0.86; lc = vec3(1.0, 0.95, 0.84); }
               if (ci == 5) { cw = 3.6; }
               float share = ci == 1 ? 0.0 : uShare[ci];
               float u = dot(vWPos.xz, vec2(-vWDir.y, vWDir.x)) / cw, h = (vWPos.y - 0.6) / fh;
               vec2 f = fract(vec2(u, h));
               // one random value per window
               float lit = step(windowHash(vec3(floor(u), floor(h), vFace)), share);
               vec2 fw = fwidth(vec2(u, h));
               float mx = smoothstep(0.5 - ww * 0.5 - fw.x, 0.5 - ww * 0.5 + fw.x, f.x)
                            * (1.0 - smoothstep(0.5 + ww * 0.5 - fw.x, 0.5 + ww * 0.5 + fw.x, f.x));
               float my = smoothstep(y0 - fw.y, y0 + fw.y, f.y) * (1.0 - smoothstep(y1 - fw.y, y1 + fw.y, f.y));
               float mask = ci == 1 ? 0.0 : mx * my * step(0.0, h);
               float far = smoothstep(0.2, 0.55, max(fw.x, fw.y));
               float area = ci == 1 ? 0.0 : ww * (y1 - y0);
               float glow = mix(mask * lit, area * share, far);
               float dark = mix(mask * (1.0 - lit), area * (1.0 - share), far);
               outgoingLight = outgoingLight * (1.0 - 0.5 * dark * uGlow) + lc * glow * uGlow * 1.25;
            }
            #include <opaque_fragment>`);
   };
   material.userData.windows = {
      uniforms,
      /** glow: 0 (day) … 1 (dark); shares: lit share per category. */
      update(glow, shares) {
         uniforms.uGlow.value = glow;
         uniforms.uShare.value.set(shares);
      },
   };
   return material;
}

/**
 * Share of lit windows per category at a local time (minutes of day). quiet: the airport is in
 * its night rest, so the terminal is mostly dark.
 */
export function windowShares(minutes, quiet) {
   const h = minutes / 60;
   // piecewise linear over the day: [hour, share]
   const curve = (pts) => {
      for (let i = 0; i < pts.length - 1; i++) {
         const [h0, s0] = pts[i], [h1, s1] = pts[i + 1];
         if (h >= h0 && h <= h1) return s0 + (s1 - s0) * ((h - h0) / (h1 - h0 || 1));
      }
      return pts[pts.length - 1][1];
   };
   const home = curve([[0, 0.06], [5, 0.04], [6.5, 0.3], [8.5, 0.18], [15, 0.15], [18, 0.55], [21, 0.55], [23, 0.2], [24, 0.06]]);
   const work = curve([[0, 0.05], [6, 0.08], [7.5, 0.7], [17, 0.7], [19.5, 0.12], [24, 0.05]]);
   const pub = curve([[0, 0.04], [6.5, 0.06], [7.5, 0.6], [20, 0.55], [22, 0.08], [24, 0.04]]);
   const transport = quiet ? 0.18 : 0.7;
   return [home, 0, work, pub, transport, home * 0.8];
}
