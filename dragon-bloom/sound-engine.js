// Dragon Bloom - Strict 1:1 Motion-Audio Lock Sound Engine (Web Audio API)
// חוק ברזל: בכל רגע נתון מנגן ערוץ קול אחד בלבד שתואם בדיוק להנפשה הפעילה.
// כל החלפת מצב עוצרת ומנקה את הערוץ הקודם לפני הפעלת החדש - אפס ערבוב.

class DragonSoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = localStorage.getItem('dragon_bloom_sound') !== '0';
    this.activeState = null;
    this.activeCleanup = null;
    this.activeTimers = [];

    // השתקה אוטומטית כשהמשתמש עובר טאב או ממזער
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.stopStateSound();
      }
    });
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    localStorage.setItem('dragon_bloom_sound', this.enabled ? '1' : '0');
    if (!this.enabled) {
      this.stopStateSound();
    }
  }

  // עצירה מיידית ונקייה של כל צליל תנועה קודם
  stopStateSound() {
    this.activeTimers.forEach((t) => clearInterval(t));
    this.activeTimers = [];
    if (typeof this.activeCleanup === 'function') {
      try {
        this.activeCleanup();
      } catch (_) {}
    }
    this.activeCleanup = null;
    this.activeState = null;
  }

  // הפעלת סאונד תואם-תנועה (תמיד עוצר את הקודם קודם!)
  playForState(profile) {
    this.stopStateSound();
    if (!this.enabled || !profile || profile === 'idle') return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.activeState = profile;
    switch (profile) {
      case 'walk':
        this._startFootsteps(ctx, 420, 0.09, 130);
        break;
      case 'run':
        this._startFootsteps(ctx, 250, 0.11, 175, true);
        break;
      case 'turn':
        this._playTurnRustle(ctx);
        break;
      case 'fire':
        this._playMysticalFire(ctx);
        break;
      case 'cheer':
        this._playCheerChime(ctx);
        break;
      case 'sleep':
        this._startSleepBreath(ctx);
        break;
      case 'wake':
        this._playWakeHarp(ctx);
        break;
      default:
        break;
    }
  }

  // צליל קצר ועדין לליטוף / תפיסת ניצוץ (לא דורס תנועת רקע ארוכה)
  playSparkle(pitch = 660) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.45, now + 0.14);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playPetPurr() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.08, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  }

  // --- פרופילי תנועה ייעודיים ---

  _createNoiseBuffer(ctx, seconds) {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }
    return buf;
  }

  _startFootsteps(ctx, intervalMs, volume, baseFreq, joyful = false) {
    let step = 0;
    const nodes = [];
    const playStep = () => {
      if (this.activeState !== (joyful ? 'run' : 'walk')) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const f = baseFreq + (step % 2 === 0 ? 14 : -10);
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.085);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
      nodes.push(osc);

      if (joyful && step % 2 === 0) {
        const chime = ctx.createOscillator();
        const cGain = ctx.createGain();
        chime.type = 'triangle';
        const notes = [587.33, 659.25, 783.99, 880];
        chime.frequency.setValueAtTime(notes[step % notes.length], now);
        cGain.gain.setValueAtTime(0.0001, now);
        cGain.gain.linearRampToValueAtTime(0.035, now + 0.015);
        cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        chime.connect(cGain);
        cGain.connect(ctx.destination);
        chime.start(now);
        chime.stop(now + 0.18);
        nodes.push(chime);
      }
      step++;
    };

    playStep();
    const timer = setInterval(playStep, intervalMs);
    this.activeTimers.push(timer);
    this.activeCleanup = () => {
      clearInterval(timer);
      nodes.forEach((n) => { try { n.stop(); } catch (_) {} });
    };
  }

  _playTurnRustle(ctx) {
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._createNoiseBuffer(ctx, 0.9);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.linearRampToValueAtTime(520, now + 0.35);
    filter.frequency.linearRampToValueAtTime(260, now + 0.85);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.22);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.9);

    this.activeCleanup = () => {
      try {
        gain.gain.cancelScheduledValues(ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.04);
        src.stop(ctx.currentTime + 0.05);
      } catch (_) {}
    };
  }

  _playMysticalFire(ctx) {
    const now = ctx.currentTime;
    const dur = 3.2;
    const src = ctx.createBufferSource();
    src.buffer = this._createNoiseBuffer(ctx, dur);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.exponentialRampToValueAtTime(980, now + 0.65);
    filter.frequency.exponentialRampToValueAtTime(420, now + dur);
    filter.Q.value = 1.1;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(0.24, now + 0.4);
    masterGain.gain.setValueAtTime(0.2, now + 1.8);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    // גחלים מנצנצות קלות מעל רחש האש
    const shimmer = ctx.createOscillator();
    const sGain = ctx.createGain();
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(440, now + 0.4);
    shimmer.frequency.exponentialRampToValueAtTime(880, now + 2.4);
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(0.04, now + 0.8);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.7);

    src.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);
    shimmer.connect(sGain);
    sGain.connect(ctx.destination);

    src.start(now);
    src.stop(now + dur);
    shimmer.start(now + 0.35);
    shimmer.stop(now + 2.8);

    this.activeCleanup = () => {
      try {
        const t = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(t);
        masterGain.gain.linearRampToValueAtTime(0.0001, t + 0.05);
        sGain.gain.cancelScheduledValues(t);
        sGain.gain.linearRampToValueAtTime(0.0001, t + 0.05);
        src.stop(t + 0.06);
        shimmer.stop(t + 0.06);
      } catch (_) {}
    };
  }

  _playCheerChime(ctx) {
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    const oscs = [];
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.11, now);
    master.connect(ctx.destination);

    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.7, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.9);
      oscs.push(osc);
    });

    this.activeCleanup = () => {
      try {
        master.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
        oscs.forEach((o) => { try { o.stop(ctx.currentTime + 0.06); } catch (_) {} });
      } catch (_) {}
    };
  }

  _startSleepBreath(ctx) {
    let activeNodes = [];
    const playBreath = () => {
      if (this.activeState !== 'sleep') return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this._createNoiseBuffer(ctx, 2.6);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(210, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.045, now + 1.1);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 2.55);
      activeNodes = [src, gain];
    };

    playBreath();
    const timer = setInterval(playBreath, 3800);
    this.activeTimers.push(timer);
    this.activeCleanup = () => {
      clearInterval(timer);
      if (activeNodes[1]) {
        try {
          activeNodes[1].gain.cancelScheduledValues(ctx.currentTime);
          activeNodes[1].gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
        } catch (_) {}
      }
      if (activeNodes[0]) {
        try { activeNodes[0].stop(ctx.currentTime + 0.06); } catch (_) {}
      }
    };
  }

  _playWakeHarp(ctx) {
    const now = ctx.currentTime;
    const notes = [392.0, 493.88, 587.33, 783.99];
    const oscs = [];
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.09, now);
    master.connect(ctx.destination);

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.16;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.8, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.8);
      oscs.push(osc);
    });

    this.activeCleanup = () => {
      try {
        master.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
        oscs.forEach((o) => { try { o.stop(ctx.currentTime + 0.06); } catch (_) {} });
      } catch (_) {}
    };
  }
}

window.DragonSoundEngine = DragonSoundEngine;
