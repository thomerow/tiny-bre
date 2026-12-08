// Renderer, camera, map controls and the ink outline pass.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

import * as THREE from 'three';
import { BACKGROUND, INK } from './style.js';
import { LIGHT_LAYER } from './lights.js';

const GESTURE_DECIDE_PX = 10;  // two-finger movement before deciding between tilt and rotate/zoom
const GESTURE_GIVE_UP_PX = 48; // still ambiguous after this much finger travel → rotate/zoom

/**
 * Renderer, oblique orthographic camera with map-style controls, toon lighting and
 * a screen-space ink outline pass (edges from depth and normal discontinuities).
 */
export class Stage {
   /**
    * @param {HTMLElement} container Element the canvas is added to; the view fills it.
    * @param {number[]} box Model extent [minX, minY, maxX, maxY] in local metres; panning stays inside it.
    */
   constructor(container, box) {
      this.container = container;
      this.box = box;

      this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      container.appendChild(this.renderer.domElement);

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(BACKGROUND);

      // --- camera: orthographic, looking down at `tilt` from azimuth `heading` ---------
      this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, 20000);
      this.view = {
         target: new THREE.Vector3(0, 0, 0),
         heading: -20,     // degrees; 0 = looking north
         tilt: 42,         // degrees above the horizon
         height: 2600,     // visible world height in metres (smaller = zoomed in)
      };

      // --- lights ----------------------------------------------------------------------
      this.hemi = new THREE.HemisphereLight(0xfffbf0, 0xb7c7a3, 1.6);
      this.scene.add(this.hemi);
      this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(4096, 4096);
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.6;
      this.scene.add(this.sun, this.sun.target);
      this.setSunDirection(200, 35);

      // --- toon gradient shared by all toon materials ---------------------------------
      const steps = new Uint8Array([90, 170, 255]);
      this.gradient = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat);
      this.gradient.minFilter = this.gradient.magFilter = THREE.NearestFilter;
      this.gradient.needsUpdate = true;

      this._initOutline();
      this._initControls();
      this.resize();
      window.addEventListener('resize', () => this.resize());
   }

   /**
    * Toon material with the shared three-step gradient.
    * @param {number} color sRGB hex.
    * @param {object} [opts] Further THREE.MeshToonMaterial parameters.
    * @returns {THREE.MeshToonMaterial}
    */
   toon(color, opts = {}) {
      return new THREE.MeshToonMaterial({ color, gradientMap: this.gradient, ...opts });
   }

   /** azimuth: compass degrees the light comes from; elevation in degrees. */
   setSunDirection(azimuth, elevation) {
      const az = THREE.MathUtils.degToRad(azimuth), el = THREE.MathUtils.degToRad(Math.max(elevation, 8));
      const d = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
      this._sunDir = d;
      this._updateShadowCamera();
   }

   _updateShadowCamera() {
      // shadow frustum follows the view so detail is spent where the user looks
      const half = Math.min(this.view.height * 0.9, 2500);
      const cam = this.sun.shadow.camera;
      cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
      cam.near = 10; cam.far = 8000;
      cam.updateProjectionMatrix();
      this.sun.target.position.copy(this.view.target);
      this.sun.position.copy(this.view.target).addScaledVector(this._sunDir, 4000);
      this.sun.shadow.mapSize.set(4096, 4096);
   }

   // ------------------------------------------------------------------ outline pass

   _initOutline() {
      const opts = { type: THREE.HalfFloatType, samples: 0 };
      this.rtColor = new THREE.WebGLRenderTarget(1, 1, { ...opts, samples: 4 });
      this.rtNormal = new THREE.WebGLRenderTarget(1, 1, opts);
      this.rtNormal.depthTexture = new THREE.DepthTexture(1, 1);
      this.rtNormal.depthTexture.type = THREE.FloatType;
      this.normalMaterial = new THREE.MeshNormalMaterial();

      this.composite = new THREE.Mesh(
         new THREE.PlaneGeometry(2, 2),
         new THREE.ShaderMaterial({
            uniforms: {
               tColor: { value: this.rtColor.texture },
               tNormal: { value: this.rtNormal.texture },
               tDepth: { value: this.rtNormal.depthTexture },
               texel: { value: new THREE.Vector2() },
               depthRange: { value: 1 },
               depthScale: { value: 1 },
               ink: { value: new THREE.Color(INK) },
               thickness: { value: 1 },
            },
            vertexShader: /* glsl */ `
               varying vec2 vUv;
               void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
            fragmentShader: /* glsl */ `
               uniform sampler2D tColor, tNormal, tDepth;
               uniform vec2 texel;
               uniform float depthRange, depthScale, thickness;
               uniform vec3 ink;
               varying vec2 vUv;

               float d(vec2 uv) { return texture2D(tDepth, uv).r * depthRange; }  // orthographic: linear metres
               vec3 n(vec2 uv) { return texture2D(tNormal, uv).rgb * 2.0 - 1.0; }

               void main() {
                  vec4 base = texture2D(tColor, vUv);
                  vec2 o = texel * thickness;
                  float dc = d(vUv);
                  vec3 nc = n(vUv);
                  float edge = 0.0;
                  // depth: compare against neighbours; threshold grows with distance-per-pixel
                  float dd = 0.0;
                  dd = max(dd, abs(d(vUv + vec2(o.x, 0.0)) - dc));
                  dd = max(dd, abs(d(vUv - vec2(o.x, 0.0)) - dc));
                  dd = max(dd, abs(d(vUv + vec2(0.0, o.y)) - dc));
                  dd = max(dd, abs(d(vUv - vec2(0.0, o.y)) - dc));
                  edge = max(edge, smoothstep(1.2, 2.2, dd / depthScale));
                  // normals: crease edges between differently oriented faces
                  float nd = 0.0;
                  nd = max(nd, 1.0 - dot(nc, n(vUv + vec2(o.x, 0.0))));
                  nd = max(nd, 1.0 - dot(nc, n(vUv - vec2(o.x, 0.0))));
                  nd = max(nd, 1.0 - dot(nc, n(vUv + vec2(0.0, o.y))));
                  nd = max(nd, 1.0 - dot(nc, n(vUv - vec2(0.0, o.y))));
                  edge = max(edge, smoothstep(0.25, 0.45, nd));
                  gl_FragColor = vec4(mix(base.rgb, ink, edge * 0.9), 1.0);
                  #include <colorspace_fragment>
               }`,
            depthTest: false,
            depthWrite: false,
         }),
      );
      this.compositeScene = new THREE.Scene();
      this.compositeScene.add(this.composite);
      this.compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
   }

   /** Adapts renderer, render targets and camera to the container size; called on window resize. */
   resize() {
      const w = this.container.clientWidth, h = this.container.clientHeight;
      this.renderer.setSize(w, h);
      const pr = this.renderer.getPixelRatio();
      this.rtColor.setSize(w * pr, h * pr);
      this.rtNormal.setSize(w * pr, h * pr);
      this.composite.material.uniforms.texel.value.set(1 / (w * pr), 1 / (h * pr));
      this.composite.material.uniforms.thickness.value = Math.max(1, pr * 0.75);
      this._applyView();
   }

   // ------------------------------------------------------------------ camera & controls

   /** World metres per screen pixel at the current zoom. */
   metresPerPixel() {
      return this.view.height / this.container.clientHeight;
   }

   _applyView() {
      const v = this.view;
      const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
      const hh = v.height / 2;
      Object.assign(this.camera, { left: -hh * aspect, right: hh * aspect, top: hh, bottom: -hh });
      const az = THREE.MathUtils.degToRad(v.heading), el = THREE.MathUtils.degToRad(v.tilt);
      const dist = 8000;
      // camera sits opposite to the viewing direction
      const dir = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      this.camera.position.copy(v.target).addScaledVector(dir, dist);
      // "up" on screen = the horizontal viewing direction; unlike world up this also works when
      // looking straight down (tilt 90°) and gives the same orientation for every other tilt
      this.camera.up.set(Math.sin(az), 0, -Math.cos(az));
      this.camera.lookAt(v.target);
      this.camera.near = dist - 6000;
      this.camera.far = dist + 6000;
      this.camera.updateProjectionMatrix();
      // three.js would only refresh the world matrix at the next render; picking (groundAt) right
      // after a view change must already see the new camera, or rotate/zoom pivots drift away.
      this.camera.updateMatrixWorld();
      const u = this.composite.material.uniforms;
      u.depthRange.value = this.camera.far - this.camera.near;
      // a 1-pixel step on a surface facing the camera changes depth by about this much
      u.depthScale.value = this.metresPerPixel() * 4;
      this._updateShadowCamera();
      this.onViewChange?.();
   }

   _clampTarget() {
      const [minX, minY, maxX, maxY] = this.box;
      const t = this.view.target;
      t.x = THREE.MathUtils.clamp(t.x, minX, maxX);
      t.z = THREE.MathUtils.clamp(t.z, -maxY, -minY);
      t.y = 0;
   }

   /** Ground-plane point under a screen position (client px). */
   groundAt(clientX, clientY) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      const hit = new THREE.Vector3();
      return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit) ? hit : null;
   }

   /**
    * Centres the view on a three.js world point (also above the ground): with an orthographic
    * camera, sliding the target along the viewing direction keeps the screen position, so we
    * aim at the ground point that lies on the same view ray.
    */
   focusOn(point, height) {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const t = point.y / dir.y;
      this.view.target.copy(point).addScaledVector(dir, -t);
      if (height) this.view.height = height;
      this._clampTarget();
      this._applyView();
   }

   /**
    * Animates heading and/or tilt to the given values (heading along the shorter way, ending
    * on an equivalent angle). A rotate or tilt by the user meanwhile takes over.
    */
   animateView({ heading, tilt }, duration = 600) {
      const v = this.view, from = { heading: v.heading, tilt: v.tilt };
      const to = {
         heading: heading == null ? v.heading : v.heading + ((((heading - v.heading) % 360) + 540) % 360 - 180),
         tilt: tilt ?? v.tilt,
      };
      if (Math.abs(to.heading - from.heading) < 0.1 && Math.abs(to.tilt - from.tilt) < 0.1) return;
      const token = (this._viewAnim = {});
      const start = performance.now();
      let expected = { ...from };
      const step = (now) => {
         if (this._viewAnim !== token) return;
         if (Math.abs(v.heading - expected.heading) > 1e-6 || Math.abs(v.tilt - expected.tilt) > 1e-6) return; // user took over
         const k = Math.min(1, (now - start) / duration), e = 1 - (1 - k) ** 3;
         v.heading = from.heading + (to.heading - from.heading) * e;
         v.tilt = from.tilt + (to.tilt - from.tilt) * e;
         expected = { heading: v.heading, tilt: v.tilt };
         this._applyView();
         if (k < 1) requestAnimationFrame(step);
         else v.heading = ((v.heading % 360) + 360) % 360; // same view, keeps the number small
      };
      requestAnimationFrame(step);
   }

   /**
    * Zooms by a factor, keeping the ground point under the given screen position in place.
    * @param {number} factor Below 1 zooms in, above 1 zooms out.
    * @param {number} [clientX] Screen position to zoom at; without it the zoom centres on the view.
    * @param {number} [clientY]
    */
   zoomAt(factor, clientX, clientY) {
      const before = clientX != null ? this.groundAt(clientX, clientY) : null;
      this.view.height = THREE.MathUtils.clamp(this.view.height * factor, 120, 6000);
      this._applyView();
      if (before) {
         const after = this.groundAt(clientX, clientY);
         if (after) this.view.target.add(before.sub(after));
         this._clampTarget();
         this._applyView();
      }
   }

   _initControls() {
      const el = this.renderer.domElement;
      el.style.touchAction = 'none';
      const pointers = new Map();
      let mode = null, last = null, pinch = null, twoStart = null;

      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('wheel', (e) => {
         e.preventDefault();
         this.zoomAt(Math.exp(e.deltaY * 0.0012), e.clientX, e.clientY);
      }, { passive: false });

      el.addEventListener('pointerdown', (e) => {
         try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or already released pointer */ }
         pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
         this._downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
         if (pointers.size === 1) {
            mode = e.button === 2 || e.ctrlKey || e.shiftKey ? 'rotate' : 'pan';
            last = { x: e.clientX, y: e.clientY, ground: this.groundAt(e.clientX, e.clientY) };
         } else if (pointers.size === 2) {
            // decided after the first few pixels of movement: 'tilt' or 'pinch'
            mode = 'two';
            pinch = twoStart = this._pinchState(pointers);
         }
      });

      el.addEventListener('pointermove', (e) => {
         if (!pointers.has(e.pointerId)) return;
         pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
         if (mode === 'pan' && last?.ground) {
            // keep the grabbed ground point under the finger
            const now = this.groundAt(e.clientX, e.clientY);
            if (now) { this.view.target.add(last.ground.clone().sub(now)); this._clampTarget(); this._applyView(); }
         } else if (mode === 'rotate' && last) {
            this.view.heading += (e.clientX - last.x) * 0.3;
            this.view.tilt = THREE.MathUtils.clamp(this.view.tilt + (e.clientY - last.y) * 0.2, 20, 90);
            last = { x: e.clientX, y: e.clientY };
            this._applyView();
         } else if (mode === 'two' && pointers.size === 2) {
            // Two fingers side by side moving up/down together → tilt (as in map apps);
            // anything else → rotate/zoom/pan.
            const p = this._pinchState(pointers);
            // Split the movement into midpoint travel, spread change and rotation (as arc length),
            // so a lagging or wobbling finger does not spoil the decision.
            const dcx = p.cx - twoStart.cx, dcy = p.cy - twoStart.cy;
            const dist0 = Math.hypot(twoStart.bx - twoStart.ax, twoStart.by - twoStart.ay);
            const dist = Math.hypot(p.bx - p.ax, p.by - p.ay);
            let rot = Math.atan2(p.by - p.ay, p.bx - p.ax) - Math.atan2(twoStart.by - twoStart.ay, twoStart.bx - twoStart.ax);
            if (rot > Math.PI) rot -= 2 * Math.PI;
            if (rot < -Math.PI) rot += 2 * Math.PI;
            const spread = Math.abs(dist - dist0), turn = Math.abs(rot) * dist0 / 2;
            if (Math.max(Math.hypot(dcx, dcy), spread, turn) < GESTURE_DECIDE_PX) return;
            // fingers roughly side by side (less than ~50° from horizontal)
            const sideBySide = Math.abs(p.by - p.ay) < 1.2 * Math.abs(p.bx - p.ax);
            const vertical = Math.abs(dcy), other = Math.max(spread, turn, Math.abs(dcx));
            const travel = Math.max(Math.hypot(p.ax - twoStart.ax, p.ay - twoStart.ay), Math.hypot(p.bx - twoStart.bx, p.by - twoStart.by));
            if (sideBySide && vertical > 1.5 * other) mode = 'tilt';
            else if (!sideBySide || other > 1.5 * vertical || travel > GESTURE_GIVE_UP_PX) mode = 'pinch';
            else return; // ambiguous (e.g. one finger still lagging behind): wait for more movement
            // continue from the start state, so the first pixels are not lost
         }
         if (mode === 'tilt' && pointers.size === 2) {
            const p = this._pinchState(pointers);
            // swipe up → flatter, more oblique view; down → more top-down (same as desktop right-drag)
            this.view.tilt = THREE.MathUtils.clamp(this.view.tilt + (p.cy - pinch.cy) * 0.25, 20, 90);
            this._applyView();
            pinch = p;
         } else if (mode === 'pinch' && pointers.size === 2) {
            // Two fingers: rotate, zoom and pan at once, like moving a sheet of paper. Measured on
            // the ground (the view is tilted, so screen angles would be distorted): the ground
            // segment that was under the fingers must end up under them again. Rotating the heading
            // by δ rotates whatever lies under fixed screen points by δ, and zoom scales it.
            const p = this._pinchState(pointers);
            const ga = this.groundAt(pinch.ax, pinch.ay), gb = this.groundAt(pinch.bx, pinch.by);
            const na = this.groundAt(p.ax, p.ay), nb = this.groundAt(p.bx, p.by);
            if (ga && gb && na && nb) {
               const gx = gb.x - ga.x, gz = gb.z - ga.z, nx = nb.x - na.x, nz = nb.z - na.z;
               let turn = Math.atan2(gz, gx) - Math.atan2(nz, nx);
               if (turn > Math.PI) turn -= 2 * Math.PI;
               if (turn < -Math.PI) turn += 2 * Math.PI;
               this.view.heading += THREE.MathUtils.radToDeg(turn);
               const nl = Math.hypot(nx, nz);
               if (nl > 1e-6) this.view.height = THREE.MathUtils.clamp(this.view.height * (Math.hypot(gx, gz) / nl), 120, 6000);
               this._applyView();
               // pin the midpoint of the grabbed segment under the new finger midpoint
               const now = this.groundAt(p.cx, p.cy);
               if (now) this.view.target.add(ga.add(gb).multiplyScalar(0.5).sub(now));
               this._clampTarget();
               this._applyView();
            }
            pinch = p;
         }
      });

      const end = (e) => {
         pointers.delete(e.pointerId);
         if (this._downAt && pointers.size === 0) {
            const moved = Math.hypot(e.clientX - this._downAt.x, e.clientY - this._downAt.y);
            if (moved < 6 && performance.now() - this._downAt.t < 400) this.onTap?.(e.clientX, e.clientY);
         }
         if (pointers.size === 2) {
            // third finger lifted: back to a fresh two-finger gesture
            mode = 'two';
            pinch = twoStart = this._pinchState(pointers);
         } else if (pointers.size === 1) {
            const [p] = pointers.values();
            mode = 'pan';
            last = { x: p.x, y: p.y, ground: this.groundAt(p.x, p.y) };
         } else if (pointers.size === 0) mode = null;
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
   }

   _pinchState(pointers) {
      const [a, b] = [...pointers.values()];
      return { ax: a.x, ay: a.y, bx: b.x, by: b.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
   }

   // ------------------------------------------------------------------ render

   /** Renders one frame: normals and depth for the ink edges, then colour, then the composite with outlines. */
   render() {
      const r = this.renderer;
      // 1) normals + depth (no shadows needed)
      const shadows = r.shadowMap.autoUpdate;
      this.scene.overrideMaterial = this.normalMaterial;
      const bg = this.scene.background;
      this.scene.background = null;
      r.setClearColor(0x8080ff, 1); // "facing camera" normal for empty background
      r.setRenderTarget(this.rtNormal);
      r.shadowMap.autoUpdate = false;
      this.camera.layers.disable(LIGHT_LAYER); // glowing points must not produce ink edges
      r.render(this.scene, this.camera);
      this.camera.layers.enable(LIGHT_LAYER);
      r.shadowMap.autoUpdate = shadows;
      this.scene.overrideMaterial = null;
      this.scene.background = bg;

      // 2) colour
      r.setRenderTarget(this.rtColor);
      r.render(this.scene, this.camera);

      // 3) composite with ink edges
      r.setRenderTarget(null);
      r.render(this.compositeScene, this.compositeCamera);
   }
}
