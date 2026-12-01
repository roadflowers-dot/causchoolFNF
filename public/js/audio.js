// 오디오 엔진: 모든 소리를 Web Audio API로 직접 합성합니다 (외부 음원 없음).
// 리듬 게임의 핵심은 "오디오 시계" 기준으로 모든 음을 미리 예약하는 것입니다.

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = this.volume;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(c.destination);
      this.sfx = c.createGain();
      this.sfx.gain.value = 0.6;
      this.sfx.connect(this.master);
      // 1초 분량의 화이트 노이즈 (드럼용)
      const buf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /**
   * performance.now() 시각(ms)에 "스피커에서 실제로 들리고 있는" 오디오 시계 값(초).
   * 출력 지연(outputLatency)을 반영해서 화면/입력 판정을 귀에 들리는 소리에 맞춥니다.
   */
  audibleTime(perfMs = performance.now()) {
    const c = this.ctx;
    if (c.getOutputTimestamp) {
      const ts = c.getOutputTimestamp();
      if (ts.performanceTime > 0 && ts.contextTime > 0) {
        return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
      }
    }
    const lat = c.outputLatency || c.baseLatency || 0;
    return c.currentTime - lat + (perfMs - performance.now()) / 1000;
  }

  /** 곡 한 번 플레이용 버스(채널) 묶음 */
  createBuses() {
    const c = this.ensure();
    const song = c.createGain();
    song.connect(this.master);
    const mk = (v) => {
      const g = c.createGain();
      g.gain.value = v;
      g.connect(song);
      return g;
    };
    return { song, drums: mk(0.9), bass: mk(0.5), pad: mk(0.14), opp: mk(0.3), player: mk(0.3) };
  }

  releaseBuses(b, fade = 0.08) {
    if (!b || !this.ctx) return;
    const t = this.ctx.currentTime;
    const g = b.song.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + fade);
    setTimeout(() => b.song.disconnect(), fade * 1000 + 300);
  }

  // ---------- 악기 ----------
  kick(dest, t) {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + 0.3);
  }

  noiseHit(dest, t, { hp = 1000, vol = 0.5, dur = 0.15 } = {}) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  snare(dest, t, vol = 0.55) {
    this.noiseHit(dest, t, { hp: 1200, vol, dur: 0.16 });
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.08);
    g.gain.setValueAtTime(vol * 0.7, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + 0.12);
  }

  hat(dest, t, vol = 0.16, open = false) {
    this.noiseHit(dest, t, { hp: 7000, vol, dur: open ? 0.22 : 0.04 });
  }

  bass(dest, t, f, d) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(250, t + d);
    lp.Q.value = 3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.8, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.25, t + d);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.05);
    o.connect(lp).connect(g).connect(dest);
    o.start(t);
    o.stop(t + d + 0.06);
  }

  pad(dest, t, freqs, d) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.08);
    g.gain.setValueAtTime(0.5, t + d * 0.8);
    g.gain.linearRampToValueAtTime(0.0001, t + d);
    g.connect(dest);
    for (const f of freqs) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.connect(g);
      o.start(t);
      o.stop(t + d + 0.02);
    }
  }

  /** 노래(멜로디) 음색. who: 'opp' | 'player' */
  voice(dest, t, f, d, who) {
    const c = this.ctx;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = who === 'opp' ? 2000 : 3000;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.6, t + Math.min(0.12, d));
    g.gain.setValueAtTime(0.6, t + d);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.07);
    lp.connect(g).connect(dest);
    const types = who === 'opp' ? ['square', 'square'] : ['sawtooth', 'triangle'];
    const detune = who === 'opp' ? [-7, 7] : [0, 1200];
    let lfo = null;
    if (d > 0.3) {
      lfo = c.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = c.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(f * 0.012, t + 0.25);
      lfo.connect(depth);
      lfo.start(t);
      lfo.stop(t + d + 0.1);
      lfo.depth = depth;
    }
    types.forEach((type, i) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = detune[i];
      if (lfo) lfo.depth.connect(o.frequency);
      const og = c.createGain();
      og.gain.value = i === 0 ? 0.6 : 0.35;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + d + 0.08);
    });
  }

  click(dest, t, accent = false) {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = accent ? 1760 : 1100;
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o.connect(g).connect(dest || this.sfx);
    o.start(t);
    o.stop(t + 0.07);
  }

  missSfx() {
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.16);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.2);
  }
}
