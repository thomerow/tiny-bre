// Mesh building helpers: coordinate conversion, merged flat geometry and polygon utilities.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';

/**
 * Converts local data coordinates (x east, y north, h up) into three.js coordinates, which are
 * y-up with -z = north.
 * @returns {number[]} [x, y, z] for three.js.
 * @example
 * mesh.position.set(...toThree(x, y, GROUND_TOP));
 */
export const toThree = (x, y, h = 0) => [x, h, -y];

/**
 * Accumulates flat, vertex-coloured triangles (polygons and thick lines) and turns
 * them into one BufferGeometry. Merging everything into a handful of meshes keeps
 * the draw-call count tiny even with thousands of OSM features.
 */
export class FlatBuilder {
   /** Starts empty; add shapes with the methods below, then call build(). */
   constructor() {
      this.pos = [];
      this.col = [];
      this._c = new THREE.Color();
   }

   _color(hex) {
      this._c.setHex(hex);
      return [this._c.r, this._c.g, this._c.b];
   }

   _tri(ax, ay, bx, by, cx, cy, h, rgb) {
      // must be counter-clockwise in (x, y) so it faces up after the (x, y) → (x, -z) flip
      if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0) { [bx, cx] = [cx, bx]; [by, cy] = [cy, by]; }
      this.pos.push(ax, h, -ay, bx, h, -by, cx, h, -cy);
      this.col.push(...rgb, ...rgb, ...rgb);
   }

   /** Polygon with optional holes; rings are flat [x0, y0, x1, y1, …] arrays. */
   polygon(outer, holes, h, hex) {
      const rgb = this._color(hex);
      const contour = toVec2(outer);
      const holeVecs = holes.map(toVec2);
      if (contour.length < 3) return;
      if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
      for (const hv of holeVecs) if (!THREE.ShapeUtils.isClockWise(hv)) hv.reverse();
      const all = contour.concat(...holeVecs);
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, holeVecs)) {
         this._tri(all[a].x, all[a].y, all[b].x, all[b].y, all[c].x, all[c].y, h, rgb);
      }
   }

   /** Thick polyline with round joins and caps. pts = flat [x0, y0, …]. */
   line(pts, width, h, hex, { caps = true, joins = true } = {}) {
      const rgb = this._color(hex);
      const hw = width / 2;
      const n = pts.length / 2;
      for (let i = 0; i < n - 1; i++) {
         const x0 = pts[2 * i], y0 = pts[2 * i + 1], x1 = pts[2 * i + 2], y1 = pts[2 * i + 3];
         const dx = x1 - x0, dy = y1 - y0;
         const len = Math.hypot(dx, dy);
         if (len < 1e-6) continue;
         const nx = (-dy / len) * hw, ny = (dx / len) * hw;
         this._tri(x0 - nx, y0 - ny, x1 - nx, y1 - ny, x1 + nx, y1 + ny, h, rgb);
         this._tri(x0 - nx, y0 - ny, x1 + nx, y1 + ny, x0 + nx, y0 + ny, h, rgb);
      }
      if (width < 1.5) return; // discs are invisible at this size anyway
      for (let i = 0; i < n; i++) {
         const isEnd = i === 0 || i === n - 1;
         if ((isEnd && caps) || (!isEnd && joins)) this.disc(pts[2 * i], pts[2 * i + 1], hw, h, hex);
      }
   }

   /** Dashed line along a polyline. */
   dashed(pts, width, dash, gap, h, hex) {
      const period = dash + gap;
      let walked = 0; // distance along the whole polyline at the start of the current segment
      for (let i = 0; i < pts.length / 2 - 1; i++) {
         const x0 = pts[2 * i], y0 = pts[2 * i + 1], x1 = pts[2 * i + 2], y1 = pts[2 * i + 3];
         const len = Math.hypot(x1 - x0, y1 - y0);
         if (len < 1e-6) continue;
         const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
         // first dash start at or before this segment, in segment-local distance
         let t = Math.floor(walked / period) * period - walked;
         for (; t < len; t += period) {
            const a = Math.max(t, 0), b = Math.min(t + dash, len);
            if (b > a) this.line([x0 + ux * a, y0 + uy * a, x0 + ux * b, y0 + uy * b], width, h, hex, { caps: false, joins: false });
         }
         walked += len;
      }
   }

   /**
    * Filled circle (a regular polygon) lying flat at height h.
    * @param {number} x Centre east in local metres.
    * @param {number} y Centre north in local metres.
    * @param {number} r Radius in metres.
    * @param {number} h Height of the surface.
    * @param {number} hex Colour as sRGB hex.
    * @param {number} [segments=10] Number of polygon sides.
    */
   disc(x, y, r, h, hex, segments = 10) {
      const rgb = this._color(hex);
      for (let i = 0; i < segments; i++) {
         const a0 = (i / segments) * Math.PI * 2, a1 = ((i + 1) / segments) * Math.PI * 2;
         this._tri(x, y, x + Math.cos(a0) * r, y + Math.sin(a0) * r, x + Math.cos(a1) * r, y + Math.sin(a1) * r, h, rgb);
      }
   }

   /** Oriented rectangle centred at (x, y), long axis along angle (radians). */
   rect(x, y, length, width, angle, h, hex) {
      const ux = Math.cos(angle), uy = Math.sin(angle);
      const hl = length / 2;
      this.line([x - ux * hl, y - uy * hl, x + ux * hl, y + uy * hl], width, h, hex, { caps: false, joins: false });
   }

   /** @returns {THREE.BufferGeometry} All shapes added so far, with vertex colours and upward normals. */
   build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(this.pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      g.computeBoundingSphere();
      return g;
   }
}

/**
 * Converts a flat coordinate list into vectors.
 * @param {number[]} flat [x0, y0, x1, y1, …]
 * @returns {THREE.Vector2[]}
 */
export function toVec2(flat) {
   const out = [];
   for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i], flat[i + 1]));
   return out;
}

/** Signed area of a flat ring (positive = counter-clockwise). */
export function ringArea(flat) {
   let s = 0;
   for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) s += (flat[j] - flat[i]) * (flat[j + 1] + flat[i + 1]);
   return s / 2;
}

/**
 * Even-odd point-in-polygon test; the result for points on the boundary is arbitrary.
 * @param {number} x
 * @param {number} y
 * @param {number[]} flat Ring as [x0, y0, x1, y1, …], start point not repeated.
 * @returns {boolean}
 */
export function pointInRing(x, y, flat) {
   let inside = false;
   for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
      const xi = flat[i], yi = flat[i + 1], xj = flat[j], yj = flat[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
   }
   return inside;
}
