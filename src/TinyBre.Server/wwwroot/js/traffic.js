// The live aircraft layer: models, dead reckoning, lights, labels and picking.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { buildAircraft, liveryFor, specFor } from './aircraft-models.js';
import { GROUND_TOP } from './style.js';
import { aircraftLights, makeLightMaterial, LIGHT_LAYER } from './lights.js';
import { makeGlowMaterial, radialTexture } from './streetlights.js';

const FT = 0.3048;
const KT = 0.514444;
const MARGIN = 6000;          // show aircraft this far outside the diorama (approaches)
const MAX_ALT_FT = 10000;     // hide high overflights
const MIN_PIXELS = 26;        // aircraft are scaled up so they never get smaller than this on screen
const MAX_EXTRAPOLATE_MS = 8000;
const STAND_SNAP_M = 60;       // parked aircraft within this distance snap onto the stand
// exterior lights as flown: taxi light while moving on the ground and with the gear down,
// landing lights airborne below 10 000 ft and on the runway (take-off and landing roll)
const TAXI_MIN_KT = 2, RUNWAY_KT = 40, GEAR_DOWN_FT = 1200;
const HEADLIGHT = 0xfff4dc;

/** Live aircraft layer: creates models, dead-reckons between polls, labels and picking. */
export class Traffic {
   /**
    * @param {import('./scene.js').Stage} stage Stage the aircraft are added to.
    * @param {number[]} box Model extent [minX, minY, maxX, maxY]; aircraft far outside it are hidden.
    * @param {HTMLElement} labelLayer Element that holds the callsign labels.
    */
   constructor(stage, box, labelLayer) {
      this.stage = stage;
      this.box = box;
      this.labels = labelLayer;
      this.group = new THREE.Group();
      this.group.name = 'traffic';
      stage.scene.add(this.group);
      this.planes = new Map();
      this.clockOffset = 0;
      this.selected = null;
      this.onSelect = null;
      this.stands = [];

      const blobTex = makeBlobTexture();
      this.blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.5 });
      this.blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      this.lightMaterial = makeLightMaterial();
      this.landingMat = makeGlowMaterial();
      this.taxiMat = makeGlowMaterial();
      this.beamMat = new THREE.MeshBasicMaterial({
         map: radialTexture([[0, 0.85], [0.5, 0.5], [1, 0]]), color: HEADLIGHT,
         transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
         polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false, opacity: 0,
      });
   }

   /** Aircraft lights are always on; they just matter more at night. */
   updateLights(time, night) {
      const u = this.lightMaterial.uniforms;
      u.time.value = time;
      u.on.value = 0.35 + 0.65 * night;
      // nav lights, beacon and strobes grow a little when zoomed in close
      u.scale.value = THREE.MathUtils.clamp(250 / this.stage.view.height, 1, 2.4);
      u.glow.value = THREE.MathUtils.clamp(0.55 + 60 / this.stage.view.height, 0.55, 1.3);
      // landing and taxi lights only show up against the dark
      const pxPerM = this.stage.container.clientHeight / this.stage.view.height;
      const dpr = Math.min(window.devicePixelRatio, 2);
      this.landingMat.uniforms.on.value = night;
      // a bright pair of dots even far out on the approach
      this.landingMat.uniforms.px.value = THREE.MathUtils.clamp(5 * pxPerM, 28, 56) * dpr;
      this.landingMat.uniforms.halo.value = 1.6;
      this.taxiMat.uniforms.on.value = night * 0.85;
      this.taxiMat.uniforms.px.value = THREE.MathUtils.clamp(2.5 * pxPerM, 5, 28) * dpr;
      this.beamMat.opacity = night * 0.45;
   }

   /** Landing lights (wing roots), taxi light (nose gear) and their pool on the ground, in model space. */
   _headlights(obj) {
      const box = new THREE.Box3().setFromObject(obj);
      const len = box.max.x - box.min.x, mid = (box.min.x + box.max.x) / 2;
      const span = box.max.z - box.min.z, wingY = (box.min.y + box.max.y) / 2;
      const pts = (list) => {
         const geo = new THREE.BufferGeometry();
         const c = new THREE.Color(HEADLIGHT);
         geo.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
         geo.setAttribute('color', new THREE.Float32BufferAttribute(list.flatMap(() => [c.r, c.g, c.b]), 3));
         return geo;
      };
      // positions from the model where it has them (helicopters: one light under the nose)
      const at = obj.userData.lamps ?? {
         landing: [[box.max.x - len * 0.15, box.min.y + (box.max.y - box.min.y) * 0.2, 0]],
         taxi: [[box.max.x - len * 0.05, wingY, 0]],
      };
      const landing = new THREE.Points(pts(at.landing), this.landingMat);
      const taxi = new THREE.Points(pts(at.taxi), this.taxiMat);
      // pool on the ground ahead of the nose, about as wide as the wings
      const beamLen = Math.max(18, len * 1.3), beamW = Math.max(10, span * 0.7);
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(beamLen, beamW).rotateX(-Math.PI / 2)
         .translate(box.max.x + beamLen * 0.38, box.min.y + 0.06, 0), this.beamMat);
      for (const o of [landing, taxi, beam]) { o.layers.set(LIGHT_LAYER); o.frustumCulled = false; o.visible = false; }
      landing.renderOrder = taxi.renderOrder = 5;
      beam.renderOrder = 3;
      obj.add(landing, taxi, beam);
      return { landing, taxi, beam };
   }

   /** Switches the lights the crew would have on in this phase of flight. */
   _switchHeadlights(p, a) {
      const hl = p.obj.userData.headlights;
      const kt = a.speed ?? 0;
      const onGround = !!a.ground;
      const rolling = onGround && kt > RUNWAY_KT;
      hl.landing.visible = !onGround || rolling;
      hl.taxi.visible = onGround ? kt > TAXI_MIN_KT : a.alt < GEAR_DOWN_FT;
      hl.beam.visible = onGround && kt > TAXI_MIN_KT;
   }

   /** Applies a /api/live snapshot. */
   update(snapshot) {
      this.clockOffset = snapshot.now - Date.now();
      const seen = new Set();
      const [minX, minY, maxX, maxY] = this.box;
      for (const a of snapshot.aircraft) {
         const [x, y] = a.pos;
         const inside = x > minX - MARGIN && x < maxX + MARGIN && y > minY - MARGIN && y < maxY + MARGIN;
         if (!inside || a.alt > MAX_ALT_FT) continue;
         seen.add(a.hex);
         let p = this.planes.get(a.hex);
         if (!p) p = this._create(a);
         else if (p.data.type !== a.type || p.data.livery !== a.livery) { this._remove(a.hex); p = this._create(a); }
         p.data = a;
         p.lastUpdate = performance.now();
      }
      for (const hex of [...this.planes.keys()]) {
         // keep aircraft a little after they vanish from the feed (short coverage gaps on the ground)
         if (!seen.has(hex) && performance.now() - this.planes.get(hex).lastUpdate > 20000) this._remove(hex);
      }
   }

   _create(a) {
      const spec = specFor(a.type, a.category);
      const obj = buildAircraft(spec, liveryFor(a.livery, a.hex), (c, o) => this.stage.toon(c, o));
      obj.rotation.order = 'YZX';
      obj.userData.lights = aircraftLights(obj, this.lightMaterial);
      obj.add(obj.userData.lights);
      obj.userData.headlights = this._headlights(obj);
      this.group.add(obj);
      const blob = new THREE.Mesh(this.blobGeo, this.blobMat.clone());
      blob.renderOrder = 2;
      blob.layers.set(LIGHT_LAYER); // flat decal: keep it out of the ink outline pass
      this.group.add(blob);
      const label = document.createElement('div');
      label.className = 'plane-label';
      this.labels.appendChild(label);
      const p = {
         obj, blob, label, spec, data: a,
         disp: null, heading: a.heading ?? 0, bank: 0, lastHeading: a.heading ?? 0,
         lastUpdate: performance.now(),
      };
      this.planes.set(a.hex, p);
      return p;
   }

   _remove(hex) {
      const p = this.planes.get(hex);
      if (!p) return;
      this.group.remove(p.obj, p.blob);
      p.obj.traverse((o) => { o.geometry?.dispose?.(); if (![this.lightMaterial, this.landingMat, this.taxiMat, this.beamMat].includes(o.material)) o.material?.dispose?.(); });
      p.blob.material.dispose();
      p.label.remove();
      this.planes.delete(hex);
      if (this.selected === hex) { this.selected = null; this.onSelect?.(null); }
   }

   /** Called every frame. */
   tick(dt) {
      const now = Date.now() + this.clockOffset;
      const mpp = this.stage.metresPerPixel();
      const cam = this.stage.camera;
      const w = this.stage.container.clientWidth, h = this.stage.container.clientHeight;
      const v = new THREE.Vector3();

      for (const [hex, p] of this.planes) {
         const a = p.data;
         if (a.parkedSince) {
            this._placeParked(p, mpp);
            this._label(hex, p, cam, w, h, v, GROUND_TOP);
            continue;
         }
         p.obj.userData.lights.visible = true;
         this._switchHeadlights(p, a);
         const hdg = a.heading ?? p.heading;
         const speed = (a.speed ?? 0) * KT;
         const age = Math.min(Math.max(now - a.seenAt, 0), MAX_EXTRAPOLATE_MS) / 1000;
         const rad = THREE.MathUtils.degToRad(hdg);
         const tx = a.pos[0] + Math.sin(rad) * speed * age;
         const ty = a.pos[1] + Math.cos(rad) * speed * age;
         const climb = a.ground ? 0 : (a.climb ?? 0) * FT / 60;
         const talt = a.ground ? 0 : Math.max(0, a.alt * FT + climb * age);

         if (!p.disp || Math.hypot(p.disp.x - tx, p.disp.y - ty) > 600) p.disp = { x: tx, y: ty, alt: talt };
         const k = 1 - Math.exp(-dt * 2.5);
         p.disp.x += (tx - p.disp.x) * k;
         p.disp.y += (ty - p.disp.y) * k;
         p.disp.alt += (talt - p.disp.alt) * k;

         // heading: shortest way round; bank follows the turn rate
         const dh = ((hdg - p.heading + 540) % 360) - 180;
         p.heading = (p.heading + dh * Math.min(1, dt * 3) + 360) % 360;
         const turnRate = dt > 0 ? (((p.heading - p.lastHeading + 540) % 360) - 180) / dt : 0;
         p.lastHeading = p.heading;
         const targetBank = a.ground ? 0 : THREE.MathUtils.clamp(turnRate * 0.035, -0.45, 0.45);
         p.bank += (targetBank - p.bank) * Math.min(1, dt * 2);
         const pitch = a.ground || speed < 1 ? 0 : THREE.MathUtils.clamp(Math.atan2(climb, speed), -0.12, 0.2);

         const scale = Math.max(1, (MIN_PIXELS * mpp) / p.spec.length);
         const y = GROUND_TOP + p.disp.alt;
         p.obj.position.set(p.disp.x, y, -p.disp.y);
         p.obj.rotation.set(p.bank, THREE.MathUtils.degToRad(90 - p.heading), pitch);
         p.obj.scale.setScalar(scale);

         const ud = p.obj.userData;
         if (ud.gear) ud.gear.visible = a.ground || a.alt < 1200;
         for (const prop of ud.props) prop.rotation.x += dt * 40;
         if (ud.rotor) ud.rotor.rotation.y += dt * 25;

         // soft ground blob for airborne aircraft, fading with height
         const airborne = p.disp.alt > 3;
         p.blob.visible = airborne && p.disp.alt < 1500;
         if (p.blob.visible) {
            const size = p.spec.span * scale * (1 + p.disp.alt / 600);
            p.blob.scale.set(size, 1, size);
            p.blob.position.set(p.disp.x, GROUND_TOP + 0.05, -p.disp.y);
            p.blob.material.opacity = 0.45 * (1 - p.disp.alt / 1500);
         }

         this._label(hex, p, cam, w, h, v, y);
      }
   }

   /** Parked aircraft: snapped onto the nearest stand (nose in), engines and lights off. */
   _placeParked(p, mpp) {
      const a = p.data;
      if (!p.parkedAt || p.parkedAt.since !== a.parkedSince) {
         let spot = { x: a.pos[0], y: a.pos[1], heading: a.heading ?? 0 };
         let best = STAND_SNAP_M;
         for (const s of this.stands) {
            const d = Math.hypot(s.x - a.pos[0], s.y - a.pos[1]);
            if (d < best) { best = d; spot = s; }
         }
         p.parkedAt = { since: a.parkedSince, ...spot };
      }
      const s = p.parkedAt;
      const scale = Math.max(1, (MIN_PIXELS * mpp) / p.spec.length);
      p.disp = { x: s.x, y: s.y, alt: 0 };
      p.heading = p.lastHeading = s.heading;
      p.bank = 0;
      p.obj.position.set(s.x, GROUND_TOP, -s.y);
      p.obj.rotation.set(0, THREE.MathUtils.degToRad(90 - s.heading), 0);
      p.obj.scale.setScalar(scale);
      const ud = p.obj.userData;
      if (ud.gear) ud.gear.visible = true;
      ud.lights.visible = false;
      for (const o of Object.values(ud.headlights)) o.visible = false;
      p.blob.visible = false;
   }

   /** Positions the HTML label above the aircraft (y = model base height in world units). */
   _label(hex, p, cam, w, h, v, y) {
      const a = p.data;
      v.set(p.disp.x, y + p.spec.length * 0.35 * p.obj.scale.x, -p.disp.y).project(cam);
      const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      p.screen = { x: sx, y: sy };
      const onScreen = v.x > -1.1 && v.x < 1.1 && v.y > -1.1 && v.y < 1.1;
      p.label.style.display = onScreen ? '' : 'none';
      if (!onScreen) return;
      p.label.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
      // parked: the inbound callsign is stale, the registration says more
      const text = a.parkedSince
         ? a.flight?.flight ?? a.reg ?? a.callsign ?? hex.toUpperCase()
         : a.flight?.flight ?? a.callsign ?? a.reg ?? hex.toUpperCase();
      if (p.label.textContent !== text) p.label.textContent = text;
      p.label.classList.toggle('selected', this.selected === hex);
      p.label.classList.toggle('ground', a.ground);
      p.label.classList.toggle('parked', !!a.parkedSince);
   }

   /** Picks the aircraft closest to a screen point (within a finger-sized radius). */
   pick(clientX, clientY) {
      const rect = this.stage.renderer.domElement.getBoundingClientRect();
      const x = clientX - rect.left, y = clientY - rect.top;
      let best = null, bestD = 40;
      for (const [hex, p] of this.planes) {
         if (!p.screen) continue;
         const d = Math.hypot(p.screen.x - x, p.screen.y + 14 - y);
         if (d < bestD) { bestD = d; best = hex; }
      }
      return best;
   }

   /**
    * Selects an aircraft (or clears the selection) and notifies onSelect with its data.
    * @param {string|null} hex ICAO address, or null to clear.
    */
   select(hex) {
      this.selected = hex;
      this.onSelect?.(hex ? this.planes.get(hex)?.data ?? null : null);
   }

   /** @returns {object|undefined} The tracked aircraft with model and latest data, if any. */
   get(hex) { return this.planes.get(hex); }
}

function makeBlobTexture() {
   const c = document.createElement('canvas');
   c.width = c.height = 64;
   const g = c.getContext('2d');
   const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
   grad.addColorStop(0, 'rgba(40,30,50,0.9)');
   grad.addColorStop(1, 'rgba(40,30,50,0)');
   g.fillStyle = grad;
   g.fillRect(0, 0, 64, 64);
   const tex = new THREE.CanvasTexture(c);
   tex.colorSpace = THREE.SRGBColorSpace; // the canvas colours are sRGB; read as linear they brighten
   return tex;
}
