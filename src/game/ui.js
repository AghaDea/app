import * as THREE from '../lib/three.module.js';
import { CARS, PAINTS, TIME_PRESETS, WORLD } from './config.js';
import { coastRadius, terrainHeight, districtAt } from './world.js';

const $ = (id) => document.getElementById(id);
const DISTRICT_FA = {
  downtown: 'مرکز شهر', oldtown: 'شهر قدیم', suburbs: 'حومه',
  port: 'بندر و صنایع', beach: 'ساحل', park: 'پارک مرکزی',
};

export class UI {
  constructor(app) {
    this.app = app;
    this.el = {
      loading: $('loading'), loadFill: $('loadFill'), loadText: $('loadText'),
      showroom: $('showroom'), hud: $('hud'), touch: $('touch'),
      srCategory: $('srCategory'), srBrand: $('srBrand'), srName: $('srName'),
      srTagline: $('srTagline'), srSpecs: $('srSpecs'), srPaints: $('srPaints'),
      srTimeBtns: $('srTimeBtns'), srSoundBtn: $('srSoundBtn'),
      speedEl: $('speedEl'), gearEl: $('gearEl'), rpmEl: $('rpmEl'), rpmFill: $('rpmFill'),
      gEl: $('gEl'), driftEl: $('driftEl'), raceEl: $('raceEl'),
      districtEl: $('districtEl'), clockEl: $('clockEl'), eventMsg: $('eventMsg'),
      minimap: $('minimap'), fullMap: $('fullMap'),
      mapOverlay: $('mapOverlay'), settingsModal: $('settingsModal'), toast: $('toast'),
      btnLights: $('btnLights'), btnRadio: $('btnRadio'), btnTime: $('btnTime'), btnWeather: $('btnWeather'),
    };
    this.toastTimer = null;
    this.eventTimer = null;
    this._buildShowroomTimeButtons();
    this._buildSettings();
  }

  setLoading(pct, text) {
    this.el.loadFill.style.width = pct + '%';
    if (text) this.el.loadText.textContent = text;
  }

  hideLoading() { this.el.loading.classList.add('hidden'); }

  showScreen(mode) {
    this.el.showroom.classList.toggle('hidden', mode !== 'showroom');
    this.el.hud.classList.toggle('hidden', mode !== 'driving');
    this.updateTouchVisibility();
  }

  updateTouchVisibility() {
    const pref = this.app.settings.touchUI;
    const show = this.app.state === 'driving' &&
      (pref === '1' || (pref === 'auto' && (('ontouchstart' in window) || navigator.maxTouchPoints > 0 || innerWidth < 850)));
    this.el.touch.classList.toggle('hidden', !show);
  }

  _buildShowroomTimeButtons() {
    const ctn = this.el.srTimeBtns;
    for (const [k, v] of Object.entries(TIME_PRESETS)) {
      const b = document.createElement('button');
      b.className = 'btn'; b.textContent = v.label;
      b.onclick = () => { this.app.world.setTime(v.hour); this.app.showroomTime = v.label; };
      ctn.appendChild(b);
    }
  }

  renderShowroomCar(idx, paintIdx) {
    const c = CARS[idx];
    this.el.srCategory.textContent = c.category;
    this.el.srBrand.textContent = c.brand;
    this.el.srName.textContent = c.name;
    this.el.srTagline.textContent = c.tagline;
    const rows = [
      ['قدرت', Math.min(100, c.spec.power / 9), c.spec.power + ' hp'],
      ['سرعت', Math.min(100, c.spec.topSpeed / 3.5), c.spec.topSpeed + ' km/h'],
      ['شتاب', Math.min(100, 100 - c.spec.zeroToHundred * 14), '0-100: ' + c.spec.zeroToHundred + 's'],
      ['هندلینگ', c.spec.score, c.spec.score + '/100'],
    ];
    this.el.srSpecs.innerHTML = rows.map(([lbl, pct, val]) =>
      `<div class="spec-row"><span class="lbl">${lbl}</span><div class="spec-track"><div class="spec-fill" style="width:${Math.round(pct)}%"></div></div><span class="val">${val}</span></div>`
    ).join('');
    this.el.srPaints.innerHTML = '';
    PAINTS.forEach((p, i) => {
      const d = document.createElement('div');
      d.className = 'swatch' + (i === paintIdx ? ' active' : '');
      d.style.background = '#' + p.hex.toString(16).padStart(6, '0');
      d.title = p.name;
      d.onclick = () => this.app.selectPaint(i);
      this.el.srPaints.appendChild(d);
    });
  }

  toast(msg, ms = 2200) {
    const t = this.el.toast;
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { t.style.opacity = '0'; }, ms);
  }

  event(msg, ms = 1600) {
    const e = this.el.eventMsg;
    e.textContent = msg;
    e.style.opacity = '1';
    clearTimeout(this.eventTimer);
    this.eventTimer = setTimeout(() => { e.style.opacity = '0'; }, ms);
  }

  updateHUD(vehicle, world, state) {
    const kmh = Math.round(vehicle.speed);
    this.el.speedEl.textContent = kmh;
    this.el.gearEl.textContent = vehicle.gear === -1 ? 'R' : vehicle.gear === 0 ? 'N' : vehicle.gear;
    this.el.rpmEl.textContent = Math.round(vehicle.rpm).toLocaleString('en-US');
    this.el.rpmFill.style.width = Math.min(100, vehicle.rpm / vehicle.spec.engine.redline * 100) + '%';
    const g = Math.hypot(vehicle.lateralG, vehicle.longitudinalG);
    this.el.gEl.textContent = g.toFixed(1);
    this.el.driftEl.textContent = Math.round(vehicle.driftScore);
    this.el.raceEl.textContent = `CHECKPOINT ${world.activeCheckpoint + 1}/12`;
    this.el.districtEl.textContent = DISTRICT_FA[districtAt(vehicle.pos.x, vehicle.pos.z)] || 'آزاد';
    const h = Math.floor(world.time), m = Math.floor((world.time - h) * 60);
    this.el.clockEl.textContent = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    this.el.btnLights.classList.toggle('on', vehicle.lightsOn);
    this.el.btnRadio.classList.toggle('on', this.app.audio.radioOn);
    this.drawMinimap(vehicle, world);
    if (!this.el.mapOverlay.classList.contains('hidden')) this.drawFullMap(vehicle, world);
  }

  _mapBase(ctx, size, span, vehicle, world) {
    const px = (m) => (m / span * 0.5 + 0.5) * size;
    ctx.clearRect(0, 0, size, size);
    // ocean
    ctx.fillStyle = '#0b3a5e'; ctx.fillRect(0, 0, size, size);
    // land island
    ctx.beginPath();
    for (let i = 0; i <= 96; i++) {
      const a = i / 96 * Math.PI * 2;
      const r = coastRadius(a);
      const x = px(Math.cos(a) * r), y = px(Math.sin(a) * r);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#4b6b4a'; ctx.fill();
    ctx.strokeStyle = '#d9cca5'; ctx.lineWidth = 3; ctx.stroke();
    // city ground
    ctx.fillStyle = '#3c444d';
    ctx.fillRect(px(-WORLD.cityHalf), px(-WORLD.cityHalf), px(WORLD.cityHalf * 2) - px(0), px(WORLD.cityHalf * 2) - px(0));
    // roads
    ctx.strokeStyle = '#9ba8b6'; ctx.lineWidth = Math.max(2, size / 160);
    for (const c of WORLD.roadCoords) {
      ctx.beginPath(); ctx.moveTo(px(c), px(-WORLD.cityHalf)); ctx.lineTo(px(c), px(WORLD.cityHalf)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px(-WORLD.cityHalf), px(c)); ctx.lineTo(px(WORLD.cityHalf), px(c)); ctx.stroke();
    }
    // park
    ctx.fillStyle = '#3f8a4b';
    ctx.fillRect(px(-42), px(-42), px(84) - px(0), px(84) - px(0));
    // checkpoint
    const cp = world.checkpoints[world.activeCheckpoint];
    if (cp) {
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(px(cp.x), px(cp.z), Math.max(3, size / 70), 0, Math.PI * 2); ctx.fill();
    }
    // player arrow
    const x = px(vehicle.pos.x), y = px(vehicle.pos.z);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(vehicle.quat);
    const ang = Math.atan2(fwd.x, fwd.z);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-ang + Math.PI / 2);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.022);
    ctx.lineTo(size * 0.013, size * 0.016);
    ctx.lineTo(0, size * 0.008);
    ctx.lineTo(-size * 0.013, size * 0.016);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
    return { px };
  }

  drawMinimap(vehicle, world) {
    const c = this.el.minimap, ctx = c.getContext('2d');
    const size = c.width;
    // rotate-with-car radar feel: fixed north-up with wider view
    this._mapBase(ctx, size, 950, vehicle, world);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, size, size);
  }

  drawFullMap(vehicle, world) {
    const c = this.el.fullMap, ctx = c.getContext('2d');
    this._mapBase(ctx, c.width, 1250, vehicle, world);
    ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 16px sans-serif';
    ctx.fillText('N', c.width - 34, 30);
  }

  _buildSettings() {
    const a = this.app;
    const bind = (id, attr, fn) => {
      const ctn = $(id);
      if (!ctn) return;
      ctn.querySelectorAll('button').forEach(b => {
        b.onclick = () => {
          ctn.querySelectorAll('button').forEach(x => x.classList.remove('active'));
          b.classList.add('active');
          fn(b.getAttribute(attr));
        };
      });
    };
    bind('volSeg', 'data-v', v => { a.settings.volume = +v; a.audio.setVolume(+v); });
    bind('gearSeg', 'data-g', v => { a.settings.transmission = v; });
    bind('absSeg', 'data-a', v => { a.settings.abs = v === '1'; });
    bind('tcSeg', 'data-t', v => { a.settings.tc = v === '1'; });
    bind('touchSeg', 'data-tc', v => { a.settings.touchUI = v; this.updateTouchVisibility(); });
    bind('qualSeg', 'data-q', v => {
      a.settings.quality = v;
      const s = v === 'low' ? 1 : Math.min(2, window.devicePixelRatio || 1);
      a.renderer.setPixelRatio(s);
      a.world.sun.shadow.mapSize.set(v === 'low' ? 1024 : 2048, v === 'low' ? 1024 : 2048);
      a.world.sun.shadow.map?.dispose();
      a.world.sun.shadow.map = null;
    });
    bind('cycleSeg', 'data-c', v => { a.world.autoCycle = v === '1'; });
  }
}
