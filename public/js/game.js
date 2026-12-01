// 게임 본체: 시계 동기화, 입력 판정, 렌더링.
import { buildChart } from './songs.js';
import { drawStage, drawPerson, CHARACTERS } from './draw.js';

export const LANE_COLORS = ['#ff5d8f', '#4cc9f0', '#80ed99', '#ffd166'];
const LANE_ANGLE = [-Math.PI / 2, Math.PI, 0, Math.PI / 2]; // ← ↓ ↑ →

// 판정 범위(초). 리듬감을 살리려고 PERFECT 창을 ±45ms로 좁게 잡았습니다.
export const JUDGES = [
  { name: 'PERFECT', label: '완벽!', win: 0.045, score: 350, hp: 0.025, acc: 1, color: '#7df9ff' },
  { name: 'GREAT', label: '좋아!', win: 0.09, score: 200, hp: 0.015, acc: 0.75, color: '#80ed99' },
  { name: 'GOOD', label: '괜찮아', win: 0.135, score: 100, hp: 0.005, acc: 0.4, color: '#ffd166' },
  { name: 'BAD', label: '아쉽다', win: 0.17, score: 0, hp: -0.02, acc: 0.1, color: '#f4a261', breaks: true },
];
const MISS_WIN = 0.17;
const MISS = { name: 'MISS', label: '놓침', color: '#ff4d6d' };

const KEYMAP = {
  KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3,
  ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3,
};

export class Game {
  constructor(canvas, audio, getSettings, hooks) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.audio = audio;
    this.getSettings = getSettings;
    this.hooks = hooks; // { onEnd(result), onPauseRequest() }
    this.mode = 'idle';
    this.paused = false;
    this.keys = [false, false, false, false];
    this.pointers = new Map();
    this.idleSong = { bpm: 100, opponent: 'ta', title: 'CAU 리듬 배틀' };
    this.bindInput();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---------------- 시작/종료 ----------------
  start(song, diffKey) {
    this.stop();
    const ctx = this.audio.ensure();
    this.chart = buildChart(song, diffKey);
    this.song = song;
    this.diff = diffKey;
    this.playerNotes = this.chart.notes.filter((n) => n.who === 'player').map((n) => ({ ...n, state: 0 }));
    this.oppNotes = this.chart.notes.filter((n) => n.who === 'opp').map((n) => ({ ...n, state: 0 }));
    this.pIdx = 0;
    this.oIdx = 0;
    this.evIdx = 0;
    this.holds = [null, null, null, null];
    this.stats = { score: 0, combo: 0, maxCombo: 0, judged: 0, accSum: 0, counts: { PERFECT: 0, GREAT: 0, GOOD: 0, BAD: 0, MISS: 0 } };
    this.health = 0.5;
    this.popup = null;
    this.hitErrors = [];
    this.confirm = [0, 0, 0, 0];
    this.splashes = [];
    this.oppGlow = [-1, -1, -1, -1];
    this.playerPose = null;
    this.oppPose = null;
    this.voiceOn = true;
    this.anchor = null;
    this.songTime = -1;
    this.buses = this.audio.createBuses();
    this.startTime = ctx.currentTime + 0.4;
    this.mode = 'play';
    this.paused = false;
    this.schedTimer = setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  stop() {
    if (this.schedTimer) clearInterval(this.schedTimer);
    this.schedTimer = null;
    if (this.buses) this.audio.releaseBuses(this.buses);
    this.buses = null;
    if (this.paused && this.audio.ctx) this.audio.ctx.resume();
    this.paused = false;
    this.mode = 'idle';
    this.keys = [false, false, false, false];
  }

  pause() {
    if (this.mode !== 'play' || this.paused) return;
    this.paused = true;
    this.audio.ctx.suspend();
  }

  resume() {
    if (!this.paused) return;
    this.audio.ctx.resume().then(() => {
      this.anchor = null;
      this.paused = false;
    });
  }

  // ---------------- 시계 ----------------
  /** perf(ms) 시점의 곡 진행 시간(초). 사용자 오프셋 보정 포함 */
  rawSongTime(perf) {
    return this.audio.audibleTime(perf) - this.startTime - this.getSettings().offset / 1000;
  }

  /** 오디오 시계는 덩어리 단위로 갱신되므로, performance.now 기반으로 부드럽게 보간 */
  clock(perf) {
    const raw = this.rawSongTime(perf);
    if (!this.anchor) {
      this.anchor = { perf, t: raw };
      return raw;
    }
    const est = this.anchor.t + (perf - this.anchor.perf) / 1000;
    const err = raw - est;
    if (Math.abs(err) > 0.05) {
      this.anchor = { perf, t: raw };
      return raw;
    }
    this.anchor.t += err * 0.08;
    return this.anchor.t + (perf - this.anchor.perf) / 1000;
  }

  inputTime(perf) {
    if (this.anchor) return this.anchor.t + (perf - this.anchor.perf) / 1000;
    return this.rawSongTime(perf);
  }

  // ---------------- 오디오 예약 ----------------
  schedule() {
    if (this.mode !== 'play' || this.paused || !this.buses) return;
    const a = this.audio;
    const horizon = a.ctx.currentTime + 0.2;
    const ev = this.chart.events;
    const b = this.buses;
    while (this.evIdx < ev.length && this.startTime + ev[this.evIdx].t < horizon) {
      const e = ev[this.evIdx++];
      const T = this.startTime + e.t;
      if (T < a.ctx.currentTime - 0.05) continue;
      switch (e.type) {
        case 'kick': a.kick(b.drums, T); break;
        case 'snare': a.snare(b.drums, T, e.vol); break;
        case 'hat': a.hat(b.drums, T, e.vol); break;
        case 'ohat': a.hat(b.drums, T, e.vol, true); break;
        case 'bass': a.bass(b.bass, T, e.f, e.d); break;
        case 'pad': a.pad(b.pad, T, e.freqs, e.d); break;
        case 'click': a.click(b.drums, T, e.accent); break;
        case 'voice': a.voice(e.who === 'opp' ? b.opp : b.player, T, e.f, e.d, e.who); break;
      }
    }
  }

  setVoice(on) {
    if (on === this.voiceOn || !this.buses) return;
    this.voiceOn = on;
    const g = this.buses.player.gain;
    const now = this.audio.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(on ? 0.3 : 0, now, on ? 0.008 : 0.02);
  }

  // ---------------- 입력 ----------------
  bindInput() {
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'play') return;
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'KeyP') {
        e.preventDefault();
        this.hooks.onPauseRequest();
        return;
      }
      const lane = KEYMAP[e.code];
      if (lane === undefined) return;
      e.preventDefault();
      if (e.repeat || this.paused) return;
      this.press(lane, e.timeStamp);
    });
    window.addEventListener('keyup', (e) => {
      const lane = KEYMAP[e.code];
      if (lane === undefined || this.mode !== 'play') return;
      this.release(lane, e.timeStamp);
    });
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'play' || this.paused) return;
      e.preventDefault();
      const lane = Math.min(3, Math.max(0, Math.floor((e.clientX / window.innerWidth) * 4)));
      this.pointers.set(e.pointerId, lane);
      this.press(lane, e.timeStamp);
    });
    const up = (e) => {
      const lane = this.pointers.get(e.pointerId);
      if (lane === undefined) return;
      this.pointers.delete(e.pointerId);
      if ([...this.pointers.values()].includes(lane)) return;
      if (this.mode === 'play') this.release(lane, e.timeStamp);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }

  press(lane, perf) {
    this.keys[lane] = true;
    const t = this.inputTime(perf);
    const pn = this.playerNotes;
    let best = null;
    let bestD = Infinity;
    for (let i = this.pIdx; i < pn.length; i++) {
      const n = pn[i];
      if (n.t - t > MISS_WIN) break;
      if (n.state !== 0 || n.lane !== lane) continue;
      const d = Math.abs(n.t - t);
      if (d <= MISS_WIN && d < bestD) { best = n; bestD = d; }
    }
    if (best) this.judge(best, t - best.t, t); // 빈 입력(고스트 탭)은 벌점 없음
  }

  release(lane, perf) {
    this.keys[lane] = false;
    const n = this.holds[lane];
    if (!n) return;
    const t = this.inputTime(perf);
    if (t >= n.t + n.len - 0.1) this.finishHold(lane);
    else this.dropHold(lane, t);
  }

  // ---------------- 판정 ----------------
  judge(n, delta, t) {
    const j = JUDGES.find((x) => Math.abs(delta) <= x.win) || JUDGES[JUDGES.length - 1];
    const s = this.stats;
    s.counts[j.name]++;
    s.judged++;
    s.accSum += j.acc;
    s.score += j.score;
    this.health = Math.min(1, this.health + j.hp);
    if (j.breaks) {
      s.combo = 0;
      n.state = 3;
      this.setVoice(false);
      this.playerPose = { lane: 'miss', until: t + 0.35 };
    } else {
      s.combo++;
      s.maxCombo = Math.max(s.maxCombo, s.combo);
      this.setVoice(true);
      if (n.len > 0) { n.state = 1; this.holds[n.lane] = n; } else n.state = 2;
      this.playerPose = { lane: n.lane, until: t + n.len + 0.3 };
      if (j.name === 'PERFECT') this.splashes.push({ lane: n.lane, perf: performance.now() });
    }
    this.confirm[n.lane] = performance.now();
    this.popup = { j, delta, perf: performance.now(), combo: s.combo };
    this.hitErrors.push({ delta, color: j.color, perf: performance.now() });
    if (this.hitErrors.length > 24) this.hitErrors.shift();
    this.checkHealth();
  }

  miss(n, t) {
    n.state = 3;
    const s = this.stats;
    s.counts.MISS++;
    s.judged++;
    s.combo = 0;
    s.score = Math.max(0, s.score - 10);
    this.health -= 0.06;
    this.setVoice(false);
    this.audio.missSfx();
    this.playerPose = { lane: 'miss', until: t + 0.4 };
    this.popup = { j: MISS, delta: null, perf: performance.now(), combo: 0 };
    this.checkHealth();
  }

  finishHold(lane) {
    const n = this.holds[lane];
    n.state = 2;
    this.holds[lane] = null;
    this.stats.score += Math.round(n.len * 400);
  }

  dropHold(lane, t) {
    const n = this.holds[lane];
    n.state = 4;
    this.holds[lane] = null;
    this.stats.combo = 0;
    this.health -= 0.04;
    this.setVoice(false);
    this.playerPose = { lane: 'miss', until: t + 0.3 };
    this.popup = { j: { label: '끊김', color: '#f4a261' }, delta: null, perf: performance.now(), combo: 0 };
    this.checkHealth();
  }

  checkHealth() {
    if (this.health <= 0 && !this.getSettings().noFail) {
      this.health = 0;
      this.finish(true);
    }
  }

  finish(failed) {
    if (this.mode !== 'play') return;
    const s = this.stats;
    const acc = s.judged ? (s.accSum / s.judged) * 100 : 0;
    const fc = s.counts.MISS === 0 && s.counts.BAD === 0;
    let rank = failed ? 'F' : acc >= 95 ? 'S' : acc >= 90 ? 'A' : acc >= 80 ? 'B' : acc >= 70 ? 'C' : 'D';
    const result = {
      song: this.song, diff: this.diff, failed, rank, fc,
      score: s.score, acc: Math.round(acc * 100) / 100, maxCombo: s.maxCombo, counts: { ...s.counts },
    };
    this.stop();
    this.hooks.onEnd(result);
  }

  update(t) {
    // 상대(자동 연주)
    const on = this.oppNotes;
    for (; this.oIdx < on.length && on[this.oIdx].t <= t; this.oIdx++) {
      const n = on[this.oIdx];
      n.state = 2;
      this.oppPose = { lane: n.lane, until: t + n.len + 0.3 };
      this.oppGlow[n.lane] = t + Math.max(n.len, 0.12);
    }
    // 지나간 노트 = 미스
    const pn = this.playerNotes;
    for (let i = this.pIdx; i < pn.length; i++) {
      const n = pn[i];
      if (n.t > t - MISS_WIN) break;
      if (n.state === 0) this.miss(n, t);
      if (this.mode !== 'play') return;
    }
    while (this.pIdx < pn.length && pn[this.pIdx].state !== 0) this.pIdx++;
    // 롱노트 완주
    for (let l = 0; l < 4; l++) {
      const n = this.holds[l];
      if (n && t >= n.t + n.len) this.finishHold(l);
    }
    if (t > this.chart.length + 0.3) this.finish(false);
  }

  // ---------------- 렌더링 ----------------
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
  }

  loop(perf) {
    requestAnimationFrame(this.loop);
    this.resize();
    if (this.mode === 'play' && !this.paused) {
      this.songTime = this.clock(perf);
      this.update(this.songTime);
    }
    this.render(perf);
  }

  layout() {
    const { w, h } = this;
    const st = this.getSettings();
    const wide = w >= 760;
    const s = wide ? Math.min(96, w / 13) : Math.min(84, w / 4.6);
    const gap = s * 1.12;
    const playerX = wide ? w * 0.74 - 1.5 * gap : w / 2 - 1.5 * gap;
    const oppX = w * 0.26 - 1.5 * gap;
    const down = st.downscroll;
    const ry = down ? h - s * 0.75 - 24 : s * 0.75 + 24;
    return { wide, s, gap, playerX, oppX, ry, dir: down ? -1 : 1, pps: h * 0.85 * st.speed };
  }

  render(perf) {
    const g = this.g;
    const { w, h } = this;
    const playing = this.mode === 'play';
    const song = playing ? this.song : this.idleSong;
    const spb = 60 / song.bpm;
    const t = playing ? this.songTime : perf / 1000;
    const beat = t >= 0 ? t / spb : 0;
    const bop = t >= 0 ? Math.pow(1 - (beat % 1), 3) : 0;

    // 카메라: 노래하는 쪽으로 살짝 이동 + 마디마다 줌 펄스
    let focus = 0;
    if (playing && this.chart) {
      const sec = this.chart.sections.find((x) => t >= x.t0 && t < x.t1);
      if (sec) focus = sec.who === 'opp' ? 1 : -1;
    }
    this.camX = (this.camX || 0) + (focus * w * 0.03 - (this.camX || 0)) * 0.05;
    const barPulse = t >= 0 && playing ? Math.pow(1 - ((beat / 4) % 1), 4) * 0.025 : 0;
    const zoom = 1 + barPulse;

    g.save();
    g.translate(w / 2, h / 2);
    g.scale(zoom, zoom);
    g.translate(-w / 2 + this.camX, -h / 2);
    drawStage(g, w, h, { title: song.title, bpm: song.bpm, bop, beat });

    const L = this.layout();
    const narrow = !L.wide;
    const charY = h * (narrow ? 0.66 : 0.8);
    const sc = Math.min(h / 820, w / 900) * (narrow ? 1.2 : 1.15);
    const pose = (p) => (p && t < p.until ? p.lane : null);
    g.globalAlpha = narrow && playing ? 0.45 : 1;
    drawPerson(g, CHARACTERS[song.opponent], w * (narrow ? 0.24 : 0.36), charY, sc, pose(this.oppPose), bop, 1);
    drawPerson(g, CHARACTERS.student, w * (narrow ? 0.76 : 0.64), charY, sc, pose(this.playerPose), bop, -1);
    g.globalAlpha = 1;
    g.restore();

    if (!playing) return;

    if (L.wide) this.drawStrums(L, L.oppX, t, this.oppNotes, true);
    this.drawStrums(L, L.playerX, t, this.playerNotes, false);
    this.drawHud(L, t, perf);
  }

  drawArrow(x, y, s, lane, fill, stroke, alpha = 1) {
    const g = this.g;
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    g.rotate(LANE_ANGLE[lane]);
    const k = s / 2;
    g.beginPath();
    g.moveTo(0, -k);
    g.lineTo(k, -k * 0.02);
    g.lineTo(k * 0.4, -k * 0.02);
    g.lineTo(k * 0.4, k * 0.9);
    g.lineTo(-k * 0.4, k * 0.9);
    g.lineTo(-k * 0.4, -k * 0.02);
    g.lineTo(-k, -k * 0.02);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = Math.max(3, s * 0.07);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.stroke(); }
    g.restore();
  }

  drawStrums(L, x0, t, notes, isOpp) {
    const g = this.g;
    const { s, gap, ry, dir, pps } = L;
    const now = performance.now();
    // 리시버(판정선)
    for (let l = 0; l < 4; l++) {
      const x = x0 + l * gap;
      let fill = 'rgba(20,20,40,0.55)';
      let scale = 1;
      if (isOpp) {
        if (t <= this.oppGlow[l]) { fill = LANE_COLORS[l]; scale = 1.06; }
      } else {
        const c = (now - this.confirm[l]) / 160;
        if (this.holds[l] || c < 1) { fill = LANE_COLORS[l]; scale = 1.1 - 0.1 * Math.min(1, Math.max(0, c)); }
        else if (this.keys[l]) { fill = LANE_COLORS[l] + '66'; scale = 0.92; }
      }
      this.drawArrow(x, ry, s * scale, l, fill, 'rgba(255,255,255,0.85)');
    }
    // 노트
    const yOf = (nt) => ry + dir * (nt - t) * pps;
    const ahead = (this.h + s) / pps;
    for (const n of notes) {
      if (n.t - t > ahead) break;
      const endT = n.t + n.len;
      if (endT < t - 0.6) continue;
      if (n.state === 2 && !(n.len > 0 && isOpp && t < endT)) continue;
      const x = x0 + n.lane * gap;
      const col = LANE_COLORS[n.lane];
      const faded = n.state === 3 || n.state === 4;
      if (n.len > 0) {
        const fromT = n.state === 1 || (isOpp && n.state === 2) ? Math.max(t, n.t) : n.t;
        const y1 = yOf(fromT);
        const y2 = yOf(endT);
        if (endT > fromT) {
          g.globalAlpha = faded ? 0.25 : 0.75;
          g.fillStyle = col;
          const tw = s * 0.3;
          const top = Math.min(y1, y2);
          g.beginPath();
          g.roundRect(x - tw / 2, top, tw, Math.abs(y2 - y1), tw / 2);
          g.fill();
          g.globalAlpha = 1;
        }
      }
      if (n.state === 0 || faded) {
        const y = yOf(n.t);
        if (y < -s || y > this.h + s) continue;
        this.drawArrow(x, y, s, n.lane, col, '#fff', faded ? 0.3 : 1);
      }
    }
    // PERFECT 스플래시
    if (!isOpp) {
      this.splashes = this.splashes.filter((sp) => now - sp.perf < 300);
      for (const sp of this.splashes) {
        const k = (now - sp.perf) / 300;
        g.strokeStyle = LANE_COLORS[sp.lane];
        g.globalAlpha = 1 - k;
        g.lineWidth = 6 * (1 - k) + 1;
        g.beginPath();
        g.arc(x0 + sp.lane * gap, ry, s * (0.5 + k * 0.5), 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
  }

  drawHud(L, t, perf) {
    const g = this.g;
    const { w, h } = this;
    const st = this.getSettings();
    const font = (px) => `${px}px "Black Han Sans", "Apple SD Gothic Neo", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    // 진행 바
    const prog = Math.min(1, Math.max(0, t / this.chart.length));
    const py = st.downscroll ? 4 : h - 6;
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(0, py, w, 3);
    g.fillStyle = '#fff';
    g.fillRect(0, py, w * prog, 3);

    // 체력 바
    const bw = Math.min(w * 0.6, 520);
    const bx = (w - bw) / 2;
    const by = st.downscroll ? 44 : h - 64;
    g.fillStyle = '#000';
    g.beginPath(); g.roundRect(bx - 4, by - 4, bw + 8, 22, 11); g.fill();
    const split = bx + bw * (1 - this.health);
    g.fillStyle = CHARACTERS[this.song.opponent].top;
    g.fillRect(bx, by, split - bx, 14);
    g.fillStyle = CHARACTERS.student.top;
    g.fillRect(split, by, bx + bw - split, 14);
    const iconBop = 1 + 0.15 * Math.pow(1 - ((t / this.chart.spb) % 1), 3);
    const icon = (x, ch, sad) => {
      g.save();
      g.translate(x, by + 7);
      g.scale(iconBop, iconBop);
      g.fillStyle = ch.skin; g.strokeStyle = '#000'; g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, 17, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = ch.hair;
      g.beginPath(); g.arc(0, -3, 17, Math.PI * 1.05, Math.PI * 1.95); g.fill();
      g.fillStyle = '#000';
      g.fillRect(-7, 0, 3, 4); g.fillRect(4, 0, 3, 4);
      g.beginPath();
      if (sad) g.arc(0, 11, 4, Math.PI * 1.1, Math.PI * 1.9); else g.arc(0, 6, 4, 0.1, Math.PI - 0.1);
      g.stroke();
      g.restore();
    };
    icon(split - 20, CHARACTERS[this.song.opponent], this.health > 0.8);
    icon(split + 20, CHARACTERS.student, this.health < 0.2);

    const s = this.stats;
    const acc = s.judged ? ((s.accSum / s.judged) * 100).toFixed(2) : '0.00';
    g.font = font(17);
    g.fillStyle = '#fff';
    g.strokeStyle = '#000'; g.lineWidth = 4;
    const txt = `점수 ${s.score.toLocaleString()}   ·   미스 ${s.counts.MISS}   ·   정확도 ${acc}%`;
    const ty = st.downscroll ? by + 34 : by + 36;
    g.strokeText(txt, w / 2, ty); g.fillText(txt, w / 2, ty);

    // 타이밍 오차 막대 (빠름 ← | → 느림)
    const ex = L.playerX + 1.5 * L.gap;
    const ey = L.ry + L.dir * (L.s * 0.75 + 18);
    const ew = 140;
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(ex - ew / 2, ey - 6, ew, 12);
    g.fillStyle = '#fff';
    g.fillRect(ex - 1, ey - 9, 2, 18);
    for (const e of this.hitErrors) {
      const age = (perf - e.perf) / 2500;
      if (age > 1) continue;
      g.globalAlpha = 1 - age;
      g.fillStyle = e.color;
      g.fillRect(ex + (e.delta / MISS_WIN) * (ew / 2) - 1.5, ey - 6, 3, 12);
    }
    g.globalAlpha = 1;

    // 판정 팝업
    const p = this.popup;
    if (p) {
      const age = (perf - p.perf) / 1000;
      if (age < 0.7) {
        const x = L.wide ? ex : w / 2;
        const y = h * 0.42;
        const sc = age < 0.08 ? 1.25 - age * 3 : 1;
        g.globalAlpha = age > 0.45 ? 1 - (age - 0.45) / 0.25 : 1;
        g.save(); g.translate(x, y - age * 20); g.scale(sc, sc);
        g.font = font(40);
        g.lineWidth = 6;
        g.strokeText(p.j.label, 0, 0);
        g.fillStyle = p.j.color;
        g.fillText(p.j.label, 0, 0);
        if (p.combo >= 2) {
          g.font = font(30);
          g.fillStyle = '#fff';
          g.strokeText(`${p.combo} 콤보`, 0, 42); g.fillText(`${p.combo} 콤보`, 0, 42);
        }
        if (p.delta !== null) {
          const ms = Math.round(p.delta * 1000);
          const label = Math.abs(ms) <= 15 ? `${ms >= 0 ? '+' : ''}${ms}ms` : ms < 0 ? `빠름 ${ms}ms` : `느림 +${ms}ms`;
          g.font = font(16);
          g.fillStyle = ms < -15 ? '#9bf6ff' : ms > 15 ? '#ffadad' : '#fff';
          g.strokeText(label, 0, -34); g.fillText(label, 0, -34);
        }
        g.restore();
        g.globalAlpha = 1;
      }
    }

    // 카운트다운
    for (const c of this.chart.countdown) {
      const age = t - c.t;
      if (age >= 0 && age < this.chart.spb) {
        const k = age / this.chart.spb;
        g.save();
        g.translate(w / 2, h / 2);
        g.scale(1.3 - k * 0.3, 1.3 - k * 0.3);
        g.globalAlpha = 1 - k;
        g.font = font(110);
        g.lineWidth = 10;
        g.strokeText(c.label, 0, 0);
        g.fillStyle = '#fff';
        g.fillText(c.label, 0, 0);
        g.restore();
      }
    }
    if (t < 0) {
      g.font = font(22);
      g.fillStyle = '#fff';
      g.fillText('준비...', w / 2, h / 2);
    }
  }
}
