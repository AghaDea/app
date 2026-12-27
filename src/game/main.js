import * as THREE from '../lib/three.module.js';
import { WORLD, CARS, PAINTS, TIME_PRESETS } from './config.js';
import { World, terrainHeight } from './world.js';
import { Vehicle, buildCarVisual } from './vehicle.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const worldIsNight = (w) => w.skyUniforms.uNight.value > 0.45;
const nextFrame = () => new Promise(r => requestAnimationFrame(r));

class Game {
  constructor() {
    this.state = 'loading';
    this.canvas = document.getElementById('gameCanvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.15, 4000);
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.accum = 0;

    this.settings = {
      volume: 0.7, transmission: 'auto', abs: true, tc: false,
      touchUI: 'auto', quality: 'high',
    };
    this.audio = new AudioEngine();
    this.audio.setVolume(0.7);

    this.carIndex = 0;
    this.paintIndex = CARS[0].defaultPaint;
    this.camMode = 0;
    this.camYaw = 0;
    this.camPitch = 0.22;
    this.camDist = 7.4;
    this.srYaw = 0.75;
    this.srPitch = 0.18;
    this.srZoom = 7.4;
    this.srDragging = false;
    this.lastPointer = { x: 0, y: 0 };

    this.keys = new Set();
    this.touch = {};
    this.pointerIds = new Map();
    this.raceActive = false;
    this.raceStart = 0;
    this.raceTimer = 0;
    this.bestTime = +(localStorage.getItem('coastal_best_time') || 0);
    this.frameCount = 0;

    this.ui = new UI(this);
  }

  async boot() {
    this.ui.setLoading(12, 'در حال ساخت آسمان و دریا...');
    await nextFrame();
    this.world = new World(this.scene, this.renderer);
    this._buildEnvironment();
    this.ui.setLoading(55, 'در حال ساخت شهر، جاده‌ها و محله‌ها...');
    await nextFrame();
    this._buildShowroom();
    this.ui.setLoading(88, 'در حال آماده‌سازی ماشین‌ها...');
    await nextFrame();
    this._bindEvents();
    this.ui.renderShowroomCar(this.carIndex, this.paintIndex);
    this.ui.setLoading(100, 'آماده!');
    await nextFrame();
    this.state = 'showroom';
    this.ui.hideLoading();
    this.ui.showScreen('showroom');
    this.clock.start();
    this._loop();
  }

  _buildShowroom() {
    const cx = 100, cz = -100, cy = WORLD.cityGround + 0.02;
    this.srCenter = new THREE.Vector3(cx, cy, cz);
    this.srGroup = new THREE.Group();
    this.srGroup.position.copy(this.srCenter);
    this.scene.add(this.srGroup);

    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 5.9, 0.22, 48),
      new THREE.MeshStandardMaterial({ color: 0x2b3646, metalness: 0.65, roughness: 0.28, envMapIntensity: 1.2 })
    );
    platform.position.y = 0.11;
    platform.receiveShadow = true;
    this.srGroup.add(platform);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(5.65, 0.055, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.23;
    this.srGroup.add(ring);
    this.srRing = ring;

    // showroom accent lights
    this.srLights = [];
    for (const [x, z, col] of [[-7, 6, 0x7dd3fc], [7, 5, 0xffd28a], [0, -7, 0xffffff]]) {
      const l = new THREE.PointLight(col, 90, 32, 1.4);
      l.position.set(x, 6.5, z);
      this.srGroup.add(l);
      this.srLights.push(l);
    }
    this._buildShowroomCar();
  }

  // Procedural PBR environment map so metallic car paint reflects sky & sun
  _buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(50, 32, 20);
    const pos = geo.attributes.position;
    const cols = [];
    const top = new THREE.Color(0x2d7fd6), mid = new THREE.Color(0xc6e2f7), bot = new THREE.Color(0x6a6b5f);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 50;
      const c = y > 0 ? mid.clone().lerp(top, Math.pow(y, 0.55)) : mid.clone().lerp(bot, Math.min(1, -y * 3));
      cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const sun = new THREE.Mesh(new THREE.SphereGeometry(4.5, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff5dd }));
    sun.position.set(22, 28, 18);
    envScene.add(sun);
    const rt = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = rt.texture;
    pmrem.dispose();
    geo.dispose();
  }

  _buildShowroomCar() {
    if (this.srCar) {
      this.srGroup.remove(this.srCar);
      this.srCar.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    }
    const spec = CARS[this.carIndex];
    const paint = PAINTS[this.paintIndex].hex;
    this.srCar = buildCarVisual(spec, paint, false);
    this.srCar.root.position.y = 0.22 + spec.cgHeight - 0.09;
    this.srGroup.add(this.srCar.root);
    // place wheels at rest position visually
    for (let i = 0; i < 4; i++) {
      const w = this.srCar.wheels[i];
      const isFront = i < 2, isLeft = i % 2 === 0;
      w.position.set((isLeft ? -1 : 1) * spec.track / 2,
        -spec.cgHeight + spec.wheelRadius + 0.02,
        (isFront ? 1 : -1) * spec.wheelbase / 2);
    }
    this.ui.renderShowroomCar(this.carIndex, this.paintIndex);
  }

  selectCar(idx) {
    this.carIndex = (idx + CARS.length) % CARS.length;
    this.paintIndex = CARS[this.carIndex].defaultPaint;
    this._buildShowroomCar();
    this.audio.playChime(620);
  }

  selectPaint(idx) {
    this.paintIndex = idx;
    if (this.srCar) this.srCar.paint.color.setHex(PAINTS[idx].hex);
    if (this.vehicle) this.vehicle.setPaint(PAINTS[idx].hex);
    this.ui.renderShowroomCar(this.carIndex, this.paintIndex);
  }

  enterCity() {
    this.audio.init();
    this.audio.playStarter(CARS[this.carIndex].engine.ev);
    this.srGroup.visible = false;
    const spec = CARS[this.carIndex];
    this.vehicle = new Vehicle(spec, this.world, PAINTS[this.paintIndex].hex, true);
    this.vehicle.lightsOn = worldIsNight(this.world);
    this.vehicle.placeAt(50, 250, Math.PI); // on main boulevard facing downtown
    this.scene.add(this.vehicle.mesh);
    this.vehicle.syncVisual();
    this.state = 'driving';
    this.camMode = 0;
    this.camYaw = 0;
    this.camPitch = 0.20;
    this.camDist = 8.3;
    this.ui.showScreen('driving');
    this.ui.toast('به شهر خوش آمدید! با WASD یا دکمه‌های لمسی رانندگی کنید', 3200);
    this.audio.playChime(880);
  }

  backToShowroom() {
    if (this.vehicle) {
      this.scene.remove(this.vehicle.mesh);
      this.vehicle = null;
    }
    this.srGroup.visible = true;
    this.state = 'showroom';
    this.ui.showScreen('showroom');
    this.ui.renderShowroomCar(this.carIndex, this.paintIndex);
  }

  _bindEvents() {
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
      this.ui.updateTouchVisibility();
    });

    // showroom buttons
    document.getElementById('prevCarBtn').onclick = () => this.selectCar(this.carIndex - 1);
    document.getElementById('nextCarBtn').onclick = () => this.selectCar(this.carIndex + 1);
    document.getElementById('enterBtn').onclick = () => this.enterCity();
    document.getElementById('srSoundBtn').onclick = (e) => {
      this.audio.init();
      this.audio.setMuted(!this.audio.muted);
      e.target.textContent = this.audio.muted ? '🔇' : '🔊';
    };

    // HUD buttons
    document.getElementById('btnMap').onclick = () => this.toggleMap();
    document.getElementById('closeMapBtn').onclick = () => this.toggleMap(false);
    document.getElementById('btnSettings').onclick = () => this.toggleSettings();
    document.getElementById('closeSettingsBtn').onclick = () => this.toggleSettings(false);
    document.getElementById('changeCarBtn').onclick = () => { this.toggleSettings(false); this.backToShowroom(); };
    document.getElementById('btnCam').onclick = () => this.cycleCamera();
    document.getElementById('btnLights').onclick = () => this.toggleLights();
    document.getElementById('btnTime').onclick = () => this.cycleTime();
    document.getElementById('btnWeather').onclick = () => this.cycleWeather();
    document.getElementById('btnPhoto').onclick = () => this.takePhoto();
    document.getElementById('btnRadio').onclick = () => {
      const on = this.audio.toggleRadio();
      this.ui.toast(on ? 'رادیو: ' + this.audio.nextStation() : 'رادیو خاموش');
    };

    // Keyboard
    addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (this.keys.has(k)) return;
      this.keys.add(k);
      if (this.state === 'showroom') {
        if (k === 'arrowleft' || k === 'a') this.selectCar(this.carIndex - 1);
        if (k === 'arrowright' || k === 'd') this.selectCar(this.carIndex + 1);
        if (k === 'enter') this.enterCity();
        return;
      }
      if (k === 'e') this.toggleIgnition();
      if (k === 'l') this.toggleLights();
      if (k === 'c') this.cycleCamera();
      if (k === 'r') this.resetCar();
      if (k === 'm') this.toggleMap();
      if (k === 'p' || k === 'escape') this.toggleSettings();
      if (k === 'h') this.audio.playHorn();
      if (k === 't') this.cycleTime();
      if (k === 'b') {
        const on = this.audio.toggleRadio();
        this.ui.toast(on ? 'رادیو: ' + this.audio.nextStation() : 'رادیو خاموش');
      }
      if (k === 'n' && this.audio.radioOn) this.ui.toast('رادیو: ' + this.audio.nextStation());
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => { this.keys.clear(); this.touch = {}; });

    // Touch buttons (multi-touch)
    document.querySelectorAll('[data-touch]').forEach(btn => {
      const name = btn.getAttribute('data-touch');
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { btn.setPointerCapture(e.pointerId); } catch (_) {}
        this.pointerIds.set(e.pointerId, name);
        btn.classList.add('pressed');
        this.audio.init();
        if (name === 'ignition') this.toggleIgnition();
        else if (name === 'horn') this.audio.playHorn();
        else if (name === 'reset') this.resetCar();
        else this.touch[name] = 1;
      });
      const end = (e) => {
        const n = this.pointerIds.get(e.pointerId);
        if (n && this.touch[n] !== undefined) this.touch[n] = 0;
        this.pointerIds.delete(e.pointerId);
        btn.classList.remove('pressed');
      };
      btn.addEventListener('pointerup', end);
      btn.addEventListener('pointercancel', end);
      btn.addEventListener('lostpointercapture', end);
    });

    // Camera drag / zoom on canvas
    this.canvas.addEventListener('pointerdown', (e) => {
      this.srDragging = true;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.srDragging) return;
      const dx = e.clientX - this.lastPointer.x, dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      if (this.state === 'showroom') {
        this.srYaw -= dx * 0.007;
        this.srPitch = clamp(this.srPitch + dy * 0.005, -0.05, 0.85);
      } else {
        this.camYaw -= dx * 0.006;
        this.camPitch = clamp(this.camPitch + dy * 0.004, -0.15, 0.95);
      }
    });
    const endDrag = () => { this.srDragging = false; };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.state === 'showroom') this.srZoom = clamp(this.srZoom + e.deltaY * 0.006, 4.5, 16);
      else this.camDist = clamp(this.camDist + e.deltaY * 0.008, 3.5, 15);
    }, { passive: false });
  }

  toggleIgnition() {
    if (!this.vehicle) return;
    this.vehicle.ignition = !this.vehicle.ignition;
    this.audio.playStarter(this.vehicle.spec.engine.ev);
    this.ui.toast(this.vehicle.ignition ? 'موتور روشن شد' : 'موتور خاموش شد');
  }
  toggleLights() {
    if (!this.vehicle) return;
    this.vehicle.lightsOn = !this.vehicle.lightsOn;
    this.ui.toast(this.vehicle.lightsOn ? 'چراغ جلو روشن' : 'چراغ جلو خاموش');
  }
  cycleCamera() {
    this.camMode = (this.camMode + 1) % 4;
    this.camYaw = 0; this.camPitch = 0.2;
    this.ui.toast(['دوربین تعقیبی', 'دوربین نزدیک', 'دوربین کاپوت', 'دوربین سینمایی'][this.camMode]);
  }
  cycleTime() {
    const order = ['dawn', 'noon', 'sunset', 'night'];
    this.timeIdx = ((this.timeIdx ?? 2) + 1) % order.length;
    this.world.setTime(TIME_PRESETS[order[this.timeIdx]].hour);
    if (this.vehicle) this.vehicle.lightsOn = worldIsNight(this.world);
    this.ui.toast('زمان: ' + TIME_PRESETS[order[this.timeIdx]].label);
  }
  cycleWeather() {
    const order = ['clear', 'rain', 'fog'];
    this.weatherIdx = ((this.weatherIdx ?? -1) + 1) % order.length;
    const w = order[this.weatherIdx];
    this.world.setWeather(w);
    this.vehicle && (this.vehicle.weatherWet = w === 'rain');
    this.ui.toast(['هوای صاف', 'باران', 'مه'][this.weatherIdx]);
  }
  takePhoto() {
    const url = this.canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url; a.download = 'coastal-drive-' + Date.now() + '.png';
    document.body.appendChild(a); a.click(); a.remove();
    this.ui.toast('عکس ذخیره شد 📸');
    this.audio.playChime(1175);
  }
  resetCar() {
    if (!this.vehicle) return;
    this.vehicle.resetToRoad();
    this.ui.toast('ماشین به جاده برگردانده شد');
  }
  toggleMap(force) {
    const el = this.ui.el.mapOverlay;
    const show = force !== undefined ? force : el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
    if (show) this.ui.drawFullMap(this.vehicle, this.world);
  }
  toggleSettings(force) {
    const el = this.ui.el.settingsModal;
    const show = force !== undefined ? force : el.classList.contains('hidden');
    el.classList.toggle('hidden', !show);
  }

  _gatherInput() {
    const k = this.keys, t = this.touch;
    const down = (...codes) => codes.some(c => k.has(c));
    const gas = down('w', 'arrowup') || t.gas ? 1 : 0;
    const brake = down('s', 'arrowdown') || t.brake ? 1 : 0;
    const left = down('a', 'arrowleft') || t.left ? 1 : 0;
    const right = down('d', 'arrowright') || t.right ? 1 : 0;
    return {
      throttle: gas,
      brake,
      steer: right - left,
      handbrake: down(' ') || t.handbrake,
      boost: down('shift') || t.boost,
      reverse: brake > 0.2 && this.vehicle.speed < 3,
      abs: this.settings.abs,
      tc: this.settings.tc,
      transmission: this.settings.transmission,
      shiftUp: down('x'),
      shiftDown: down('z'),
    };
  }

  _checkCheckpoints() {
    if (!this.vehicle) return;
    const cp = this.world.checkpoints[this.world.activeCheckpoint];
    if (!cp) return;
    const d = Math.hypot(this.vehicle.pos.x - cp.x, this.vehicle.pos.z - cp.z);
    if (d < 8.5) {
      this.audio.playChime(1046);
      if (!this.raceActive) { this.raceActive = true; this.raceStart = this.elapsed; }
      const nxt = (this.world.activeCheckpoint + 1) % this.world.checkpoints.length;
      this.world.showCheckpoint(nxt);
      if (nxt === 0) {
        const time = this.elapsed - this.raceStart;
        this.raceActive = false;
        if (!this.bestTime || time < this.bestTime) {
          this.bestTime = time;
          localStorage.setItem('coastal_best_time', String(time));
          this.ui.event('NEW RECORD: ' + time.toFixed(1) + 's', 3000);
        } else this.ui.event('LAP COMPLETE: ' + time.toFixed(1) + 's', 3000);
      } else {
        this.ui.event('CHECKPOINT ' + (this.world.activeCheckpoint + 1) + ' / 12');
      }
    }
  }

  _updateCamera(dt) {
    if (this.state === 'showroom') {
      if (!this.srDragging) this.srYaw += dt * 0.18;
      const r = this.srZoom;
      const x = this.srCenter.x + Math.sin(this.srYaw) * Math.cos(this.srPitch) * r;
      const z = this.srCenter.z + Math.cos(this.srYaw) * Math.cos(this.srPitch) * r;
      const y = this.srCenter.y + 1.2 + Math.sin(this.srPitch) * r;
      this.camera.position.set(x, y, z);
      this.camera.lookAt(this.srCenter.x, this.srCenter.y + 1.0, this.srCenter.z);
      this.camera.fov = 48;
      this.camera.updateProjectionMatrix();
      this.srRing.material.color.setHSL((this.elapsed * 0.05) % 1, 0.85, 0.6);
      return;
    }
    const v = this.vehicle;
    if (!v) return;
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(v.quat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(v.quat);
    const speedFactor = clamp(v.speed / 260, 0, 1);
    const desired = new THREE.Vector3();
    const look = new THREE.Vector3();

    if (this.camMode === 2) { // hood cam
      desired.copy(v.pos).addScaledVector(fwd, 0.65).addScaledVector(up, 0.55);
      look.copy(v.pos).addScaledVector(fwd, 30).addScaledVector(up, 0.55);
      this.camera.position.copy(desired);
      this.camera.lookAt(look);
    } else {
      const yaw = this.camYaw;
      const back = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(-1).applyQuaternion(v.quat);
      const dist = this.camMode === 1 ? 4.8 : this.camMode === 3 ? 11.0 : this.camDist;
      const height = this.camMode === 3 ? 4.6 : 2.3 + this.camPitch * 3.0;
      desired.copy(v.pos).addScaledVector(back, dist).addScaledVector(up, height);
      // keep camera above ground
      const gh = terrainHeight(desired.x, desired.z);
      if (desired.y < gh + 0.8) desired.y = gh + 0.8;
      if (this.camMode !== 3) {
        this.camera.position.lerp(desired, 1 - Math.exp(-dt * 9));
      } else {
        const a = this.elapsed * 0.25;
        this.camera.position.set(v.pos.x + Math.sin(a) * 11, v.pos.y + 4.2, v.pos.z + Math.cos(a) * 11);
      }
      look.copy(v.pos).addScaledVector(fwd, this.camMode === 3 ? 0 : 7 + speedFactor * 8).addScaledVector(up, 0.8);
      this.camera.lookAt(look);
    }
    const targetFov = 58 + speedFactor * 18;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4);
    this.camera.updateProjectionMatrix();
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;
    const focus = this.vehicle ? this.vehicle.pos : this.srCenter;

    if (this.state === 'driving' && this.vehicle) {
      const input = this._gatherInput();
      this.accum += dt;
      let steps = 0;
      const prevGear = this.vehicle.gear;
      while (this.accum >= WORLD.fixedDt && steps < WORLD.maxSubSteps) {
        this.vehicle.step(WORLD.fixedDt, input);
        this.accum -= WORLD.fixedDt;
        steps++;
      }
      if (steps === WORLD.maxSubSteps) this.accum = 0;
      if (this.vehicle.gear !== prevGear) this.audio.playShift();
      if (this.vehicle.impactEvent) {
        this.audio.playImpact(this.vehicle.impactEvent.strength);
        this.vehicle.impactEvent = null;
      }
      if (this.vehicle.submergedTime > 3.2) {
        this.resetCar();
        this.ui.toast('ماشین از آب بیرون کشیده شد');
      }
      this.vehicle.syncVisual();
      this.audio.update(this.vehicle, dt, true);
      this._checkCheckpoints();
      this.ui.updateHUD(this.vehicle, this.world, this.state);
    } else {
      this.audio.update(null, dt, false);
    }

    this.world.update(dt, this.elapsed, focus);
    this._updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
    this.frameCount++;
  }
}

const game = new Game();
window.__game = game;
game.boot().catch(err => {
  console.error(err);
  document.getElementById('loadText').textContent = 'خطا در بارگذاری: ' + err.message;
});
