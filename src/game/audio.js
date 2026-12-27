// Procedural WebAudio sound engine — no external audio files required.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.volume = 0.7;
    this.radioOn = false;
    this.station = 0;
    this.radioTimer = null;
    this.crackleCooldown = 0;
  }

  init() {
    if (this.ready) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    // shared noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // --- Engine chain ---
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 600;
    this.engFilter.Q.value = 1.6;
    this.shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    this.shaper.curve = curve;
    this.engFilter.connect(this.shaper);
    this.shaper.connect(this.engGain);
    this.engGain.connect(this.master);

    this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'sawtooth';
    this.osc3 = ctx.createOscillator(); this.osc3.type = 'triangle';
    this.g1 = ctx.createGain(); this.g1.gain.value = 0.42;
    this.g2 = ctx.createGain(); this.g2.gain.value = 0.30;
    this.g3 = ctx.createGain(); this.g3.gain.value = 0.45;
    this.osc1.connect(this.g1).connect(this.engFilter);
    this.osc2.connect(this.g2).connect(this.engFilter);
    this.osc3.connect(this.g3).connect(this.engFilter);
    this.osc1.start(); this.osc2.start(); this.osc3.start();

    // exhaust / intake noise
    this.exNoise = ctx.createBufferSource();
    this.exNoise.buffer = buf; this.exNoise.loop = true;
    this.exFilter = ctx.createBiquadFilter();
    this.exFilter.type = 'bandpass'; this.exFilter.frequency.value = 250; this.exFilter.Q.value = 0.8;
    this.exGain = ctx.createGain(); this.exGain.gain.value = 0;
    this.exNoise.connect(this.exFilter).connect(this.exGain).connect(this.master);
    this.exNoise.start();

    // turbo whistle
    this.turbo = ctx.createBufferSource();
    this.turbo.buffer = buf; this.turbo.loop = true;
    this.turboFilter = ctx.createBiquadFilter();
    this.turboFilter.type = 'bandpass'; this.turboFilter.frequency.value = 2600; this.turboFilter.Q.value = 9;
    this.turboGain = ctx.createGain(); this.turboGain.gain.value = 0;
    this.turbo.connect(this.turboFilter).connect(this.turboGain).connect(this.master);
    this.turbo.start();

    // --- Tire screech ---
    this.skid = ctx.createBufferSource();
    this.skid.buffer = buf; this.skid.loop = true;
    this.skidFilter = ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass'; this.skidFilter.frequency.value = 1500; this.skidFilter.Q.value = 4;
    this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0;
    this.skid.connect(this.skidFilter).connect(this.skidGain).connect(this.master);
    this.skid.start();

    // --- Wind / road noise ---
    this.wind = ctx.createBufferSource();
    this.wind.buffer = buf; this.wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass'; this.windFilter.frequency.value = 900;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.wind.start();

    // radio bus
    this.radioGain = ctx.createGain();
    this.radioGain.gain.value = 0;
    this.radioGain.connect(this.master);
    this.ready = true;
  }

  setVolume(v) {
    this.volume = v;
    if (this.ready) this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, 0.05);
  }

  setMuted(m) {
    this.muted = m;
    if (this.ready) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  update(vehicle, dt, active) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (!active || !vehicle) {
      this.engGain.gain.setTargetAtTime(0, t, 0.08);
      this.exGain.gain.setTargetAtTime(0, t, 0.08);
      this.turboGain.gain.setTargetAtTime(0, t, 0.08);
      this.skidGain.gain.setTargetAtTime(0, t, 0.08);
      this.windGain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    const spec = vehicle.spec;
    const e = spec.engine;
    if (!active || !vehicle.ignition) {
      this.engGain.gain.setTargetAtTime(0, t, 0.08);
      this.exGain.gain.setTargetAtTime(0, t, 0.08);
      this.turboGain.gain.setTargetAtTime(0, t, 0.08);
      this.skidGain.gain.setTargetAtTime(0, t, 0.08);
      this.windGain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }

    const rpm = Math.max(e.idle, vehicle.rpm);
    const ratio = rpm / e.redline;
    const cylinders = { v6: 6, v8: 8, v10: 10, v12: 12, i4: 4, ev: 4 }[e.type] || 8;
    const fireFreq = e.ev ? 60 + ratio * 420 : Math.max(24, rpm / 60 * cylinders / 2);

    this.osc1.frequency.setTargetAtTime(fireFreq, t, 0.025);
    this.osc2.frequency.setTargetAtTime(fireFreq * 1.005 + 0.4, t, 0.025);
    this.osc3.frequency.setTargetAtTime(fireFreq * 0.5, t, 0.025);
    this.engFilter.frequency.setTargetAtTime(
      (e.ev ? 600 : 260) + ratio * (e.ev ? 2400 : 1800) + vehicle.throttle * 1100, t, 0.04);

    const load = 0.35 + vehicle.throttle * 0.65;
    const engVol = e.ev ? 0.06 + vehicle.throttle * 0.08 : (0.09 + ratio * 0.10) * load;
    this.engGain.gain.setTargetAtTime(engVol, t, 0.04);
    this.g3.gain.value = e.ev ? 0.12 : (e.type === 'v8' || e.type === 'v12' ? 0.55 : 0.32);
    this.osc1.type = e.ev ? 'sine' : 'sawtooth';
    this.osc2.type = e.ev ? 'triangle' : 'sawtooth';

    this.exFilter.frequency.setTargetAtTime(180 + rpm * 0.08, t, 0.05);
    this.exGain.gain.setTargetAtTime(e.ev ? 0.008 : (0.02 + vehicle.throttle * 0.06) * (0.5 + ratio), t, 0.06);
    this.turboFilter.frequency.setTargetAtTime(1800 + ratio * 2800, t, 0.06);
    this.turboGain.gain.setTargetAtTime(e.turbo > 0 && vehicle.throttle > 0.2 ? 0.012 * ratio * vehicle.throttle : 0, t, 0.08);

    // exhaust crackle on lift-off
    this.crackleCooldown -= dt;
    if (!e.ev && vehicle.throttle < 0.06 && rpm > e.redline * 0.45 && this.crackleCooldown <= 0 && Math.random() < 0.28) {
      this.crackleCooldown = 0.06 + Math.random() * 0.16;
      this._noiseBurst(0.035, 0.045, 320 + Math.random() * 400, 'bandpass');
    }

    // tire screech from slip
    let slip = 0;
    for (const w of vehicle.wheels) {
      if (!w.grounded) continue;
      slip += Math.max(0, Math.abs(w.slipAngle) - 0.14) * 1.8 + Math.max(0, Math.abs(w.slipRatio) - 0.18) * 0.7;
    }
    slip = Math.min(1, slip / 2.5) * Math.min(1, vehicle.speed / 25);
    this.skidGain.gain.setTargetAtTime(slip * 0.12, t, 0.04);
    this.skidFilter.frequency.setTargetAtTime(1100 + slip * 1400, t, 0.05);
    this.windGain.gain.setTargetAtTime(Math.min(0.07, (vehicle.speed / 300) * 0.07), t, 0.1);
  }

  _noiseBurst(dur, amp, freq, type = 'lowpass') {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t); s.stop(t + dur + 0.02);
  }

  playImpact(strength) {
    if (!this.ready || strength < 0.04) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110 + strength * 60, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.45, strength * 0.5), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.27);
    this._noiseBurst(0.12, Math.min(0.25, strength * 0.3), 700);
  }

  playShift() {
    this._noiseBurst(0.05, 0.05, 450, 'lowpass');
  }

  playStarter(ev = false) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (ev) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(300, t);
      o.frequency.exponentialRampToValueAtTime(700, t + 0.35);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      o.connect(g).connect(this.master);
      o.start(t); o.stop(t + 0.42);
      return;
    }
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(55, t);
    o.frequency.linearRampToValueAtTime(95, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.05);
    g.gain.setValueAtTime(0.10, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400;
    o.connect(f).connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.57);
  }

  playHorn() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const freq of [392, 494]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.085, t + 0.02);
      g.gain.setValueAtTime(0.085, t + 0.28);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      o.connect(f).connect(g).connect(this.master);
      o.start(t); o.stop(t + 0.38);
    }
  }

  playChime(freq = 880) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.34);
  }

  toggleRadio() {
    this.init();
    this.radioOn = !this.radioOn;
    if (this.ready) this.radioGain.gain.setTargetAtTime(this.radioOn ? 0.28 : 0, this.ctx.currentTime, 0.1);
    if (this.radioOn) this._startRadio();
    else if (this.radioTimer) { clearInterval(this.radioTimer); this.radioTimer = null; }
    return this.radioOn;
  }

  nextStation() {
    this.station = (this.station + 1) % 3;
    if (this.radioOn) this.playChime(660 + this.station * 120);
    return ['SYNTHWAVE', 'CHILL LOUNGE', 'NIGHT DRIVE'][this.station];
  }

  _startRadio() {
    if (this.radioTimer) clearInterval(this.radioTimer);
    let step = 0;
    const scales = [
      [110, 130.81, 146.83, 164.81, 196, 220, 261.63],
      [130.81, 146.83, 164.81, 196, 220, 261.63, 293.66],
      [98, 116.54, 130.81, 146.83, 174.61, 196, 233.08],
    ];
    this.radioTimer = setInterval(() => {
      if (!this.radioOn || !this.ready || this.ctx.state !== 'running') return;
      const ctx = this.ctx, t = ctx.currentTime;
      const sc = scales[this.station];
      const base = sc[(step >> 2) % sc.length];
      const notes = this.station === 0 ? [base * 2, base * 3, base * 2.5, base * 4]
        : this.station === 1 ? [base * 2, base * 2.5, base * 3, base * 3.5]
        : [base * 2, base * 2, base * 3, base * 2.5];
      const freq = notes[step % notes.length];
      const o = ctx.createOscillator();
      o.type = this.station === 0 ? 'sawtooth' : 'triangle';
      o.frequency.value = freq;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = this.station === 0 ? 1600 : 900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.07, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      o.connect(f).connect(g).connect(this.radioGain);
      o.start(t); o.stop(t + 0.26);
      if (step % 4 === 0) {
        const b = ctx.createOscillator(); b.type = 'sine'; b.frequency.value = base / 2;
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.14, t);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
        b.connect(bg).connect(this.radioGain);
        b.start(t); b.stop(t + 0.42);
      }
      step++;
    }, 190);
  }
}
