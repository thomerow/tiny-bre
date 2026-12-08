// Trams from the Transitous trips, matched onto the OSM tracks and driven along them.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { t } from './i18n.js';
import { LIGHT_LAYER } from './lights.js';
import { makeGlowMaterial, radialTexture } from './streetlights.js';

const POLL_MS = 30000;
// Bremen GT8N-1 style: three sections joined by bellows, red cabs, light grey body
const CAR_LENS = [12.2, 10.6, 12.2], CAR_GAP = 0.7;
const WIDTH = 3.0, HEIGHT = 3.5;        // a bit wider than real (2.65 m) so trams read at a distance
const COLORS = {
   body: 0xdcd7d0, cab: 0xd7262e, skirt: 0x6b6f76, gear: 0x34373d, glass: 0x252c36, roof: 0xb7b6b8, roofBox: 0x6d7178,
   bellows: 0x34373d, light: 0xfff6c8, display: 0xffb020, pole: 0x6e737b,
};
const SHOW_BEFORE_DEP = 60000;          // waiting at the first stop of the data window
const SHOW_AFTER_ARR = 45000;           // standing at the last stop before disappearing
const SNAP_M = 9;                       // snap to OSM tracks within this distance
const ACCEL = 0.22;                     // share of a stop-to-stop run spent accelerating (and braking)
const RAIL_STEP = 2;                    // m between samples when matching a trip onto the tracks
const STAY_ON_TRACK = 0.6;              // weight of "continue on the track of the previous sample"
// largest bend between two sections: line tracks need up to ~30°, the tight curve into the
// depot ~47°; anything beyond is broken geometry, which must not fold the tram up
const MAX_JOINT = THREE.MathUtils.degToRad(50);
const FOLLOW = 4;                       // 1/s: how fast the shown position catches up with the timetable
const JUMP_M = 50;                      // larger differences are not eased but jumped
// lamps in the cab front (car-local, see carGeometry): headlights white at the front end of the
// first section, tail lights red at the rear end of the last one
const LAMP_X = CAR_LENS[0] / 2 + 0.9, LAMP_Y = 1.2, LAMP_Z = (WIDTH / 2) * 0.62;
const HEADLIGHT = 0xfff3d6, TAILLIGHT = 0xff2a1c;
const BEAM_LEN = 9, BEAM_W = 4.2;       // m: pool of the headlights on the track ahead

/**
 * Trams from /api/trams (Transitous): each trip is a chain of segments between stops with
 * departure/arrival times (real time where available). A tram runs along the segment polyline
 * with an acceleration/braking profile and waits at stops. The polyline is matched onto the OSM
 * tracks once per trip ("rail"); the three sections then ride as one jointed chain on that rail.
 */
export class Trams {
   /**
    * @param {import('./scene.js').Stage} stage Stage the trams are added to.
    * @param {object} airport The airport.json data (model extent and tram tracks).
    * @param {HTMLElement} labels Element that holds the line number labels.
    * @param {(x: number, y: number, kind: string) => number} surfaceAt Height of a line kind's surface at a local position, on bridge decks included.
    */
   constructor(stage, airport, labels, surfaceAt) {
      this.stage = stage;
      this.labels = labels;
      this.surfaceAt = surfaceAt;
      this.box = airport.box;
      this.group = new THREE.Group();
      this.group.name = 'trams';
      stage.scene.add(this.group);
      this.trams = new Map();     // trip id → { trip, path, cars, label, screen }
      this.clockOffset = 0;
      this.selected = null;
      this.onSelect = null;
      this._lastInfo = 0;
      this.tracks = new TrackIndex(airport.lines.filter((l) => l.k === 'tram' && l.t?.tunnel !== 'yes'));
      this.rails = new Map();     // path geometry key → rail, reused across polls
      this._lastTick = performance.now();
      this.mat = stage.toon(0xffffff, { vertexColors: true });
      this.geo = [carGeometry(CAR_LENS[0], 'head'), carGeometry(CAR_LENS[1], 'middle'), carGeometry(CAR_LENS[2], 'tail')];
      this._initLamps();
   }

   _initLamps() {
      const pts = (x, hex, k) => {
         const c = new THREE.Color(hex).multiplyScalar(k);
         const geo = new THREE.BufferGeometry();
         geo.setAttribute('position', new THREE.Float32BufferAttribute([x, LAMP_Y, -LAMP_Z, x, LAMP_Y, LAMP_Z], 3));
         geo.setAttribute('color', new THREE.Float32BufferAttribute([c.r, c.g, c.b, c.r, c.g, c.b], 3));
         return geo;
      };
      this.headGeo = pts(LAMP_X, HEADLIGHT, 1);
      this.tailGeo = pts(-LAMP_X, TAILLIGHT, 0.85);
      this.headMat = makeGlowMaterial();
      this.tailMat = makeGlowMaterial();
      this.beamMat = new THREE.MeshBasicMaterial({
         map: radialTexture([[0, 0.8], [0.5, 0.45], [1, 0]]), color: HEADLIGHT,
         transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
         polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false, opacity: 0,
      });
      // flat on the track, from just in front of the nose forwards
      this.beamGeo = new THREE.PlaneGeometry(BEAM_LEN, BEAM_W).rotateX(-Math.PI / 2).translate(LAMP_X + BEAM_LEN * 0.42, 0.06, 0);
      this.lampsOn = 0;
   }

   /** Head and tail lights; on: 0…1 (twilight sensor), viewHeight: visible world height in metres. */
   setLights(on, viewHeight) {
      this.lampsOn = on;
      const pxPerM = this.stage.renderer.domElement.clientHeight / viewHeight;
      const dpr = Math.min(window.devicePixelRatio, 2);
      this.headMat.uniforms.on.value = on;
      this.headMat.uniforms.px.value = THREE.MathUtils.clamp(2.2 * pxPerM, 3.5, 30) * dpr;
      this.headMat.uniforms.halo.value = 1.0;
      this.tailMat.uniforms.on.value = on * 0.9;
      this.tailMat.uniforms.px.value = THREE.MathUtils.clamp(1.7 * pxPerM, 3, 22) * dpr;
      this.tailMat.uniforms.halo.value = 0.9;
      this.beamMat.opacity = on * 0.5;
      for (const tram of this.trams.values()) tram.lamps.visible = on > 0.001;
   }

   /** Polls /api/trams now and every 30 s; a failed poll keeps the trams that are running. */
   start() {
      const poll = async () => {
         try {
            const data = await fetch('api/trams', { cache: 'no-store' }).then((r) => r.json());
            this.update(data);
         } catch (e) {
            console.warn('tram poll failed', e);
         }
      };
      poll();
      setInterval(poll, POLL_MS);
   }

   /**
    * Takes a new /api/trams response: adds new trips, updates running ones and removes the rest.
    * @param {{now: number, trips: object[]}} data
    */
   update(data) {
      this.clockOffset = data.now - Date.now();
      const seen = new Set();
      for (const trip of data.trips) {
         seen.add(trip.id);
         const tram = this.trams.get(trip.id);
         if (tram) { tram.trip = trip; tram.path = buildPath(trip); tram.rail = this._railFor(tram.path); }
         else this.trams.set(trip.id, this._create(trip));
      }
      for (const [id, tram] of this.trams) if (!seen.has(id)) this._remove(id, tram);
   }

   /** The path matched onto the tracks; only recomputed when the path geometry changes. */
   _railFor(path) {
      if (!path) return null;
      const p = path.pts, last = p[p.length - 1];
      const key = `${p.length}|${p[0].x.toFixed(1)},${p[0].y.toFixed(1)}|${last.x.toFixed(1)},${last.y.toFixed(1)}|${last.s.toFixed(1)}`;
      let rail = this.rails.get(key);
      if (!rail) {
         if (this.rails.size > 300) this.rails.clear();
         rail = buildRail(path, this.tracks);
         rail.key = key;
         this.rails.set(key, rail);
      }
      return rail;
   }

   _create(trip) {
      const root = new THREE.Group();
      const cars = [];
      for (const geo of this.geo) {
         const car = new THREE.Mesh(geo, this.mat);
         car.castShadow = car.receiveShadow = true;
         root.add(car);
         cars.push(car);
      }
      // lamps ride on the first and last section
      const head = new THREE.Points(this.headGeo, this.headMat), tail = new THREE.Points(this.tailGeo, this.tailMat);
      const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
      for (const o of [head, tail, beam]) { o.layers.set(LIGHT_LAYER); o.frustumCulled = false; o.renderOrder = 5; }
      beam.renderOrder = 3;
      cars[0].add(head, beam);
      cars[2].add(tail);
      const lamps = { set visible(v) { head.visible = tail.visible = beam.visible = v; } };
      lamps.visible = this.lampsOn > 0.001;
      root.visible = false;
      this.group.add(root);
      const label = document.createElement('div');
      label.className = 'tram-label';
      label.style.display = 'none';
      this.labels.appendChild(label);
      const path = buildPath(trip);
      return { trip, path, rail: this._railFor(path), root, cars, lamps, label, screen: null, state: null, shown: null, shownKey: null };
   }

   _remove(id, tram) {
      this.group.remove(tram.root);
      tram.label.remove();
      this.trams.delete(id);
      if (this.selected === id) this.select(null);
   }

   /** Call every frame. */
   tick() {
      const now = Date.now() + this.clockOffset;
      const tNow = performance.now(), dt = Math.min(0.25, (tNow - this._lastTick) / 1000);
      this._lastTick = tNow;
      const cam = this.stage.camera, el = this.stage.renderer.domElement;
      const w = el.clientWidth, h = el.clientHeight, v = new THREE.Vector3();
      const [minX, minY, maxX, maxY] = this.box;
      for (const [id, tram] of this.trams) {
         const st = tram.path && tram.rail && stateAt(tram.path, now);
         tram.state = st;
         const hide = () => { tram.root.visible = false; tram.label.style.display = 'none'; tram.screen = null; };
         if (!st) { hide(); continue; }
         // Ease towards the timetable position: real-time updates move it in steps. Never backwards
         // (the tram waits instead); a new path or a large difference is taken over directly.
         if (tram.shown === null || tram.shownKey !== tram.rail.key || Math.abs(st.s - tram.shown) > JUMP_M) tram.shown = st.s;
         else if (st.s > tram.shown) tram.shown += (st.s - tram.shown) * Math.min(1, dt * FOLLOW);
         tram.shownKey = tram.rail.key;
         const any = this._placeCars(tram, railS(tram.rail, tram.shown), minX, minY, maxX, maxY);
         if (!any) { hide(); continue; }
         tram.root.visible = true;
         // label above the middle car
         const mid = tram.cars[1].position;
         v.set(mid.x, mid.y + HEIGHT + 6, mid.z).project(cam);
         const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
         tram.screen = { x: sx, y: sy };
         const onScreen = v.x > -1.1 && v.x < 1.1 && v.y > -1.1 && v.y < 1.1;
         tram.label.style.display = onScreen ? '' : 'none';
         if (onScreen) {
            tram.label.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
            const text = t('tramLabel', tram.trip.line);
            if (tram.label.textContent !== text) tram.label.textContent = text;
            if (tram.trip.color && tram.label.dataset.color !== tram.trip.color) {
               tram.label.dataset.color = tram.trip.color;
               tram.label.style.setProperty('--line', tram.trip.color);
               tram.label.style.setProperty('--line-text', tram.trip.textColor ?? '#fff');
            }
            tram.label.classList.toggle('selected', this.selected === id);
         }
      }
      // keep the info card current (next stop, delay)
      if (this.selected && performance.now() - this._lastInfo > 1000) {
         this._lastInfo = performance.now();
         this.onSelect?.(this.info(this.selected));
      }
   }

   /**
    * Places the sections as a jointed chain: the head's front at rail distance s, every section a
    * chord of the rail, each one hanging at the joint of the one in front and bent against it by
    * at most MAX_JOINT. Returns whether any section is inside the model.
    */
   _placeCars(tram, s, minX, minY, maxX, maxY) {
      let any = false, ang = 0, back = null;
      tram.cars.forEach((car, i) => {
         const len = CAR_LENS[i];
         const front = i === 0 ? sampleAt(tram.rail, s) : { x: back.x - Math.cos(ang) * CAR_GAP, y: back.y - Math.sin(ang) * CAR_GAP };
         const rear = sampleAt(tram.rail, s - len);
         let a = Math.atan2(front.y - rear.y, front.x - rear.x);
         if (i > 0) {
            const bend = Math.atan2(Math.sin(a - ang), Math.cos(a - ang));
            if (Math.abs(bend) > MAX_JOINT) a = ang + Math.sign(bend) * MAX_JOINT;
         }
         back = { x: front.x - Math.cos(a) * len, y: front.y - Math.sin(a) * len };
         ang = a;
         const cx = (front.x + back.x) / 2, cy = (front.y + back.y) / 2;
         car.position.set(cx, this.surfaceAt(cx, cy, 'tram'), -cy);
         car.rotation.y = a;
         car.visible = cx >= minX && cx <= maxX && cy >= minY && cy <= maxY;
         any ||= car.visible;
         s -= len + CAR_GAP;
      });
      return any;
   }

   /** Screen-space pick: { id, d } of the closest tram label anchor within a finger radius. */
   pick(clientX, clientY) {
      const rect = this.stage.renderer.domElement.getBoundingClientRect();
      const x = clientX - rect.left, y = clientY - rect.top;
      let best = null, bestD = 40;
      for (const [id, tram] of this.trams) {
         if (!tram.screen || !tram.root.visible) continue;
         const d = Math.hypot(tram.screen.x - x, tram.screen.y + 14 - y);
         if (d < bestD) { bestD = d; best = id; }
      }
      return best ? { id: best, d: bestD } : null;
   }

   /**
    * Selects a tram (or clears the selection) and notifies onSelect with its info card data.
    * @param {string|null} id Trip id, or null to clear.
    */
   select(id) {
      this.selected = id;
      this._lastInfo = 0;
      this.onSelect?.(id ? this.info(id) : null);
   }

   /** Data for the info card. */
   info(id) {
      const tram = this.trams.get(id);
      if (!tram) return null;
      const segs = tram.trip.segments, st = tram.state;
      const seg = st ? segs[st.segment] : segs[0];
      const delayMs = st?.atStop ? seg.arr - seg.schedArr : seg.dep - seg.schedDep;
      return {
         kind: 'tram',
         id,
         line: tram.trip.line,
         realTime: tram.trip.realTime,
         atStop: st?.atStop ? seg.to : null,
         nextStop: st?.atStop ? segs[st.segment + 1]?.to ?? null : seg.to,
         towards: tram.trip.headsign ?? null,
         color: tram.trip.color,
         textColor: tram.trip.textColor,
         delayMin: Math.round(delayMs / 60000),
      };
   }

   /** @returns {object|undefined} The tram of a trip, if it is running. */
   get(id) { return this.trams.get(id); }
}

/** Joins the trip's segments into one polyline with distances and the stop times on it. */
function buildPath(trip) {
   const pts = [];          // { x, y, s }
   const stops = [];        // per segment: { s0, s1, dep, arr }
   let s = 0;
   for (const seg of trip.segments) {
      const p = seg.pts;
      if (pts.length) {
         // segments outside the requested area are missing: do not draw a line across the gap
         const last = pts[pts.length - 1];
         const jump = Math.hypot(p[0] - last.x, p[1] - last.y);
         if (jump > 60) return pts.length >= 2 ? { pts, stops, partial: true } : null;
      }
      const s0 = s;
      for (let i = 0; i < p.length; i += 2) {
         const x = p[i], y = p[i + 1];
         if (pts.length) {
            const last = pts[pts.length - 1];
            const d = Math.hypot(x - last.x, y - last.y);
            if (d < 0.05) continue;
            s += d;
         }
         pts.push({ x, y, s });
      }
      stops.push({ s0, s1: s, dep: seg.dep, arr: seg.arr });
   }
   return pts.length >= 2 ? { pts, stops } : null;
}

/** Where along its path a trip is at time `now`: { s, segment, atStop } or null when not shown. */
function stateAt(path, now) {
   const st = path.stops;
   if (!st.length || now < st[0].dep - SHOW_BEFORE_DEP) return null;
   if (now < st[0].dep) return { s: st[0].s0, segment: 0, atStop: false };
   for (let i = 0; i < st.length; i++) {
      const k = st[i];
      if (now < k.arr) {
         const f = Math.max(0, Math.min(1, (now - k.dep) / Math.max(1, k.arr - k.dep)));
         return { s: k.s0 + (k.s1 - k.s0) * profile(f), segment: i, atStop: false };
      }
      const next = st[i + 1];
      if (!next) return now < k.arr + SHOW_AFTER_ARR ? { s: k.s1, segment: i, atStop: true } : null;
      if (now < next.dep) return { s: k.s1, segment: i, atStop: true };
   }
   return null;
}

/** Distance share covered after time share f: accelerate, cruise, brake. */
function profile(f) {
   const a = ACCEL;
   if (f < a) return (0.5 * f * f) / (a * (1 - a));
   if (f < 1 - a) return (f - a / 2) / (1 - a);
   return 1 - (0.5 * (1 - f) ** 2) / (a * (1 - a));
}

/** Point and unit tangent at distance s (extrapolated straight beyond the ends). */
function sampleAt(path, s) {
   const p = path.pts;
   let i = 0;
   if (s <= 0) i = 0;
   else if (s >= p[p.length - 1].s) i = p.length - 2;
   else {
      let lo = 0, hi = p.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m].s <= s) lo = m; else hi = m; }
      i = lo;
   }
   const a = p[i], b = p[i + 1];
   const len = Math.max(1e-6, b.s - a.s), u = (s - a.s) / len;
   const tx = (b.x - a.x) / len, ty = (b.y - a.y) / len;
   return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, tx, ty };
}

/**
 * Matches the path onto the OSM tracks: samples it every RAIL_STEP metres, snaps each sample to a
 * track (staying on the track of the previous sample where possible, so the rail does not hop to
 * the other track or a branch at switches), drops backward steps and smooths it lightly. Where no
 * track is near, the path itself is used. Returns { pts: [{ x, y, s }], ps } with ps[i] the path
 * distance that rail point i belongs to.
 */
function buildRail(path, tracks) {
   const end = path.pts[path.pts.length - 1].s;
   const raw = [], ps = [];
   let dir = null; // direction of the rail so far; the path's own tangent is unreliable where it
                           // makes a short detour to a stop and back
   for (let s = 0; ; s = Math.min(s + RAIL_STEP, end)) {
      const p = sampleAt(path, s);
      const last = raw[raw.length - 1];
      const tx = dir ? dir.x : p.tx, ty = dir ? dir.y : p.ty;
      const near = last && { x: last.x + tx * RAIL_STEP, y: last.y + ty * RAIL_STEP };
      const q = tracks.snap(p.x, p.y, tx, ty, near) ?? { x: p.x, y: p.y };
      if (!last || (q.x - last.x) * tx + (q.y - last.y) * ty > 0.2 * RAIL_STEP) {
         raw.push(q); ps.push(s);
         // direction over the last ~6 m, so that single samples cannot turn it
         const from = raw[Math.max(0, raw.length - 4)];
         const dx = q.x - from.x, dy = q.y - from.y, l = Math.hypot(dx, dy);
         if (l > RAIL_STEP) dir = { x: dx / l, y: dy / l };
      }
      if (s >= end) break;
   }
   // moving average over five samples (8 m): evens out kinks at track joints and where the rail
   // switches between track and path; tram curves are wide enough that it barely cuts them
   const pts = [];
   for (let i = 0; i < raw.length; i++) {
      let x = raw[i].x, y = raw[i].y;
      if (i >= 2 && i < raw.length - 2) {
         x = 0; y = 0;
         for (let k = -2; k <= 2; k++) { x += raw[i + k].x; y += raw[i + k].y; }
         x /= 5; y /= 5;
      }
      const s = pts.length ? pts[pts.length - 1].s + Math.hypot(x - pts[pts.length - 1].x, y - pts[pts.length - 1].y) : 0;
      pts.push({ x, y, s });
   }
   if (pts.length < 2) pts.push({ x: pts[0].x + 1e-3, y: pts[0].y, s: 1e-3 });
   return { pts, ps: Float64Array.from(ps.length < 2 ? [0, 1e-3] : ps) };
}

/** Rail distance of path distance s (extrapolated 1:1 beyond the ends). */
function railS(rail, s) {
   const a = rail.ps, p = rail.pts, n = a.length;
   if (s <= a[0]) return p[0].s + (s - a[0]);
   if (s >= a[n - 1]) return p[n - 1].s + (s - a[n - 1]);
   let lo = 0, hi = n - 1;
   while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= s) lo = m; else hi = m; }
   return p[lo].s + (p[hi].s - p[lo].s) * ((s - a[lo]) / (a[hi] - a[lo]));
}

/** OSM tram tracks in a grid; snaps to the track on the right of the travel direction. */
class TrackIndex {
   /** @param {object[]} lines Tram track lines from airport.json. */
   constructor(lines) {
      this.cell = 25;
      this.grid = new Map();
      for (const l of lines) {
         const p = l.p;
         for (let i = 0; i < p.length - 2; i += 2) {
            const seg = [p[i], p[i + 1], p[i + 2], p[i + 3]];
            const x0 = Math.min(seg[0], seg[2]) - SNAP_M, x1 = Math.max(seg[0], seg[2]) + SNAP_M;
            const y0 = Math.min(seg[1], seg[3]) - SNAP_M, y1 = Math.max(seg[1], seg[3]) + SNAP_M;
            for (let cx = Math.floor(x0 / this.cell); cx <= Math.floor(x1 / this.cell); cx++) {
               for (let cy = Math.floor(y0 / this.cell); cy <= Math.floor(y1 / this.cell); cy++) {
                  const k = `${cx},${cy}`;
                  if (!this.grid.has(k)) this.grid.set(k, []);
                  this.grid.get(k).push(seg);
               }
            }
         }
      }
   }

   /** near: where the previous sample's track continues to; tracks close to it are preferred. */
   snap(x, y, tx, ty, near = null) {
      let best = null, bestScore = Infinity;
      for (const [ax, ay, bx, by] of this.grid.get(`${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`) ?? []) {
         const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
         if (len < 1e-6) continue;
         if (Math.abs((dx * tx + dy * ty) / len) < 0.7) continue; // not running our way (crossing track)
         const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (len * len)));
         const px = ax + dx * u, py = ay + dy * u;
         const d = Math.hypot(px - x, py - y);
         if (d > SNAP_M) continue;
         // right-hand running: prefer tracks to the right of the direction of travel
         const right = (px - x) * ty - (py - y) * tx; // > 0 when the track lies to the right
         let score = d - (right > 0.3 ? 4 : 0);
         if (near) score += STAY_ON_TRACK * Math.hypot(px - near.x, py - near.y);
         if (score < bestScore) { bestScore = score; best = { x: px, y: py }; }
      }
      return best;
   }
}

/**
 * One tram section as a single vertex-coloured geometry, centred on its origin with the length
 * along +x (forwards). kind: head (cab at +x), tail (cab at -x) or middle (pantograph).
 */
function carGeometry(len, kind) {
   const b = new BoxMerger();
   const L = len / 2, W = WIDTH / 2;
   const floor = 0.35, skirtTop = 0.95, winLow = 1.45, winTop = 2.55, roofTop = 3.15;
   // running gear, skirt, body, window band, roof
   b.box(len * 0.92, floor, WIDTH * 0.8, 0, floor / 2, 0, COLORS.gear);
   b.box(len, skirtTop - floor, WIDTH, 0, (floor + skirtTop) / 2, 0, COLORS.skirt);
   b.box(len, roofTop - skirtTop, WIDTH, 0, (skirtTop + roofTop) / 2, 0, COLORS.body);
   b.box(len * 0.97, winTop - winLow, WIDTH + 0.04, 0, (winLow + winTop) / 2, 0, COLORS.glass);
   // doors (glass down to the skirt, framed) and window pillars between them
   const doors = kind === 'middle' ? [0] : [-L * 0.3, L * 0.3];
   for (const x of doors) {
      b.box(1.6, winTop - skirtTop + 0.1, WIDTH + 0.06, x, (skirtTop + winTop) / 2 + 0.05, 0, COLORS.body);
      b.box(1.3, winTop - skirtTop - 0.1, WIDTH + 0.1, x, (skirtTop + winTop) / 2 + 0.05, 0, COLORS.glass);
      b.box(0.08, winTop - skirtTop - 0.1, WIDTH + 0.12, x, (skirtTop + winTop) / 2 + 0.05, 0, COLORS.body);
   }
   for (let x = -L + 1.4; x < L - 1.0; x += 1.9) {
      if (doors.some((d) => Math.abs(x - d) < 1.4)) continue;
      b.box(0.22, winTop - winLow, WIDTH + 0.08, x, (winLow + winTop) / 2, 0, COLORS.body);
   }
   // rounded roof edge: a chamfer in body colour, the grey roof on top
   const chamfer = 0.2, CAB = 2.6;
   const roof = (x0, x1, hex) => b.hexa([[x0, roofTop, W], [x0, roofTop + chamfer, W * 0.84], [x1, roofTop, W], [x1, roofTop + chamfer, W * 0.84]],
      { all: hex, top: COLORS.roof });
   if (kind === 'middle') roof(-L, L, COLORS.body);
   else if (kind === 'head') { roof(-L, L - CAB, COLORS.body); roof(L - CAB, L, COLORS.cab); }
   else { roof(-L, -L + CAB, COLORS.cab); roof(-L + CAB, L, COLORS.body); }
   // bellows towards the neighbouring sections
   const bellows = (x) => b.box(CAR_GAP + 0.1, roofTop - floor - 0.25, WIDTH * 0.88, x, (floor + roofTop) / 2, 0, COLORS.bellows);
   if (kind !== 'head') bellows(L + CAR_GAP / 2);
   if (kind !== 'tail') bellows(-L - CAR_GAP / 2);
   if (kind === 'middle') {
      b.box(len * 0.45, 0.45, WIDTH * 0.62, -len * 0.18, roofTop + 0.3, 0, COLORS.roofBox);
      // pantograph: base, two arms in a ">" and the head bar
      const px = len * 0.2, base = roofTop + 0.3;
      b.box(1.8, 0.18, 1.4, px, roofTop + 0.2, 0, COLORS.roofBox);
      // arm from a point to another, as a thin bar
      const arm = (x0, y0, x1, y1) => b.box(Math.hypot(x1 - x0, y1 - y0), 0.1, 0.1, (x0 + x1) / 2, (y0 + y1) / 2, 0, COLORS.pole, Math.atan2(y1 - y0, x1 - x0));
      arm(px - 0.6, base, px + 0.6, base + 1.1);        // lower arm up to the knee
      arm(px + 0.6, base + 1.1, px - 0.1, base + 2.3);  // upper arm back to the head
      b.box(0.25, 0.1, 1.9, px - 0.1, base + 2.33, 0, COLORS.pole);
   } else {
      // cab: red front part with windscreen, destination display, lights
      const dir = kind === 'head' ? 1 : -1;
      const cab = CAB;
      b.box(cab, roofTop - skirtTop, WIDTH + 0.02, dir * (L - cab / 2), (skirtTop + roofTop) / 2, 0, COLORS.cab);
      b.box(cab - 0.9, winTop - winLow, WIDTH + 0.06, dir * (L - cab / 2 - 0.45), (winLow + winTop) / 2, 0, COLORS.glass);
      // nose in layers: it narrows towards the front, the windscreen leans back and the
      // destination display sits under a cap set back a little further
      const N = 0.95, X = (x) => dir * x;
      const layer = (y0, y1, fx0, fw0, fx1, fw1, colors) =>
         b.hexa([[X(L), y0, W], [X(L), y1, W], [X(L + fx0), y0, W * fw0], [X(L + fx1), y1, W * fw1]], colors);
      const screen = 1.6;
      layer(0.2, 0.75, N, 0.86, N - 0.02, 0.86, { all: COLORS.skirt });
      layer(0.75, screen, N - 0.02, 0.86, N - 0.1, 0.84, { all: COLORS.cab });
      layer(screen, 2.7, N - 0.1, 0.84, 0.45, 0.78, { all: COLORS.cab, front: COLORS.glass });
      layer(2.7, roofTop, 0.45, 0.78, 0.15, 0.7, { all: COLORS.cab, front: COLORS.glass });
      // amber destination text, lying on the sloped display face
      const slope = Math.atan2(0.3, roofTop - 2.7);
      b.box(0.05, 0.16, W * 0.9, X(L + 0.32), (2.7 + roofTop) / 2, 0, COLORS.display, dir * slope);
      for (const z of [-W * 0.62, W * 0.62]) b.box(0.08, 0.17, 0.32, X(L + N - 0.05), 1.2, z, COLORS.light);
      b.box(len * 0.4, 0.4, WIDTH * 0.62, -dir * len * 0.12, roofTop + 0.26, 0, COLORS.roofBox);
   }
   return b.build();
}

/** Collects coloured boxes into one non-indexed geometry. */
class BoxMerger {
   constructor() { this.pos = []; this.nrm = []; this.col = []; }

   /**
    * Adds a box of size (sx, sy, sz) centred at (x, y, z), optionally rotated about z first.
    * @param {number} hex Colour as sRGB hex.
    */
   box(sx, sy, sz, x, y, z, hex, rotZ = 0) {
      const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
      if (rotZ) g.rotateZ(rotZ);
      g.translate(x, y, z);
      const c = new THREE.Color(hex);
      this.pos.push(...g.attributes.position.array);
      this.nrm.push(...g.attributes.normal.array);
      for (let i = 0; i < g.attributes.position.count; i++) this.col.push(c.r, c.g, c.b);
      g.dispose();
   }

   /**
    * Deformed box from a side profile: corners [x, y, halfWidth] of the back-bottom, back-top,
    * front-bottom and front-top edges (each edge spans -halfWidth..+halfWidth in z). colors:
    * { all, front, back, top, bottom } (front = the face at the second x). Faces face outwards.
    */
   hexa([[x0, y0, w0], [x1, y1, w1], [x2, y2, w2], [x3, y3, w3]], colors) {
      const P = {
         bbl: [x0, y0, -w0], bbr: [x0, y0, w0], btl: [x1, y1, -w1], btr: [x1, y1, w1],
         fbl: [x2, y2, -w2], fbr: [x2, y2, w2], ftl: [x3, y3, -w3], ftr: [x3, y3, w3],
      };
      const c = [0, 1, 2].map((k) => Object.values(P).reduce((s, p) => s + p[k], 0) / 8);
      const face = (names, hex) => this.quad(names.map((n) => P[n]), hex ?? colors.all, c);
      face(['fbl', 'fbr', 'ftr', 'ftl'], colors.front);
      face(['bbl', 'bbr', 'btr', 'btl'], colors.back);
      face(['btl', 'btr', 'ftr', 'ftl'], colors.top);
      face(['bbl', 'bbr', 'fbr', 'fbl'], colors.bottom);
      face(['bbl', 'fbl', 'ftl', 'btl'], colors.side);
      face(['bbr', 'fbr', 'ftr', 'btr'], colors.side);
   }

   /** Flat quad, wound so that it faces away from the point `inside`. */
   quad([a, b, c, d], hex, inside) {
      const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
      const u = sub(c, a), v = sub(d, b);
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const mid = [0, 1, 2].map((k) => (a[k] + b[k] + c[k] + d[k]) / 4);
      let tri = [a, b, c, a, c, d];
      if (n[0] * (mid[0] - inside[0]) + n[1] * (mid[1] - inside[1]) + n[2] * (mid[2] - inside[2]) < 0) {
         n = n.map((x) => -x);
         tri = [a, c, b, a, d, c];
      }
      const len = Math.hypot(...n) || 1;
      const col = new THREE.Color(hex);
      for (const p of tri) {
         this.pos.push(...p);
         this.nrm.push(n[0] / len, n[1] / len, n[2] / len);
         this.col.push(col.r, col.g, col.b);
      }
   }

   /** @returns {THREE.BufferGeometry} The collected faces with normals and vertex colours. */
   build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
      return g;
   }
}
