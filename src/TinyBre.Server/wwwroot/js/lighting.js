// Simulated switching of the airfield lighting (there is no public source for the real state).
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

const QUIET_FROM = 23 * 60 + 30, QUIET_TO = 5 * 60 + 30; // local minutes of day
const HOLD_MS = 10 * 60000;          // stay on after the last traffic
const NEAR_M = 25000, LOW_FT = 6000; // airborne traffic that needs the runway soon

/**
 * Decides when the airfield lighting is on, how bright it is and whether the sequenced flashers
 * run:
 *
 * - Lit when it is dark or visibility is poor, during operating hours.
 * - Quiet hours: Bremen has night flight restrictions (scheduled traffic roughly 06:00–23:00) and
 *   is closed Sat 23:30–Sun 06:00 and Sun 23:30–Mon 06:00. In the quiet hours the lights are
 *   only switched on for traffic: an aircraft approaching, departing or taxiing, or a flight on
 *   the board within the next half hour, and stay on for a while afterwards.
 * - Brightness stage: full in poor visibility and twilight, dimmed in a clear dark night.
 * - The sequenced flashers ("rabbit") only run in poor visibility.
 */
export class LightingSchedule {
   /** The lights start off; traffic in the quiet hours keeps them on for a while. */
   constructor() {
      this.lastTraffic = -Infinity;
   }

   /**
    * snapshot: /api/live data (aircraft, board); env: { sunElev, lowVis }.
    * Returns { on: 0…1, level: 0…1, rabbit: bool, quiet: bool }.
    */
   state(snapshot, env, now = Date.now()) {
      const local = berlinParts(new Date(now));
      const minutes = local.hour * 60 + local.minute;
      const quiet = minutes >= QUIET_FROM || minutes < QUIET_TO;
      if (snapshot && trafficExpected(snapshot, local)) this.lastTraffic = now;
      const active = !quiet || now - this.lastTraffic < HOLD_MS;

      const dusk = 1 - smoothstep(env.sunElev, -2, 4);    // lights needed
      const dark = 1 - smoothstep(env.sunElev, -12, -4);  // deep night: dim
      const need = Math.max(dusk, env.lowVis);
      return {
         on: active ? need : 0,
         level: env.lowVis ? 1 : 0.9 - 0.45 * dark,
         rabbit: env.lowVis > 0,
         quiet,
      };
   }
}

function trafficExpected(snap, local) {
   for (const a of snap.aircraft ?? []) {
      if (a.parkedSince) continue;
      const dist = Math.hypot(a.pos[0], a.pos[1]);
      if (a.ground ? (a.speed ?? 0) > 3 && dist < 4000 : dist < NEAR_M && a.alt < LOW_FT) return true;
   }
   // a flight due within the next 30 minutes (or late by up to 15)
   const nowKey = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute) / 60000;
   for (const f of [...(snap.board?.dep ?? []), ...(snap.board?.arr ?? [])]) {
      const time = f.est ?? f.sched;
      if (!time || !f.date || /annul|cancel/i.test(f.status ?? '')) continue;
      const [y, m, d] = f.date.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
      const key = Date.UTC(y, m - 1, d, hh, mm) / 60000;
      if (key - nowKey <= 30 && key - nowKey >= -15) return true;
   }
   return false;
}

const fmt = new Intl.DateTimeFormat('en-GB', {
   timeZone: 'Europe/Berlin', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
});

function berlinParts(date) {
   const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, +x.value]));
   return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute };
}

function smoothstep(x, a, b) {
   const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
   return t * t * (3 - 2 * t);
}
