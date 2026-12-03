import { getLocale, t } from './i18n.js';

// A floating comic compass rose in the top-right corner. It is plain SVG laid out in CSS 3D:
// the rose is tilted and turned with the camera, so it shows heading and tilt at a glance; the
// letters stand upright facing the viewer. Clicking it turns the map back to north.

const INK = '#2b2233', PAPER = '#fffdf7';
const MAIN = { light: PAPER, dark: '#8b8496' };
const NORTH = { light: '#ff6a5c', dark: '#c8352b' };
const DIAGONAL = { light: '#ffe48a', dark: '#e0a91c' };

/** One star point as two triangles (lit and shaded half), pointing at compass angle deg. */
function point(deg, length, halfWidth, colors) {
  const a = (deg * Math.PI) / 180;
  const tip = [Math.sin(a) * length, -Math.cos(a) * length];
  const left = [-Math.cos(a) * halfWidth, -Math.sin(a) * halfWidth];
  const right = [Math.cos(a) * halfWidth, Math.sin(a) * halfWidth];
  const f = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  return `<path d="M0,0 L${f(left)} L${f(tip)} Z" fill="${colors.light}"/>` +
    `<path d="M0,0 L${f(tip)} L${f(right)} Z" fill="${colors.dark}"/>`;
}

function discSvg() {
  const ticks = [];
  for (let i = 0; i < 24; i++) {
    const a = (i * 15 * Math.PI) / 180, r0 = i % 2 ? 68 : 63;
    ticks.push(`<line x1="${(Math.sin(a) * r0).toFixed(1)}" y1="${(-Math.cos(a) * r0).toFixed(1)}" x2="${(Math.sin(a) * 74).toFixed(1)}" y2="${(-Math.cos(a) * 74).toFixed(1)}"/>`);
  }
  return `<svg viewBox="-100 -100 200 200" aria-hidden="true">
    <circle r="78" fill="${PAPER}" stroke="${INK}" stroke-width="5"/>
    <circle r="58" fill="none" stroke="${INK}" stroke-width="2.5"/>
    <g stroke="${INK}" stroke-width="3" stroke-linecap="round">${ticks.join('')}</g>
  </svg>`;
}

function starSvg() {
  const diagonals = [45, 135, 225, 315].map((d) => point(d, 58, 12, DIAGONAL)).join('');
  const mains = [90, 180, 270].map((d) => point(d, 94, 16, MAIN)).join('') + point(0, 94, 16, NORTH);
  return `<svg viewBox="-100 -100 200 200" aria-hidden="true">
    <g stroke="${INK}" stroke-width="3.5" stroke-linejoin="round">${diagonals}${mains}</g>
    <circle r="10" fill="#ffcf33" stroke="${INK}" stroke-width="3.5"/>
  </svg>`;
}

/** Simplified variant for small screens: just a two-tone needle. */
function needleSvg() {
  return `<svg viewBox="-100 -100 200 200" aria-hidden="true">
    <g stroke="${INK}" stroke-width="6" stroke-linejoin="round">${point(0, 92, 26, NORTH)}${point(180, 92, 26, MAIN)}</g>
    <circle r="13" fill="#ffcf33" stroke="${INK}" stroke-width="6"/>
  </svg>`;
}

export class Compass {
  constructor(parent, stage) {
    this.stage = stage;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'compass';
    el.innerHTML = `
      <div class="compass-plane">
        <div class="compass-shadow"></div>
        <div class="compass-float">
          <div class="compass-edge" style="--z:-6px"></div>
          <div class="compass-edge" style="--z:-4px"></div>
          <div class="compass-edge" style="--z:-2px"></div>
          <div class="compass-disc">${discSvg()}</div>
          <div class="compass-star">${starSvg()}</div>
          <div class="compass-needle">${needleSvg()}</div>
          ${[0, 90, 180, 270].map((d, i) => `<span class="compass-letter${i === 0 ? ' north' : ''}${i % 2 ? ' side' : ''}" style="--x:${Math.sin((d * Math.PI) / 180).toFixed(3)};--y:${(-Math.cos((d * Math.PI) / 180)).toFixed(3)}"></span>`).join('')}
        </div>
      </div>`;
    parent.appendChild(el);
    this.el = el;
    this.plane = el.querySelector('.compass-plane');
    this.letters = [...el.querySelectorAll('.compass-letter')];
    this._key = '';
    this._locale = null;
    el.addEventListener('click', () => this.turnNorth());
  }

  /** Call every frame: follows the camera (cheap when nothing changed). */
  update() {
    const v = this.stage.view;
    const key = `${v.heading.toFixed(1)}|${v.tilt.toFixed(1)}`;
    if (key !== this._key) {
      this._key = key;
      this.plane.style.setProperty('--h', `${v.heading}deg`);
      this.plane.style.setProperty('--a', `${90 - v.tilt}deg`);
    }
    if (this._locale !== getLocale()) {
      this._locale = getLocale();
      t('compassPoints').forEach((s, i) => { this.letters[i].textContent = s; });
      this.el.title = t('northUp');
      this.el.setAttribute('aria-label', t('northUp'));
    }
  }

  /** Turns the view back to north along the shorter way; a drag by the user takes over. */
  turnNorth() {
    const v = this.stage.view;
    const from = v.heading, to = from - (((from % 360) + 540) % 360 - 180);
    if (Math.abs(to - from) < 0.1) return;
    const start = performance.now(), duration = 600;
    let expected = from;
    const step = (now) => {
      if (Math.abs(v.heading - expected) > 1e-6) return; // the user rotated meanwhile
      const k = Math.min(1, (now - start) / duration), e = 1 - (1 - k) ** 3;
      v.heading = expected = from + (to - from) * e;
      this.stage._applyView();
      if (k < 1) requestAnimationFrame(step);
      else v.heading = 0; // same view as `to`, keeps the heading small
    };
    requestAnimationFrame(step);
  }
}
