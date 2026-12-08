// Low-precision solar position (NOAA approximation), good to a fraction of a degree.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

const RAD = Math.PI / 180;

/** Returns { azimuth, elevation } in degrees (azimuth clockwise from north). */
export function sunPosition(date, lat, lon) {
   const jd = date.getTime() / 86400000 + 2440587.5;
   const n = jd - 2451545.0;
   const L = (280.46 + 0.9856474 * n) % 360;
   const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
   const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
   const eps = (23.439 - 0.0000004 * n) * RAD;
   const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
   const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
   const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
   const lst = (gmst * 15 + lon) * RAD;
   const ha = lst - ra;
   const phi = lat * RAD;
   const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
   const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
   return { azimuth: (az / RAD + 360) % 360, elevation: el / RAD };
}
