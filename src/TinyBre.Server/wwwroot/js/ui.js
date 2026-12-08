// Side panel with flight board, weather and credits, and the detail card for aircraft and trams.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import { LOCALES, boardStatus, fmt, getLocale, setLocale, t } from './i18n.js';

const DRAWER_KEY = 'tinybre.panel';
// Phones: the panel becomes a burger menu that starts closed (see app.css, same breakpoint)
const MOBILE = window.matchMedia('(max-width: 640px)');
const TOUCH = window.matchMedia('(pointer: coarse)');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Side panel (board, weather, credits) and the detail card for aircraft and trams. */
export class Ui {
   /** @param {HTMLElement} root The #ui element with the drawer, panel and card containers from index.html. */
   constructor(root) {
      this.root = root;
      this.snapshot = null;
      this.selected = null;
      this.boardTab = 'dep';
      this.open = { board: true, weather: false, attribution: false };
      this.onFlightClick = null;
      this.onClose = null;
      this.lastOk = 0;

      // slide-out drawer; the state survives reloads
      // On phones it always starts closed and the remembered desktop state is left alone.
      this.drawer = root.querySelector('.drawer');
      this.handle = root.querySelector('.drawer-handle');
      this.menuBtn = root.querySelector('.menu-btn');
      this.panel = root.querySelector('.panel');
      this.setDrawer(!MOBILE.matches && localStorage.getItem(DRAWER_KEY) !== 'collapsed', false);
      const toggle = () => this.setDrawer(!this.drawerOpen);
      this.handle.addEventListener('click', toggle);
      this.menuBtn.addEventListener('click', toggle);
      MOBILE.addEventListener('change', (e) => { if (e.matches) this.setDrawer(false, false); });
      // the drawer had its initial state from the inline script in index.html; reveal it now
      // (one frame later, so the state is applied without a slide animation)
      requestAnimationFrame(() => root.classList.add('ready'));

      root.addEventListener('click', (e) => {
         const el = e.target.closest('[data-action]');
         if (!el) return;
         const { action, value } = el.dataset;
         if (action === 'toggle') { this.open[value] = !this.open[value]; this.render(); }
         if (action === 'tab') { this.boardTab = value; this.render(); }
         if (action === 'locale') { setLocale(value); this.render(); }
         if (action === 'flight') this.onFlightClick?.(value);
         if (action === 'close') this.onClose?.();
      });
      this.render();
   }

   /**
    * Shows a new /api/live snapshot and marks the connection as live.
    * @param {object} s The snapshot.
    */
   setSnapshot(s) {
      this.snapshot = s;
      this.lastOk = Date.now();
      this.render();
   }

   /**
    * Shows the detail card for an aircraft or a tram, or hides it.
    * @param {object|null} aircraft Aircraft from the snapshot, tram data from Trams.info, or null.
    */
   setSelected(aircraft) {
      this.selected = aircraft;
      this.renderCard();
   }

   /** @returns {boolean} Whether the side panel is open. */
   get drawerOpen() { return !this.drawer.classList.contains('collapsed'); }

   /**
    * Opens or closes the side panel.
    * @param {boolean} open
    * @param {boolean} [remember=true] Store the state for the next visit (desktop only).
    */
   setDrawer(open, remember = true) {
      this.drawer.classList.toggle('collapsed', !open);
      if (remember && !MOBILE.matches) localStorage.setItem(DRAWER_KEY, open ? 'open' : 'collapsed');
      this.renderHandle();
   }

   /** Phones: get the panel out of the way when the user turns to the map. */
   closeDrawerOnMobile() {
      if (MOBILE.matches && this.drawerOpen) this.setDrawer(false, false);
   }

   /** Re-renders panel, menu button and card, e.g. after new data or a language switch. */
   render() {
      // Replace the markup only when it changed: rebuilding it every poll would swallow taps
      // that land in between (the touched element disappears before "click" fires).
      const html = this.panelHtml();
      if (html !== this._panelHtml) {
         this._panelHtml = html;
         this.panel.innerHTML = html;
      }
      this.menuBtn.dataset.status = this.status()[0];
      this.renderHandle();
      this.renderCard();
   }

   /** Updates labels and state of the drawer handle and the menu button. */
   renderHandle() {
      const open = this.drawerOpen;
      const label = t(open ? 'hidePanel' : 'showPanel');
      for (const b of [this.handle, this.menuBtn]) {
         b.setAttribute('aria-label', label);
         b.title = label;
         b.setAttribute('aria-expanded', String(open));
      }
      this.menuBtn.classList.toggle('open', open);
   }

   /** Shows, updates or hides the detail card for the current selection. */
   renderCard() {
      const card = this.root.querySelector('.card');
      card.hidden = !this.selected;
      if (!this.selected) { this._cardHtml = null; return; }
      const html = this.cardHtml(this.selected);
      if (html !== this._cardHtml) { this._cardHtml = html; card.innerHTML = html; }
   }

   /**
    * Connection state: offline after 30 s without a snapshot, stale when the ADS-B data is older than 20 s.
    * @returns {[string, string]} CSS class and localized label.
    */
   status() {
      const age = Date.now() - this.lastOk;
      const adsbAge = this.snapshot?.sources?.adsbAt ? Date.now() - Date.parse(this.snapshot.sources.adsbAt) : Infinity;
      if (!this.snapshot || age > 30000) return ['offline', t('offline')];
      if (adsbAge > 20000) return ['stale', t('stale')];
      return ['live', t('live')];
   }

   /** @returns {string} Markup of the side panel. */
   panelHtml() {
      const s = this.snapshot;
      const [cls, label] = this.status();
      const count = s?.aircraft?.length ?? 0;
      return `
         <header>
            <h1>${esc(t('title'))}</h1>
            <span class="status ${cls}">${esc(label)}</span>
         </header>
         <p class="intro">${esc(t('intro'))}</p>
         <p class="hint">${esc(t('aircraftCount', count))} · ${esc(t(TOUCH.matches ? 'controlsHintTouch' : 'controlsHint'))}</p>
         ${this.section('board', t('flightBoard'), this.boardHtml())}
         ${this.section('weather', t('weather'), this.weatherHtml())}
         ${this.section('attribution', t('attribution'), this.attributionHtml())}
         <footer>
            <span>${esc(t('language'))}:</span>
            ${LOCALES.map((l) => `<button class="link ${l === getLocale() ? 'active' : ''}" data-action="locale" data-value="${l}">${l.slice(0, 2).toUpperCase()}</button>`).join(' ')}
            <span class="credit">${esc(t('createdBy'))} <a href="https://github.com/thomerow" target="_blank" rel="noopener">Thorsten Kummerow</a></span>
         </footer>`;
   }

   /**
    * Collapsible panel section; the body is only rendered while the section is open.
    * @param {string} id Key in this.open.
    * @param {string} title Plain text, escaped here.
    * @param {string} body Markup.
    */
   section(id, title, body) {
      return `
         <section class="${this.open[id] ? 'open' : ''}">
            <button class="section-head" data-action="toggle" data-value="${id}">${esc(title)}<span class="chev">›</span></button>
            ${this.open[id] ? `<div class="section-body">${body}</div>` : ''}
         </section>`;
   }

   /** @returns {string} Markup of the flight board tab that is selected. */
   boardHtml() {
      const board = this.snapshot?.board;
      if (!board?.fetchedAt) return `<p class="muted">${esc(t('boardUnavailable'))}</p>`;
      const list = this.boardTab === 'dep' ? board.dep : board.arr;
      const today = berlinDate(new Date());
      const nowKey = `${today} ${String(Math.floor(minutesOfDay(new Date()) / 60)).padStart(2, '0')}:${String(minutesOfDay(new Date()) % 60).padStart(2, '0')}`;
      const hourAgo = shiftKey(nowKey, -60);
      // from one hour ago onwards, across the day boundary
      const rows = list
         .map((f) => ({ ...f, key: `${f.date ?? today} ${f.est ?? f.sched ?? ''}` }))
         .filter((f) => f.key >= hourAgo)
         .sort((a, b) => a.key.localeCompare(b.key))
         .slice(0, 14);
      const matched = new Map((this.snapshot.aircraft ?? []).filter((a) => a.flight).map((a) => [a.flight.flight, a.hex]));
      const tabs = ['dep', 'arr'].map((k) => `<button class="tab ${this.boardTab === k ? 'active' : ''}" data-action="tab" data-value="${k}">${esc(t(k === 'dep' ? 'departures' : 'arrivals'))}</button>`).join('');
      if (!rows.length) return `<div class="tabs">${tabs}</div><p class="muted">${esc(t('noFlights'))}</p>`;
      return `
         <div class="tabs">${tabs}</div>
         <table class="board">
            ${rows.map((f) => {
               const hex = matched.get(f.flight);
               const delayed = f.est && f.sched && f.est !== f.sched;
               return `<tr class="${hex ? 'tracked' : ''}" ${hex ? `data-action="flight" data-value="${hex}"` : ''}>
                  <td class="time">${f.date && f.date !== today ? `<small>${esc(weekday(f.date))}</small>` : ''}${esc(f.sched ?? '')}${delayed ? `<small>${esc(f.est)}</small>` : ''}</td>
                  <td class="fno">${esc(f.flight)}${hex ? ' <span class="dot" title="live"></span>' : ''}</td>
                  <td class="place">${esc(f.airport ?? '')}</td>
                  <td class="st">${esc(boardStatus(f.status))}${f.gate && this.boardTab === 'dep' ? `<small>${esc(t('gate'))} ${esc(f.gate)}</small>` : ''}</td>
               </tr>`;
            }).join('')}
         </table>`;
   }

   /** @returns {string} Markup of the decoded METAR. */
   weatherHtml() {
      const w = this.snapshot?.weather;
      if (!w) return `<p class="muted">${esc(t('weatherUnavailable'))}</p>`;
      const wind = !w.windSpeed ? t('windCalm')
         : `${w.windDir == null ? t('windVariable') : `${String(w.windDir).padStart(3, '0')}°`} / ${w.windSpeed} kt${w.windGust ? ` (G${w.windGust})` : ''}`;
      const clouds = w.clouds?.length
         ? w.clouds.map((c) => `${t(`cover_${c.cover}`)}${c.base != null ? ` ${fmt.number(c.base)} ft` : ''}`).join(', ')
         : t('noClouds');
      const rows = [
         [t('runwayInUse'), `<strong class="rwy">${esc(w.runway)}</strong> <small>(${esc(t(`runwaySource_${w.runwaySource}`))})</small>`],
         [t('wind'), esc(wind)],
         [t('visibility'), esc(visibilityText(w.raw))],
         [t('clouds'), esc(clouds)],
         [t('temperature'), w.temp != null ? `${fmt.number(w.temp)} °C <small>(${esc(t('dewpoint'))} ${fmt.number(w.dewpoint)} °C)</small>` : '–'],
         [t('qnh'), w.qnh != null ? `${w.qnh} hPa` : '–'],
      ];
      return `
         <dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
         <code class="metar">${esc(w.raw ?? '')}</code>
         <p class="muted small">${esc(t('atisNote'))}${w.observedAt ? ` ${esc(t('observed'))} ${fmt.time(new Date(w.observedAt))}` : ''}</p>`;
   }

   /** @returns {string} Markup of the data sources and the disclaimer. */
   attributionHtml() {
      return `
         <ul class="credits">${t('sources').map(([what, who, url]) => `<li><span>${esc(what)}</span><a href="${esc(url)}" target="_blank" rel="noopener">${esc(who)}</a></li>`).join('')}</ul>
         <p class="muted small">${esc(t('disclaimer'))}</p>`;
   }

   /**
    * @param {object} a Aircraft from the snapshot, or tram data (kind 'tram').
    * @returns {string} Markup of the detail card.
    */
   cardHtml(a) {
      if (a.kind === 'tram') return this.tramCardHtml(a);
      const f = a.flight;
      const title = f?.flight ?? a.callsign ?? a.reg ?? a.hex.toUpperCase();
      const sub = f ? `${t(f.kind === 'dep' ? 'to' : 'from')} ${f.airport ?? ''}` : a.route?.codes ? `${t('route')}: ${a.route.codes}` : '';
      const rows = [
         [t('type'), a.desc ?? a.type],
         [t('registration'), a.reg],
         a.parkedSince ? [t('parked'), t('parkedSince', fmt.time(new Date(a.parkedSince)))] : null,
         [t('altitude'), a.ground ? t('onGround') : `${fmt.number(a.alt)} ft`],
         [t('speed'), a.speed != null && !a.parkedSince ? `${fmt.number(a.speed)} kt` : null],
         [t('heading'), a.heading != null ? `${fmt.number(a.heading)}°` : null],
         [t('vertical'), !a.ground && a.climb ? `${a.climb > 0 ? '+' : ''}${fmt.number(a.climb)} ft/min` : null],
         f ? [t('flight'), `${f.airline ?? ''} · ${t('scheduled')} ${f.sched ?? '–'}${f.est && f.est !== f.sched ? `, ${t('expected')} ${f.est}` : ''}`] : null,
         f?.gate ? [t('gate'), f.gate] : null,
         f?.status ? ['Status', boardStatus(f.status)] : null,
      ].filter((r) => r && r[1] != null && r[1] !== '');
      return `
         <button class="close" data-action="close" aria-label="${esc(t('close'))}">×</button>
         <h2>${esc(title)}</h2>
         ${sub ? `<p class="sub">${esc(sub)}</p>` : ''}
         <dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
   }

   /** Card for a tram (data from Trams.info). */
   tramCardHtml(m) {
      const stop = (s) => s?.replace(/^Bremen\s+/, '');
      const delay = !m.realTime ? null
         : m.delayMin > 0 ? t('tramLate', m.delayMin) : m.delayMin < 0 ? t('tramEarly', -m.delayMin) : t('tramOnTime');
      const rows = [
         m.atStop ? [t('tramAt'), stop(m.atStop)] : null,
         [t('tramNext'), stop(m.nextStop)],
         [t('tramDelay'), delay],
         [t('tramData'), t(m.realTime ? 'tramRealTime' : 'tramScheduled')],
      ].filter((r) => r && r[1] != null && r[1] !== '');
      return `
         <button class="close" data-action="close" aria-label="${esc(t('close'))}">×</button>
         <h2><span class="tram-badge" style="${m.color ? `--line:${esc(m.color)};--line-text:${esc(m.textColor ?? '#fff')}` : ''}">${esc(m.line)}</span> ${esc(t('tramLabel', m.line))}</h2>
         ${m.towards ? `<p class="sub">${esc(t('tramTowards', stop(m.towards)))}</p>` : ''}
         <dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
   }
}

function berlinDate(d) {
   return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d); // yyyy-MM-dd
}

/** Shifts a "yyyy-MM-dd HH:mm" key by some minutes (string compare stays valid). */
function shiftKey(key, minutes) {
   const [d, hm] = key.split(' ');
   const date = new Date(`${d}T${hm}:00Z`);
   date.setUTCMinutes(date.getUTCMinutes() + minutes);
   return date.toISOString().slice(0, 16).replace('T', ' ');
}

function weekday(isoDate) {
   return new Intl.DateTimeFormat(getLocale(), { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${isoDate}T12:00:00Z`));
}

function minutesOfDay(d) {
   const [h, m] = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin' }).format(d).split(':');
   return +h * 60 + +m;
}

/** Visibility from the raw METAR (metres, 9999 → "≥ 10 km", CAVOK). */
function visibilityText(raw) {
   if (!raw) return '–';
   if (/\bCAVOK\b/.test(raw)) return 'CAVOK';
   const m = /\s(\d{4})(?:NDV)?\s/.exec(raw.replace(/^.*?KT\s/, ' '));
   if (!m) return '–';
   const v = +m[1];
   return v >= 9999 ? '≥ 10 km' : v >= 5000 ? `${fmt.number(v / 1000, 1)} km` : `${fmt.number(v)} m`;
}
