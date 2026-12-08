// UI strings for de-DE and en-US. Language follows the browser unless the user picks one.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

const STRINGS = {
   'en-US': {
      title: 'Tiny BRE',
      intro: 'A small live model of Bremen Airport. Aircraft positions, the flight board and the weather are live.',
      departures: 'Departures',
      arrivals: 'Arrivals',
      flightBoard: 'Flight board',
      weather: 'Weather',
      attribution: 'Data & credits',
      language: 'Language',
      noFlights: 'No flights in the next hours.',
      boardUnavailable: 'Flight board currently unavailable.',
      weatherUnavailable: 'Weather currently unavailable.',
      gate: 'Gate',
      wind: 'Wind',
      windCalm: 'calm',
      windVariable: 'variable',
      visibility: 'Visibility',
      clouds: 'Clouds',
      noClouds: 'no significant clouds',
      temperature: 'Temperature',
      dewpoint: 'dew point',
      qnh: 'QNH',
      runwayInUse: 'Runway in use',
      runwaySource_traffic: 'seen in traffic',
      runwaySource_wind: 'from wind',
      runwaySource_default: 'assumed',
      observed: 'observed',
      atisNote: 'There is no public ATIS in Germany; this is decoded from the METAR.',
      cover_FEW: 'few', cover_SCT: 'scattered', cover_BKN: 'broken', cover_OVC: 'overcast', cover_VV: 'vertical visibility',
      aircraft: 'Aircraft',
      registration: 'Registration',
      welcome: 'Welcome to Tiny BRE',
      createdBy: 'Created by',
      compassPoints: ['N', 'E', 'S', 'W'],
      northUp: 'Turn the map to north',
      tramLabel: (n) => `Tram ${n}`,
      tramTowards: (s) => `towards ${s}`,
      tramAt: 'At stop',
      tramNext: 'Next stop',
      tramDelay: 'Punctuality',
      tramOnTime: 'on time',
      tramLate: (m) => `${m} min late`,
      tramEarly: (m) => `${m} min early`,
      tramData: 'Data',
      tramRealTime: 'real time',
      tramScheduled: 'timetable only',
      loading: 'Loading the miniature …',
      showPanel: 'Show panel',
      hidePanel: 'Hide panel',
      parked: 'Parked',
      parkedSince: (time) => `since ${time} (transponder off, last known position)`,
      type: 'Type',
      altitude: 'Altitude',
      speed: 'Ground speed',
      heading: 'Heading',
      vertical: 'Vertical speed',
      onGround: 'on ground',
      route: 'Usual route',
      flight: 'Flight',
      scheduled: 'scheduled',
      expected: 'expected',
      close: 'Close',
      to: 'to',
      from: 'from',
      status_departed: 'departed',
      status_landed: 'landed',
      status_cancelled: 'cancelled',
      status_delayed: 'delayed',
      status_boarding: 'boarding',
      status_gateopen: 'gate open',
      status_finalcall: 'final call',
      status_approach: 'approaching',
      status_checkin: 'check-in',
      live: 'live',
      stale: 'data delayed',
      offline: 'offline',
      aircraftCount: (n) => `${n} aircraft nearby`,
      controlsHint: 'Drag to pan · scroll or pinch to zoom · right-drag or two fingers to rotate · R: north up, view from above',
      controlsHintTouch: 'Swipe to pan · pinch to zoom · turn with two fingers to rotate · swipe two fingers up/down to tilt · tap an aircraft for details',
      sources: [
         ['Map data', '© OpenStreetMap contributors (ODbL)', 'https://www.openstreetmap.org/copyright'],
         ['3D buildings (LoD2)', '© GeoBasis-DE / Landesamt GeoInformation Bremen 2026 (CC BY 4.0, simplified)', 'https://www.geo.bremen.de/'],
         ['Aircraft positions', 'adsb.fi, adsb.lol', 'https://adsb.fi'],
         ['Usual routes', 'VRS standing data via adsb.lol', 'https://www.adsb.lol'],
         ['Flight board', 'bremen-airport.com', 'https://www.bremen-airport.com/fluginfo/fluege/tagesflugplan'],
         ['Weather (METAR)', 'aviationweather.gov', 'https://aviationweather.gov'],
         ['Trams', 'Transitous (VBN/DELFI data)', 'https://transitous.org/sources/'],
         ['Rendering', 'three.js (MIT)', 'https://threejs.org'],
      ],
      disclaimer: 'Unofficial hobby project, not affiliated with Flughafen Bremen GmbH or DFS. Not for navigation.',
   },
   'de-DE': {
      title: 'Tiny BRE',
      intro: 'Ein kleines Live-Modell des Bremer Flughafens. Flugzeugpositionen, Flugplan und Wetter sind live.',
      departures: 'Abflüge',
      arrivals: 'Ankünfte',
      flightBoard: 'Flugplan',
      weather: 'Wetter',
      attribution: 'Daten & Quellen',
      language: 'Sprache',
      noFlights: 'Keine Flüge in den nächsten Stunden.',
      boardUnavailable: 'Flugplan gerade nicht verfügbar.',
      weatherUnavailable: 'Wetter gerade nicht verfügbar.',
      gate: 'Gate',
      wind: 'Wind',
      windCalm: 'still',
      windVariable: 'umlaufend',
      visibility: 'Sicht',
      clouds: 'Wolken',
      noClouds: 'keine signifikante Bewölkung',
      temperature: 'Temperatur',
      dewpoint: 'Taupunkt',
      qnh: 'QNH',
      runwayInUse: 'Betriebsrichtung',
      runwaySource_traffic: 'aus dem Verkehr',
      runwaySource_wind: 'aus dem Wind',
      runwaySource_default: 'angenommen',
      observed: 'beobachtet',
      atisNote: 'In Deutschland gibt es kein öffentliches ATIS; die Angaben stammen aus dem METAR.',
      cover_FEW: 'gering', cover_SCT: 'aufgelockert', cover_BKN: 'durchbrochen', cover_OVC: 'bedeckt', cover_VV: 'Vertikalsicht',
      aircraft: 'Flugzeug',
      registration: 'Kennzeichen',
      welcome: 'Willkommen bei Tiny BRE',
      createdBy: 'Erstellt von',
      compassPoints: ['N', 'O', 'S', 'W'],
      northUp: 'Karte nach Norden ausrichten',
      tramLabel: (n) => `Linie ${n}`,
      tramTowards: (s) => `Richtung ${s}`,
      tramAt: 'An der Haltestelle',
      tramNext: 'Nächster Halt',
      tramDelay: 'Pünktlichkeit',
      tramOnTime: 'pünktlich',
      tramLate: (m) => `${m} min verspätet`,
      tramEarly: (m) => `${m} min zu früh`,
      tramData: 'Daten',
      tramRealTime: 'Echtzeit',
      tramScheduled: 'nur Fahrplan',
      loading: 'Miniatur wird geladen …',
      showPanel: 'Leiste einblenden',
      hidePanel: 'Leiste ausblenden',
      parked: 'Geparkt',
      parkedSince: (time) => `seit ${time} (Transponder aus, letzte bekannte Position)`,
      type: 'Typ',
      altitude: 'Höhe',
      speed: 'Geschwindigkeit',
      heading: 'Kurs',
      vertical: 'Steigrate',
      onGround: 'am Boden',
      route: 'Übliche Strecke',
      flight: 'Flug',
      scheduled: 'geplant',
      expected: 'erwartet',
      close: 'Schließen',
      to: 'nach',
      from: 'aus',
      status_departed: 'gestartet',
      status_landed: 'gelandet',
      status_cancelled: 'annulliert',
      status_delayed: 'verspätet',
      status_boarding: 'Boarding',
      status_gateopen: 'Gate offen',
      status_finalcall: 'letzter Aufruf',
      status_approach: 'im Anflug',
      status_checkin: 'Check-in',
      live: 'live',
      stale: 'Daten verzögert',
      offline: 'offline',
      aircraftCount: (n) => `${n} Flugzeuge in der Nähe`,
      controlsHint: 'Ziehen zum Verschieben · Scrollen oder Zwei-Finger-Zoom · Rechtsklick-Ziehen oder zwei Finger zum Drehen · R: nach Norden, Blick von oben',
      controlsHintTouch: 'Wischen zum Verschieben · Zwei-Finger-Zoom · mit zwei Fingern drehen · mit zwei Fingern hoch/runter wischen zum Kippen · Flugzeug antippen für Details',
      sources: [
         ['Kartendaten', '© OpenStreetMap-Mitwirkende (ODbL)', 'https://www.openstreetmap.org/copyright'],
         ['3D-Gebäude (LoD2)', '© GeoBasis-DE / Landesamt GeoInformation Bremen 2026 (CC BY 4.0, vereinfacht)', 'https://www.geo.bremen.de/'],
         ['Flugzeugpositionen', 'adsb.fi, adsb.lol', 'https://adsb.fi'],
         ['Übliche Strecken', 'VRS Standing Data über adsb.lol', 'https://www.adsb.lol'],
         ['Flugplan', 'bremen-airport.com', 'https://www.bremen-airport.com/fluginfo/fluege/tagesflugplan'],
         ['Wetter (METAR)', 'aviationweather.gov', 'https://aviationweather.gov'],
         ['Straßenbahnen', 'Transitous (Daten von VBN/DELFI)', 'https://transitous.org/sources/'],
         ['Darstellung', 'three.js (MIT)', 'https://threejs.org'],
      ],
      disclaimer: 'Inoffizielles Hobbyprojekt, keine Verbindung zur Flughafen Bremen GmbH oder DFS. Nicht für die Navigation.',
   },
};

/** The supported UI locales: ['en-US', 'de-DE']. */
export const LOCALES = Object.keys(STRINGS);
let locale = pickLocale();

function pickLocale() {
   const saved = localStorage.getItem('tinybre.locale');
   if (saved && STRINGS[saved]) return saved;
   return (navigator.languages ?? [navigator.language]).some((l) => l?.toLowerCase().startsWith('de')) ? 'de-DE' : 'en-US';
}

/** @returns {string} The current UI locale, 'de-DE' or 'en-US'. */
export function getLocale() { return locale; }

/**
 * Switches the UI language and remembers the choice; unknown locales are ignored. The caller re-renders.
 * @param {string} l 'de-DE' or 'en-US'.
 */
export function setLocale(l) {
   if (!STRINGS[l]) return;
   locale = l;
   localStorage.setItem('tinybre.locale', l);
   document.documentElement.lang = l;
}

/**
 * Translates a key into the current locale, falling back to en-US and then to the key itself.
 * @param {string} key Key in the string tables.
 * @param {...any} args Arguments for strings that are functions (plurals, numbers).
 * @returns {string}
 * @example
 * t('departures');        // 'Abflüge' in de-DE
 * t('aircraftCount', 3);  // '3 Flugzeuge in der Nähe'
 */
export function t(key, ...args) {
   const v = STRINGS[locale][key] ?? STRINGS['en-US'][key] ?? key;
   return typeof v === 'function' ? v(...args) : v;
}

/** Maps the German status text of the Bremen flight board to a localized string. */
export function boardStatus(raw) {
   if (!raw) return '';
   const s = raw.toLowerCase();
   const key =
      s.includes('gestartet') ? 'departed' :
      s.includes('gelandet') ? 'landed' :
      s.includes('annul') || s.includes('gestrichen') ? 'cancelled' :
      s.includes('verspät') ? 'delayed' :
      s.includes('boarding') ? 'boarding' :
      s.includes('gate offen') || s.includes('gate geöffnet') ? 'gateopen' :
      s.includes('letzter') ? 'finalcall' :
      s.includes('anflug') ? 'approach' :
      s.includes('check') ? 'checkin' : null;
   return key ? t(`status_${key}`) : raw;
}

/**
 * Number and time formatting in the current locale; times in Bremen local time.
 * @example
 * fmt.number(1013.2, 1);   // '1.013,2' in de-DE
 * fmt.time(new Date());    // '14:05'
 */
export const fmt = {
   number: (n, digits = 0) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n),
   time: (date) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }).format(date),
};

setLocale(locale);
