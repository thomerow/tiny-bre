// Frontend entry point: loads the data, builds the scene and runs the polling and render loops.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { Stage } from './scene.js';
import { buildGround } from './ground.js';
import { loadLod2, buildOsmBuildings } from './buildings.js';
import { Traffic } from './traffic.js';
import { Trams } from './trams.js';
import { Ui } from './ui.js';
import { Compass } from './compass.js';
import { sunPosition } from './sun.js';
import { createDemo, standsFrom } from './demo.js';
import { AirfieldLights } from './lights.js';
import { LightingSchedule } from './lighting.js';
import { makeBuildingMaterial, windowShares } from './windows.js';
import { StreetLights } from './streetlights.js';
import { ApronFloodlights } from './floodlights.js';
import { t } from './i18n.js';

const ORIGIN = { lat: 53.0475, lon: 8.7867 };
const POLL_MS = 2000;

async function main() {
   const loading = document.getElementById('loading');
   loading.querySelector('.loading-title').textContent = t('welcome');
   loading.querySelector('.loading-text').textContent = t('loading');
   revealLoadingCopy(loading);
   const airport = await fetch('data/airport.json').then((r) => r.json());
   const stage = new Stage(document.getElementById('view'), airport.box);
   window.tinybre = { stage }; // handy for debugging in the console

   const toonVertex = makeBuildingMaterial(stage); // buildings: toon with lit windows at night
   const ground = buildGround(airport, (c, o) => stage.toon(c, o));
   stage.scene.add(ground);
   stage.scene.add(buildOsmBuildings(airport.buildings, toonVertex));
   loadLod2(toonVertex).then((mesh) => stage.scene.add(mesh));

   const airfieldLights = new AirfieldLights(airport);
   stage.scene.add(airfieldLights.points);
   const env = { night: 0, lowVis: 0, runway: '26', sunElev: 0 };
   const schedule = new LightingSchedule();
   let lastSnap = null;
   const lighting = { on: 0, level: 1, rabbit: false, target: 0 };
   window.tinybre.lighting = lighting;

   const ui = new Ui(document.getElementById('ui'));
   const compass = new Compass(document.getElementById('ui'), stage);

   // R: north up, straight down (as in Google Earth)
   window.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() !== 'r' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      stage.animateView({ heading: 0, tilt: 90 });
   });
   loading.classList.add('done');
   setTimeout(() => loading.remove(), 500);
   const traffic = new Traffic(stage, airport.box, document.getElementById('labels'));
   traffic.stands = standsFrom(airport);
   window.tinybre.traffic = traffic;

   // street lights; ?lamps=pole,glow,pool picks the layers, ?lampColor=led|sodium|mixed the colour
   const lampParams = new URLSearchParams(location.search);
   const lampLayers = lampParams.get('lamps')?.split(',');
   const streetLights = new StreetLights(stage, airport, ground.userData.surfaceAt, {
      ...(lampLayers ? Object.fromEntries(['pole', 'glow', 'pool'].map((k) => [k, lampLayers.includes(k)])) : {}),
      ...(lampParams.get('lampColor') ? { color: lampParams.get('lampColor') } : {}),
      ...(lampParams.get('lampGlow') === 'strong' ? { glowScale: 2 } : {}),
      deckAt: ground.userData.deckAt,
   });
   streetLights.lightTrees(ground.userData.trees);
   window.tinybre.streetLights = streetLights;
   const floodlights = new ApronFloodlights(stage, airport);
   window.tinybre.floodlights = floodlights;

   const trams = new Trams(stage, airport, document.getElementById('labels'), ground.userData.surfaceAt);
   window.tinybre.trams = trams;
   trams.start();

   // one selection at a time: an aircraft or a tram
   traffic.onSelect = (a) => { if (a) trams.select(null); if (a || !trams.selected) ui.setSelected(a); };
   trams.onSelect = (m) => { if (m && traffic.selected) traffic.select(null); if (m || !traffic.selected) ui.setSelected(m); };
   ui.onClose = () => { traffic.select(null); trams.select(null); };
   ui.onFlightClick = (hex) => {
      ui.closeDrawerOnMobile();
      traffic.select(hex);
      const p = traffic.get(hex);
      if (p?.obj) stage.focusOn(p.obj.position, Math.min(stage.view.height, 900));
   };
   stage.onTap = (x, y) => {
      ui.closeDrawerOnMobile();
      const plane = traffic.pick(x, y), tram = trams.pick(x, y);
      if (tram && (!plane || tram.d < 20)) { traffic.select(null); trams.select(tram.id); }
      else { trams.select(null); traffic.select(plane); }
   };

   // --- live data ----------------------------------------------------------------------
   const demo = new URLSearchParams(location.search).has('demo') ? createDemo(airport) : null;
   async function poll() {
      try {
         let snap = await fetch('api/live', { cache: 'no-store' }).then((r) => r.json());
         if (demo) snap = demo(snap);
         traffic.update(snap);
         lastSnap = snap;
         ui.setSnapshot(snap);
         if (snap.weather) {
            env.runway = snap.weather.runway;
            env.lowVis = lowVisibility(snap.weather);
         }
         if (traffic.selected) ui.setSelected(snap.aircraft.find((a) => a.hex === traffic.selected) ?? ui.selected);
      } catch (e) {
         console.warn('live poll failed', e);
         ui.render();
      }
   }
   poll();
   setInterval(poll, POLL_MS);

   // --- sun & sky ------------------------------------------------------------------------
   function updateSun() {
      const { azimuth, elevation } = sunPosition(new Date(), ORIGIN.lat, ORIGIN.lon);
      stage.setSunDirection(azimuth, elevation);
      const forced = new URLSearchParams(location.search).get('sun'); // ?sun=-10 to preview night
      const elev = forced != null ? +forced : elevation;
      const day = THREE.MathUtils.smoothstep(elev, -6, 6);   // civil twilight blend
      env.night = 1 - THREE.MathUtils.smoothstep(elev, -2, 4);
      env.sunElev = elev;
      // daylight: warm sun + bright sky; night: dim blue "moonlight" so lights pop
      stage.sun.intensity = 0.25 + 1.95 * day;
      stage.sun.color.setRGB(0.55 + 0.45 * day, 0.62 + 0.36 * day, 0.85 + 0.12 * day);
      stage.hemi.intensity = 0.5 + 1.1 * day;
      stage.hemi.color.setRGB(0.42 + 0.58 * day, 0.48 + 0.5 * day, 0.75 + 0.22 * day);
      stage.hemi.groundColor.setRGB(0.25 + 0.47 * day, 0.27 + 0.51 * day, 0.35 + 0.29 * day);
      stage.scene.background.setRGB(0.12 + 0.84 * day, 0.14 + 0.8 * day, 0.24 + 0.67 * day);
   }
   updateSun();
   setInterval(updateSun, 60000);

   // --- loop -----------------------------------------------------------------------------
   let last = performance.now();
   function frame(now) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      traffic.tick(dt);
      trams.tick();
      // the tower switches the lighting; fade over about two seconds
      if (now - (lighting.checked ?? -Infinity) > 1000) {
         const ls = schedule.state(lastSnap, env);
         Object.assign(lighting, { target: ls.on, level: ls.level, rabbit: ls.rabbit, quiet: ls.quiet, checked: now });
         const clock = clockOverride ?? berlinMinutes(new Date());
         toonVertex.userData.windows.update(1 - THREE.MathUtils.smoothstep(env.sunElev, -6, 3), windowShares(clock, ls.quiet));
      }
      lighting.on += Math.sign(lighting.target - lighting.on) * Math.min(Math.abs(lighting.target - lighting.on), dt * 0.5);
      airfieldLights.update(now / 1000, { on: lighting.on, level: lighting.level, rabbit: lighting.rabbit, runway: env.runway, viewHeight: stage.view.height });
      traffic.updateLights(now / 1000, env.night);
      const dusk = 1 - THREE.MathUtils.smoothstep(env.sunElev, -3, 1); // twilight sensor
      streetLights.update(dusk, stage.view.height);
      trams.setLights(dusk, stage.view.height);
      // apron floodlights: dimmed in the quiet night hours unless traffic is expected
      floodlights.update(dusk * (lighting.quiet ? Math.max(0.25, lighting.target) : 1), stage.view.height);
      stage.render();
      compass.update();
      requestAnimationFrame(frame);
   }
   requestAnimationFrame(frame);
}

/** Local time in Bremen as minutes of the day. */
function berlinMinutes(d) {
   const [h, m] = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin' }).format(d).split(':');
   return +h * 60 + +m;
}

/** ?clock=22:30 previews the window lighting at another time of day (with ?sun=-10 for darkness). */
const clockOverride = (() => {
   const v = new URLSearchParams(location.search).get('clock');
   const m = v && /^(\d{1,2}):(\d{2})$/.exec(v);
   return m ? +m[1] * 60 + +m[2] : null;
})();

/** 0…1: airfield lighting is also switched on in poor visibility or low ceilings. */
function lowVisibility(w) {
   const vis = /\s(\d{4})(?:NDV)?\s/.exec((w.raw ?? '').replace(/^.*?KT\s/, ' '));
   const metres = vis ? +vis[1] : 9999;
   const ceiling = Math.min(...(w.clouds ?? []).filter((c) => c.cover === 'BKN' || c.cover === 'OVC' || c.cover === 'VV').map((c) => c.base ?? 99999), 99999);
   return metres < 5000 || ceiling < 1000 ? 1 : 0;
}

/**
 * Let the loading badge glide up from the page centre and fade in the copy below it (see the
 * loading styles in app.css). --lift is measured from the filled-in copy, as the title may wrap.
 */
function revealLoadingCopy(loading) {
   const copy = loading.querySelector('.loading-copy');
   const lift = (copy.offsetHeight + parseFloat(getComputedStyle(copy).marginTop)) / 2;
   loading.style.setProperty('--lift', `${lift}px`);
   // start the transition from the corrected position, not the fallback
   requestAnimationFrame(() => requestAnimationFrame(() => loading.classList.add('has-text')));
}

main().catch((e) => {
   console.error(e);
   document.getElementById('loading')?.remove();
   document.getElementById('view').textContent = String(e);
});
