import * as THREE from 'three';
import { t } from './i18n.js';

// Trams from /api/trams (Transitous): each trip is a chain of segments between stops with
// departure/arrival times (real time where available). A tram runs along the segment polyline
// with an acceleration/braking profile, waits at stops, and is snapped onto the OSM tracks.

const POLL_MS = 30000;
// Bremen GT8N-1 style: three sections joined by bellows, red cabs, light grey body
const CAR_LENS = [12.2, 10.6, 12.2], CAR_GAP = 0.7;
const WIDTH = 3.0, HEIGHT = 3.5;        // a bit wider than real (2.65 m) so trams read at a distance
const COLORS = {
  body: 0xdcd7d0, cab: 0xd7262e, skirt: 0x3b3f46, glass: 0x252c36, roof: 0x8d9098, roofBox: 0x5d6168,
  bellows: 0x34373d, light: 0xfff6c8, display: 0xffb020, pole: 0x6e737b,
};
const SHOW_BEFORE_DEP = 60000;          // waiting at the first stop of the data window
const SHOW_AFTER_ARR = 45000;           // standing at the last stop before disappearing
const SNAP_M = 9;                       // snap to OSM tracks within this distance
const ACCEL = 0.22;                     // share of a stop-to-stop run spent accelerating (and braking)

export class Trams {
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
    this.mat = stage.toon(0xffffff, { vertexColors: true });
    this.geo = [carGeometry(CAR_LENS[0], 'head'), carGeometry(CAR_LENS[1], 'middle'), carGeometry(CAR_LENS[2], 'tail')];
  }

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

  update(data) {
    this.clockOffset = data.now - Date.now();
    const seen = new Set();
    for (const trip of data.trips) {
      seen.add(trip.id);
      const tram = this.trams.get(trip.id);
      if (tram) { tram.trip = trip; tram.path = buildPath(trip); }
      else this.trams.set(trip.id, this._create(trip));
    }
    for (const [id, tram] of this.trams) if (!seen.has(id)) this._remove(id, tram);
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
    root.visible = false;
    this.group.add(root);
    const label = document.createElement('div');
    label.className = 'tram-label';
    label.style.display = 'none';
    this.labels.appendChild(label);
    return { trip, path: buildPath(trip), root, cars, label, screen: null, state: null };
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
    const cam = this.stage.camera, el = this.stage.renderer.domElement;
    const w = el.clientWidth, h = el.clientHeight, v = new THREE.Vector3();
    const [minX, minY, maxX, maxY] = this.box;
    for (const [id, tram] of this.trams) {
      const st = tram.path && stateAt(tram.path, now);
      tram.state = st;
      const hide = () => { tram.root.visible = false; tram.label.style.display = 'none'; tram.screen = null; };
      if (!st) { hide(); continue; }
      let along = st.s, any = false;
      tram.cars.forEach((car, i) => {
        const len = CAR_LENS[i];
        const front = this._onTrack(tram.path, along), back = this._onTrack(tram.path, along - len);
        const cx = (front.x + back.x) / 2, cy = (front.y + back.y) / 2;
        const hgt = this.surfaceAt(cx, cy, 'tram');
        car.position.set(cx, hgt, -cy);
        car.rotation.y = Math.atan2(front.y - back.y, front.x - back.x);
        car.visible = cx >= minX && cx <= maxX && cy >= minY && cy <= maxY;
        any ||= car.visible;
        along -= len + CAR_GAP;
      });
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

  /** Point on the path at distance s, moved onto the right-hand OSM track nearby. */
  _onTrack(path, s) {
    const p = sampleAt(path, s);
    return this.tracks.snap(p.x, p.y, p.tx, p.ty) ?? p;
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

/** OSM tram tracks in a grid; snaps to the track on the right of the travel direction. */
class TrackIndex {
  constructor(lines) {
    this.cell = 25;
    this.grid = new Map();
    for (const l of lines) {
      const p = l.p;
      for (let i = 0; i < p.length - 2; i += 2) {
        const seg = [p[i], p[i + 1], p[i + 2], p[i + 3]];
        const x0 = Math.min(seg[0], seg[2]) - SNAP_M, x1 = Math.max(seg[0], seg[2]) + SNAP_M;
        const y0 = Math.min(seg[1], seg[3]) - SNAP_M, y1 = Math.max(seg[1], seg[3]) + SNAP_M;
        for (let cx = Math.floor(x0 / this.cell); cx <= Math.floor(x1 / this.cell); cx++)
          for (let cy = Math.floor(y0 / this.cell); cy <= Math.floor(y1 / this.cell); cy++) {
            const k = `${cx},${cy}`;
            if (!this.grid.has(k)) this.grid.set(k, []);
            this.grid.get(k).push(seg);
          }
      }
    }
  }

  snap(x, y, tx, ty) {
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
      const score = d - (right > 0.3 ? 4 : 0);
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
  b.box(len * 0.92, floor, WIDTH * 0.8, 0, floor / 2, 0, COLORS.skirt);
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
  b.box(len * 0.96, 0.12, WIDTH * 0.92, 0, roofTop + 0.06, 0, COLORS.roof);
  // bellows towards the neighbouring sections
  const bellows = (x) => b.box(CAR_GAP + 0.1, roofTop - floor - 0.25, WIDTH * 0.88, x, (floor + roofTop) / 2, 0, COLORS.bellows);
  if (kind !== 'head') bellows(L + CAR_GAP / 2);
  if (kind !== 'tail') bellows(-L - CAR_GAP / 2);
  if (kind === 'middle') {
    b.box(len * 0.45, 0.45, WIDTH * 0.62, -len * 0.18, roofTop + 0.3, 0, COLORS.roofBox);
    // pantograph: base, two arms in a ">" and the head bar
    b.box(1.8, 0.18, 1.4, len * 0.22, roofTop + 0.2, 0, COLORS.roofBox);
    b.box(1.9, 0.1, 0.1, len * 0.22 - 0.55, roofTop + 0.75, 0, COLORS.pole, 0.75);
    b.box(1.9, 0.1, 0.1, len * 0.22 - 0.55, roofTop + 1.95, 0, COLORS.pole, -0.75);
    b.box(0.25, 0.1, 1.9, len * 0.22, roofTop + 2.6, 0, COLORS.pole);
  } else {
    // cab: red front part with windscreen, destination display, lights
    const dir = kind === 'head' ? 1 : -1;
    const cab = 2.6;
    b.box(cab, roofTop - skirtTop, WIDTH + 0.02, dir * (L - cab / 2), (skirtTop + roofTop) / 2, 0, COLORS.cab);
    b.box(cab - 0.9, winTop - winLow, WIDTH + 0.06, dir * (L - cab / 2 - 0.45), (winLow + winTop) / 2, 0, COLORS.glass);
    b.box(0.6, roofTop - floor, WIDTH * 0.96, dir * (L + 0.25), (floor + roofTop) / 2 - 0.05, 0, COLORS.cab);
    b.box(0.12, 1.5, WIDTH * 0.84, dir * (L + 0.58), 2.05, 0, COLORS.glass);
    b.box(0.1, 0.32, WIDTH * 0.62, dir * (L + 0.58), 3.0, 0, COLORS.display);
    b.box(0.12, 0.45, WIDTH * 0.96, dir * (L + 0.5), 0.6, 0, COLORS.skirt);
    for (const z of [-W * 0.75, W * 0.75]) b.box(0.08, 0.2, 0.3, dir * (L + 0.6), 1.05, z, COLORS.light);
    b.box(len * 0.4, 0.4, WIDTH * 0.62, -dir * len * 0.12, roofTop + 0.26, 0, COLORS.roofBox);
  }
  return b.build();
}

/** Collects coloured boxes into one non-indexed geometry. */
class BoxMerger {
  constructor() { this.pos = []; this.nrm = []; this.col = []; }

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

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}
