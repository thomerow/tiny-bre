// Procedural low-poly aircraft models by ICAO type, with airline liveries.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';

// Approximate dimensions (metres) per ICAO type designator. Unknown types fall back by ADS-B category.
const TYPES = {
   A318: ['jet', 31.4, 34.1], A319: ['jet', 33.8, 35.8], A320: ['jet', 37.6, 35.8], A20N: ['jet', 37.6, 35.8],
   A321: ['jet', 44.5, 35.8], A21N: ['jet', 44.5, 35.8], BCS1: ['jet', 35.0, 35.1], BCS3: ['jet', 38.7, 35.1],
   B737: ['jet', 33.6, 35.8], B738: ['jet', 39.5, 35.8], B38M: ['jet', 39.5, 35.9], B739: ['jet', 42.1, 35.8], B39M: ['jet', 42.2, 35.9],
   B752: ['jet', 47.3, 38.1], B763: ['wide', 54.9, 47.6], B772: ['wide', 63.7, 60.9], B77W: ['wide', 73.9, 64.8], B788: ['wide', 56.7, 60.1], B789: ['wide', 62.8, 60.1],
   A332: ['wide', 58.8, 60.3], A333: ['wide', 63.7, 60.3], A359: ['wide', 66.8, 64.8], A388: ['wide4', 72.7, 79.8], B748: ['wide4', 76.3, 68.4], B744: ['wide4', 70.7, 64.4],
   A400: ['a400m', 45.1, 42.4], A3ST: ['beluga', 56.2, 44.8], A337: ['beluga', 63.1, 60.3],
   E170: ['jet', 29.9, 26.0], E75L: ['jet', 31.7, 26.0], E75S: ['jet', 31.7, 26.0], E190: ['jet', 36.2, 28.7], E195: ['jet', 38.7, 28.7], E290: ['jet', 36.2, 33.7], E295: ['jet', 41.5, 35.1],
   CRJ7: ['tjet', 32.5, 23.2], CRJ9: ['tjet', 36.4, 24.9], CRJX: ['tjet', 39.1, 26.2], CRJ2: ['tjet', 26.8, 21.2],
   AT72: ['prop', 27.2, 27.1], AT76: ['prop', 27.2, 27.1], AT75: ['prop', 27.2, 27.1], AT45: ['prop', 22.7, 24.6], DH8D: ['prop', 32.8, 28.4], DH8C: ['prop', 25.7, 27.4], SF34: ['prop', 19.7, 21.4], D328: ['prop', 21.3, 21.0],
   C25A: ['bizjet', 16.3, 15.5], C25B: ['bizjet', 16.9, 15.8], C25C: ['bizjet', 16.6, 16.3], C56X: ['bizjet', 16.0, 17.2], C68A: ['bizjet', 19.4, 22.0], CL35: ['bizjet', 20.9, 19.5], GLF6: ['bizjet', 30.4, 30.4],
   PRM1: ['bizjet', 14.0, 13.6], E55P: ['bizjet', 15.9, 16.2], LJ45: ['bizjet', 17.7, 14.6], PC24: ['bizjet', 16.9, 17.0], F2TH: ['bizjet', 20.2, 19.3], FA7X: ['bizjet', 23.2, 26.2],
   PC12: ['turboprop', 14.4, 16.3], BE20: ['turboprop', 13.3, 16.6], BE9L: ['turboprop', 10.8, 15.3], TBM9: ['turboprop', 10.7, 12.8], P180: ['turboprop', 14.4, 14.0],
   C172: ['ga', 8.3, 11.0], C152: ['ga', 7.3, 10.1], C182: ['ga', 8.8, 11.0], P28A: ['ga', 7.3, 10.7], DA40: ['ga', 8.0, 11.9], DA42: ['ga2', 8.6, 13.4], SR22: ['ga', 7.9, 11.7], C208: ['ga', 11.5, 15.9],
   EC35: ['heli', 10.2, 10.2], EC45: ['heli', 11.6, 11.0], H145: ['heli', 11.6, 11.0], EC30: ['heli', 10.7, 10.7], A169: ['heli', 14.6, 12.1], AS50: ['heli', 10.9, 10.7], R44: ['heli', 9.0, 10.1],
};

const BY_CATEGORY = { A1: ['ga', 8.3, 11], A2: ['bizjet', 16, 16], A3: ['jet', 38, 35], A4: ['jet', 47, 38], A5: ['wide', 64, 61], A7: ['heli', 11, 11], B1: ['ga', 7, 15], B6: ['ga', 3, 3] };

/**
 * Rough model spec of an aircraft type.
 * @param {string|null} type ICAO type designator, e.g. 'A20N'.
 * @param {string|null} category ADS-B emitter category, used when the type is unknown.
 * @returns {{kind: string, length: number, span: number}} Model kind ('jet', 'prop', 'wide', 'heli' …), length and span in metres.
 */
export function specFor(type, category) {
   const s = TYPES[type] ?? BY_CATEGORY[category] ?? ['jet', 36, 34];
   return { kind: s[0], length: s[1], span: s[2] };
}

// Livery = [fuselage, tail, accent, engine]. Keys are ICAO callsign prefixes.
const LIVERIES = {
   DLH: [0xffffff, 0x0a1d4e, 0xffad00, 0x0a1d4e], CLH: [0xffffff, 0x0a1d4e, 0xffad00, 0x0a1d4e],
   EWG: [0xffffff, 0x9e1a5a, 0x9e1a5a, 0xe9e9ef], EWL: [0xffffff, 0x9e1a5a, 0x9e1a5a, 0xe9e9ef],
   KLM: [0x00a1de, 0x00a1de, 0xffffff, 0xe9eef2], KLC: [0x00a1de, 0x00a1de, 0xffffff, 0xe9eef2],
   RYR: [0xffffff, 0x073590, 0xf1c933, 0x073590], RUK: [0xffffff, 0x073590, 0xf1c933, 0x073590], MAY: [0xffffff, 0x073590, 0xf1c933, 0x073590],
   AFR: [0xffffff, 0xffffff, 0xd2232a, 0xe9e9ef], SXS: [0xffffff, 0xf5b324, 0x1e3a8a, 0xf5b324],
   TUI: [0xffffff, 0x6fc8ef, 0xd40e14, 0x6fc8ef], TFL: [0xffffff, 0x6fc8ef, 0xd40e14, 0x6fc8ef],
   CFG: [0xffffff, 0xffd23f, 0x1d7fc1, 0xffd23f], SDR: [0xffffff, 0x14284b, 0xf28c00, 0x14284b],
   PGT: [0xffffff, 0xfdb913, 0xd4202c, 0xfdb913], BEL: [0xffffff, 0x0b1f4b, 0xe94a1f, 0x0b1f4b],
   AUA: [0xffffff, 0xe1001a, 0xe1001a, 0xe9e9ef], SWR: [0xffffff, 0xe1001a, 0xffffff, 0xe9e9ef],
   THY: [0xffffff, 0xc8102e, 0xc8102e, 0x9aa1ab], LOT: [0xffffff, 0x0c3a78, 0x0c3a78, 0xe9e9ef],
   SAS: [0xf1efe9, 0x0b1e5b, 0xbe2a2e, 0x0b1e5b], FIN: [0xffffff, 0x0b1560, 0x0b1560, 0xe9e9ef],
   NOZ: [0xffffff, 0xd81939, 0xd81939, 0xe9e9ef], NSZ: [0xffffff, 0xd81939, 0xd81939, 0xe9e9ef],
   WZZ: [0xffffff, 0xc6007e, 0x22155f, 0xc6007e], EZY: [0xffffff, 0xff6600, 0xff6600, 0xff6600],
   BAW: [0xffffff, 0x1c3f94, 0xd00c27, 0x9aa1ab], BCS: [0xffd400, 0xd40511, 0xd40511, 0xffd400], DHK: [0xffd400, 0xd40511, 0xd40511, 0xffd400],
   CAI: [0xffffff, 0xe4002b, 0xe4002b, 0xe9e9ef], CXI: [0xffffff, 0xe4002b, 0xe4002b, 0xe9e9ef], BTI: [0xffffff, 0x0e2c4f, 0x8dc8e8, 0x0e2c4f],
   GAF: [0x9aa6a4, 0x9aa6a4, 0x6a7674, 0x6a7674], BGA: [0xffffff, 0xffffff, 0x2b6cb0, 0xe9e9ef],
   CHX: [0xffd400, 0xffd400, 0xd40511, 0xffffff], BPO: [0xffffff, 0x0b4f9c, 0x1e7a36, 0x0b4f9c],
};
const DEFAULT_LIVERY = [0xffffff, 0xd5dbe3, 0x8aa0b8, 0xd5dbe3];
const GA_ACCENTS = [0xe63946, 0x1d7fc1, 0x2a9d8f, 0xf4a261, 0x6d597a];

/**
 * Livery colours of an aircraft.
 * @param {string|null} livery ICAO airline code from the server, e.g. 'DLH'.
 * @param {string|null} hex ICAO address; picks a stable stripe colour for aircraft without an airline livery.
 * @returns {number[]} [fuselage, tail, accent, engine] as sRGB hex.
 */
export function liveryFor(livery, hex) {
   if (livery && LIVERIES[livery]) return LIVERIES[livery];
   // GA aircraft get a stable random stripe colour from their ICAO hex
   const n = parseInt(hex ?? '0', 16) || 0;
   return [0xffffff, 0xffffff, GA_ACCENTS[n % GA_ACCENTS.length], 0xd5dbe3];
}

/**
 * Builds a cute low-poly aircraft. Origin at the centre of the fuselage on the ground
 * (wheels touch y = 0), nose along +x, left wing along -z.
 */
export function buildAircraft(spec, livery, toon) {
   const [cBody, cTail, cAccent, cEngine] = livery;
   const g = new THREE.Group();
   const L = spec.length, S = spec.span;
   const kind = spec.kind;
   const mat = { body: toon(cBody), tail: toon(cTail), accent: toon(cAccent), engine: toon(cEngine), wing: toon(0xe4e8ee), dark: toon(0x2b3440), rotor: toon(0x3a3f47) };

   const wide = kind === 'wide' || kind === 'wide4' || kind === 'beluga';
   // the "tiny" look: fuselages a bit chubbier than real ones
   const r = L * (kind === 'beluga' ? 0.075 : kind === 'ga' || kind === 'ga2' ? 0.085 : wide ? 0.06 : 0.062);
   const gearH = kind === 'heli' ? 0.6 : Math.max(0.8, r * 0.7);

   if (kind === 'heli') return buildHeli(g, L, mat, gearH);

   // fuselage: cylinder + rounded nose + tapered tail cone
   const bodyLen = L * 0.62;
   const fus = new THREE.Mesh(new THREE.CylinderGeometry(r, r, bodyLen, 12), mat.body);
   fus.rotation.z = Math.PI / 2;
   fus.position.set(L * 0.04, r + gearH, 0);
   g.add(fus);

   const nose = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat.body);
   nose.rotation.z = -Math.PI / 2;
   nose.scale.set(1, kind === 'beluga' ? 1.1 : 1.6, 1);
   nose.position.set(L * 0.04 + bodyLen / 2, r + gearH, 0);
   g.add(nose);

   // tail cone: full fuselage width at the joint, narrowing towards the tail; its axis rises so
   // the top line stays almost level and the underside sweeps up, like on real aircraft
   const tailLen = L * 0.3, tailEnd = r * 0.28;
   const rise = Math.atan2((r - tailEnd) * 0.85, tailLen);
   const tailCone = new THREE.Mesh(new THREE.CylinderGeometry(tailEnd, r, tailLen, 12), mat.body); // top (+y) = rear
   tailCone.rotation.z = Math.PI / 2 - rise; // +y points backwards and slightly up
   const joint = L * 0.04 - bodyLen / 2;
   tailCone.position.set(joint - Math.cos(rise) * tailLen / 2, r + gearH + Math.sin(rise) * tailLen / 2, 0);
   g.add(tailCone);
   // rounded joint so the slightly tilted cone meets the fuselage without a notch
   const collar = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat.body);
   collar.scale.set(0.35, 1, 1);
   collar.position.set(joint, r + gearH, 0);
   g.add(collar);

   // cheat-line / window band in the accent colour
   const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, bodyLen * 0.92, 12, 1, true, Math.PI * 0.32, Math.PI * 0.36), mat.accent);
   band.rotation.z = Math.PI / 2;
   band.position.copy(fus.position);
   g.add(band);
   const bandR = band.clone();
   bandR.rotation.x = Math.PI;
   g.add(bandR);

   // cockpit windows
   const cockpit = new THREE.Mesh(new THREE.BoxGeometry(r * 0.5, r * 0.35, r * 1.3), mat.dark);
   cockpit.position.set(L * 0.04 + bodyLen / 2 + r * 0.55, r * 1.45 + gearH, 0);
   g.add(cockpit);

   if (kind === 'beluga') {
      // the famous bulging upper deck
      const bulge = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.55, r * 1.3, bodyLen * 1.05, 14), mat.body);
      bulge.rotation.z = Math.PI / 2;
      bulge.position.set(L * 0.0, r * 2.1 + gearH, 0);
      g.add(bulge);
      const bulgeNose = new THREE.Mesh(new THREE.SphereGeometry(r * 1.55, 14, 10), mat.body);
      bulgeNose.scale.set(0.9, 1, 1);
      bulgeNose.position.set(bodyLen * 0.5, r * 2.1 + gearH, 0);
      g.add(bulgeNose);
      // smile + eyes for the BelugaXL charm
      const eye = new THREE.Mesh(new THREE.SphereGeometry(r * 0.22, 8, 6), mat.dark);
      for (const side of [-1, 1]) {
         const e = eye.clone();
         e.position.set(bodyLen * 0.5 + r * 1.05, r * 2.6 + gearH, side * r * 0.75);
         g.add(e);
      }
   }

   // wings
   const sweep = kind === 'prop' || kind === 'turboprop' || kind === 'ga' || kind === 'ga2' || kind === 'a400m' ? 0.05 : wide ? 0.42 : 0.33;
   const highWing = kind === 'prop' || kind === 'ga' || kind === 'a400m';
   const wingY = highWing ? r * 1.9 + gearH : r * 0.55 + gearH;
   const wingX = L * (kind === 'tjet' || kind === 'bizjet' ? -0.02 : 0.06);
   const rootChord = L * (kind === 'ga' || kind === 'ga2' ? 0.18 : 0.2), tipChord = rootChord * (kind === 'ga' ? 1 : 0.35);
   for (const side of [-1, 1]) {
      const w = trapezoid(S / 2, rootChord, tipChord, sweep, Math.max(0.25, r * 0.12), mat.wing);
      w.position.set(wingX, wingY, 0);
      w.scale.z = side;
      w.rotation.x = side * -0.04; // a touch of dihedral
      g.add(w);
   }

   // horizontal stabiliser + fin
   const tailX = L * 0.04 - bodyLen / 2 - tailLen * 0.75;
   const tTail = kind === 'tjet' || kind === 'bizjet' || kind === 'a400m';
   const finH = L * (kind === 'ga' || kind === 'ga2' ? 0.2 : 0.2);
   const fin = trapezoid(finH, L * 0.17, L * 0.07, 0.55, Math.max(0.2, r * 0.1), mat.tail);
   fin.rotation.x = -Math.PI / 2; // stand up
   fin.position.set(tailX + L * 0.02, r * 1.6 + gearH, 0);
   g.add(fin);
   for (const side of [-1, 1]) {
      const hs = trapezoid(S * 0.18, L * 0.1, L * 0.045, 0.45, Math.max(0.18, r * 0.08), mat.tail);
      hs.position.set(tailX - L * 0.02, tTail ? r * 1.6 + gearH + finH * 0.95 : r * 1.5 + gearH, 0);
      hs.scale.z = side;
      g.add(hs);
   }

   // engines / propellers
   const props = [];
   if (kind === 'jet' || kind === 'wide' || kind === 'wide4' || kind === 'beluga') {
      const count = kind === 'wide4' ? 4 : 2;
      const er = r * (wide ? 0.62 : 0.55), el = L * 0.11;
      const spots = count === 4 ? [0.3, 0.6] : [0.33];
      for (const f of spots) {
         for (const side of [-1, 1]) {
            const eng = new THREE.Mesh(new THREE.CylinderGeometry(er, er * 0.85, el, 12), mat.engine);
            eng.rotation.z = Math.PI / 2;
            const z = side * (S / 2) * f;
            eng.position.set(wingX + rootChord * 0.15 - Math.abs(z) * sweep * 0.9 + el * 0.4, wingY - er * 0.9, z);
            g.add(eng);
            const intake = new THREE.Mesh(new THREE.CircleGeometry(er * 0.8, 12), mat.dark);
            intake.rotation.y = Math.PI / 2;
            intake.position.set(eng.position.x + el / 2 + 0.02, eng.position.y, z);
            g.add(intake);
         }
      }
   } else if (kind === 'tjet' || kind === 'bizjet') {
      const er = r * 0.5, el = L * 0.16;
      for (const side of [-1, 1]) {
         const eng = new THREE.Mesh(new THREE.CylinderGeometry(er, er * 0.8, el, 10), mat.engine);
         eng.rotation.z = Math.PI / 2;
         eng.position.set(tailX + L * 0.12, r * 1.5 + gearH, side * (r + er * 1.1));
         g.add(eng);
      }
   } else {
      // propeller aircraft: nacelles with spinning discs (single nose prop for GA)
      const positions = kind === 'ga' || kind === 'turboprop' ? [[L * 0.04 + bodyLen / 2 + r * 1.5, r + gearH, 0]]
         : (kind === 'a400m' ? [0.22, 0.45] : [0.32]).flatMap((f) => [-1, 1].map((s) => [wingX + rootChord * 0.6, wingY - r * 0.2, s * (S / 2) * f]));
      for (const [x, y, z] of positions) {
         if (z !== 0) {
            const nac = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.38, r * 0.3, L * 0.16, 10), mat.engine);
            nac.rotation.z = Math.PI / 2;
            nac.position.set(x - L * 0.04, y, z);
            g.add(nac);
         }
         const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * (kind === 'ga' ? 1.3 : 1.6), r * (kind === 'ga' ? 1.3 : 1.6), 0.08, 16), toon(0x9aa3ad, { transparent: true, opacity: 0.35, depthWrite: false }));
         disc.rotation.z = Math.PI / 2;
         disc.position.set(x + (z !== 0 ? L * 0.04 : 0), y, z);
         g.add(disc);
         const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, r * (kind === 'ga' ? 2.5 : 3.1), 0.35), mat.dark);
         blade.position.copy(disc.position);
         g.add(blade);
         props.push(blade);
      }
   }

   // landing gear stubs
   const wheel = new THREE.Mesh(new THREE.CylinderGeometry(gearH * 0.5, gearH * 0.5, 0.5, 8), mat.dark);
   wheel.rotation.x = Math.PI / 2;
   const gears = [[L * 0.04 + bodyLen * 0.42, 0], [wingX - rootChord * 0.2, -r * 0.8], [wingX - rootChord * 0.2, r * 0.8]];
   const gearGroup = new THREE.Group();
   for (const [x, z] of gears) {
      const w = wheel.clone();
      w.position.set(x, gearH * 0.5, z);
      gearGroup.add(w);
   }
   g.add(gearGroup);

   // where the exterior lights sit: landing lights in the wing leading edge just outboard of the
   // fuselage, taxi light low in the nose
   const lampD = r * 1.35;
   const lamps = {
      landing: [-1, 1].map((s) => [wingX + rootChord / 2 - sweep * lampD + 0.3, wingY + 0.3, s * lampD]),
      taxi: [[L * 0.04 + bodyLen / 2 + r * 1.2, gearH + r * 0.7, 0]],
   };
   // navigation lights: wingtips (left = -z red, right = +z green; the dihedral lifts the tips),
   // the end of the tail cone, and the beacon on top of the fuselage
   const wingT = Math.max(0.25, r * 0.12);
   const tipX = wingX + rootChord / 2 - sweep * (S / 2) - tipChord / 2;
   // a little above and outside the tip, so the wing does not cover half of the glow
   const tipY = wingY + wingT / 2 + (S / 2) * Math.sin(0.04) + 0.15;
   lamps.left = [tipX, tipY, -(S / 2 + 0.2)];
   lamps.right = [tipX, tipY, S / 2 + 0.2];
   lamps.tail = [joint - Math.cos(rise) * tailLen - 0.2, r + gearH + Math.sin(rise) * tailLen, 0];
   lamps.beacon = [L * 0.04, gearH + (kind === 'beluga' ? r * 3.7 : r * 2) + 0.15, 0];
   g.userData = { props, gear: gearGroup, length: L, rotor: null, lamps };
   for (const m of g.children) m.castShadow = true;
   return g;
}

function buildHeli(g, L, mat, gearH) {
   const body = new THREE.Mesh(new THREE.SphereGeometry(L * 0.16, 12, 10), mat.body);
   body.scale.set(1.5, 1, 0.9);
   body.position.set(L * 0.12, L * 0.16 + gearH, 0);
   g.add(body);
   const boom = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.04, L * 0.025, L * 0.55, 8), mat.body);
   boom.rotation.z = Math.PI / 2;
   boom.position.set(-L * 0.25, L * 0.2 + gearH, 0);
   g.add(boom);
   const fin = new THREE.Mesh(new THREE.BoxGeometry(L * 0.1, L * 0.16, 0.2), mat.tail);
   fin.position.set(-L * 0.5, L * 0.26 + gearH, 0);
   g.add(fin);
   const glass = new THREE.Mesh(new THREE.SphereGeometry(L * 0.1, 10, 8), mat.dark);
   glass.scale.set(1, 0.8, 1.2);
   glass.position.set(L * 0.3, L * 0.2 + gearH, 0);
   g.add(glass);
   const skid = new THREE.Mesh(new THREE.BoxGeometry(L * 0.45, 0.15, 0.15), mat.dark);
   for (const s of [-1, 1]) { const k = skid.clone(); k.position.set(L * 0.12, 0.1, s * L * 0.1); g.add(k); }
   const rotor = new THREE.Group();
   const blade = new THREE.Mesh(new THREE.BoxGeometry(L * 1.0, 0.1, 0.5), mat.rotor);
   rotor.add(blade, blade.clone().rotateY(Math.PI / 2));
   rotor.position.set(L * 0.12, L * 0.34 + gearH, 0);
   g.add(rotor);
   const lamps = {
      left: [L * 0.12, L * 0.16 + gearH, -L * 0.15], right: [L * 0.12, L * 0.16 + gearH, L * 0.15],
      tail: [-L * 0.56, L * 0.26 + gearH, 0], beacon: [L * 0.12, L * 0.31 + gearH, 0],
      landing: [[L * 0.3, gearH + L * 0.06, 0]], taxi: [[L * 0.36, gearH + L * 0.12, 0]],
   };
   g.userData = { props: [], gear: null, length: L, rotor, lamps };
   for (const m of g.children) m.castShadow = true;
   return g;
}

/**
 * A flat tapered surface (wing, stabiliser or fin), root at the origin, extending along +z
 * by `span`; leading edge swept back by `sweep` (metres back per metre span).
 */
function trapezoid(span, root, tip, sweep, thickness, material) {
   const shape = new THREE.Shape();
   shape.moveTo(root / 2, 0);
   shape.lineTo(root / 2 - sweep * span, span);
   shape.lineTo(root / 2 - sweep * span - tip, span);
   shape.lineTo(-root / 2, 0);
   shape.closePath();
   const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
   // shape lies in x/y; rotate so its y (span) maps to +z and extrusion becomes vertical thickness
   geo.rotateX(Math.PI / 2);
   geo.translate(0, thickness / 2, 0);
   return new THREE.Mesh(geo, material);
}
