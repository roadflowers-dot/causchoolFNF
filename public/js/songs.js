// 곡 정의 + 채보(노트) 자동 생성기.
// 멜로디의 음 하나하나가 곧 화살표 노트가 되므로, 노트는 항상 실제 소리와 정확히 일치합니다.
import { midiToFreq } from './audio.js';

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
};

export const DIFFS = {
  easy: { label: '쉬움', grid: 4, density: 0.45, holdGap: 8 },
  normal: { label: '보통', grid: 2, density: 0.55, holdGap: 6 },
  hard: { label: '어려움', grid: 1, density: 0.62, holdGap: 6 },
};

export const SONGS = [
  {
    id: 'warmup', title: '1교시 · 워밍업', desc: '느긋한 템포로 손 풀기',
    bpm: 100, root: 60, scale: 'major', prog: [0, 5, 3, 4], seed: 11, rounds: 3,
    drum: 'basic', stars: 1, opponent: 'ta',
  },
  {
    id: 'midterm', title: '2교시 · 중간고사', desc: '밀고 당기는 마이너 그루브',
    bpm: 128, root: 57, scale: 'minor', prog: [0, 5, 2, 6], seed: 23, rounds: 4,
    drum: 'drive', stars: 2, opponent: 'senior',
  },
  {
    id: 'final', title: '3교시 · 기말 대결', desc: '숨 돌릴 틈 없는 최종전',
    bpm: 158, root: 62, scale: 'dorian', prog: [0, 3, 6, 4], seed: 37, rounds: 4,
    drum: 'four', stars: 3, opponent: 'prof',
  },
];

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_DEG = 11;
const laneOf = (deg) => ((deg % 4) + 4) % 4;

/** 한 프레이즈(bars 마디)의 멜로디 생성. step = 16분음표 단위 */
function genPhrase(rng, song, cfg, round, bars) {
  const notes = [];
  let deg = 4 + Math.floor(rng() * 3);
  for (let b = 0; b < bars; b++) {
    const chord = song.prog[b % song.prog.length];
    for (let s = 0; s < 16; s++) {
      if (s % cfg.grid) continue;
      if (b === bars - 1 && s >= 12) continue; // 프레이즈 끝은 숨 쉴 틈
      const w = s % 4 === 0 ? 1 : s % 2 === 0 ? 0.7 : song.bpm > 150 ? 0.18 : 0.35;
      const p = s === 0 ? 1 : cfg.density * w * (1 + round * 0.08);
      if (rng() >= p) continue;
      if (s === 0 || rng() < 0.3) {
        // 화음 구성음으로 착지
        const tones = [0, 2, 4].map((x) => {
          let t = chord + x;
          while (t + 7 <= MAX_DEG && Math.abs(t + 7 - deg) < Math.abs(t - deg)) t += 7;
          return t;
        }).sort((a, z) => Math.abs(a - deg) - Math.abs(z - deg));
        const r = rng();
        deg = tones[r < 0.6 ? 0 : r < 0.9 ? 1 : 2];
      } else {
        deg += [-2, -1, -1, 1, 1, 2][Math.floor(rng() * 6)];
      }
      if (deg < 0) deg = -deg;
      if (deg > MAX_DEG) deg = 2 * MAX_DEG - deg;
      const step = b * 16 + s;
      const prev = notes[notes.length - 1];
      // 너무 빠른 같은 칸 연타(잭)는 피하기
      if (prev && step - prev.step <= 2 && laneOf(prev.deg) === laneOf(deg)) {
        deg = deg < MAX_DEG ? deg + 1 : deg - 1;
      }
      notes.push({ step, deg });
    }
  }
  return notes;
}

export function buildChart(song, diffKey) {
  const cfg = DIFFS[diffKey];
  const diffIdx = Object.keys(DIFFS).indexOf(diffKey);
  const rng = mulberry32(song.seed * 7919 + diffIdx * 104729);
  const scale = SCALES[song.scale];
  const spb = 60 / song.bpm;
  const stepDur = spb / 4;
  const barDur = spb * 4;
  const introBars = 2;
  const totalBars = introBars + song.rounds * 8 + 1;

  const degToFreq = (deg) =>
    midiToFreq(song.root + 12 * Math.floor(deg / 7) + scale[deg % 7]);

  const notes = [];
  const events = [];
  const sections = [];
  const countdown = [];
  const push = (t, type, o = {}) => events.push({ t, type, ...o });

  const addPhrase = (phrase, startBar, who) => {
    const t0 = startBar * barDur;
    const phraseSteps = 16 * 4;
    phrase.forEach((n, i) => {
      const nextStep = i + 1 < phrase.length ? phrase[i + 1].step : phraseSteps;
      const gap = nextStep - n.step;
      const isHold = gap >= cfg.holdGap;
      const len = isHold ? (gap - 2) * stepDur : 0;
      const t = t0 + n.step * stepDur;
      const f = degToFreq(n.deg);
      const vd = isHold ? len : Math.min(gap, 2) * stepDur * 0.85;
      notes.push({ t, lane: laneOf(n.deg), len, who, f });
      push(t, 'voice', { who, f, d: vd });
    });
    sections.push({ t0, t1: t0 + 4 * barDur, who });
  };

  for (let r = 0; r < song.rounds; r++) {
    const oppBar = introBars + r * 8;
    const phrase = genPhrase(rng, song, cfg, r, 4);
    addPhrase(phrase, oppBar, 'opp');
    // 짝수 라운드는 따라 부르기(에코), 홀수 라운드는 새 프레이즈로 받아치기
    const answer = r % 2 === 0 ? phrase : genPhrase(rng, song, cfg, r + 0.5, 4);
    addPhrase(answer, oppBar + 4, 'player');
  }

  // ---- 반주 ----
  const chordRootMidi = (deg) => song.root + scale[deg % 7] + 12 * Math.floor(deg / 7);
  const bassPat = {
    basic: [0, null, 0, 12, 0, null, 7, 12],
    drive: [0, 0, 12, 0, 0, 12, 0, 7],
    four: [0, 12, 0, 12, 0, 12, 7, 12],
  }[song.drum];

  for (let bar = 0; bar < totalBars; bar++) {
    const bt = bar * barDur;
    const pi = (((bar - introBars) % song.prog.length) + song.prog.length) % song.prog.length;
    const cd = song.prog[pi];
    const bassRoot = chordRootMidi(cd) - 24;
    const triad = [0, 2, 4].map((x) => degToFreq(cd + x) / 2);

    if (bar === 0) {
      for (let b = 0; b < 4; b++) push(bt + b * spb, 'hat', { vol: 0.12 });
      continue;
    }
    if (bar === 1) {
      ['3', '2', '1', 'GO!'].forEach((label, b) => {
        push(bt + b * spb, 'click', { accent: b === 3 });
        countdown.push({ t: bt + b * spb, label });
      });
      continue;
    }
    if (bar === totalBars - 1) {
      push(bt, 'kick');
      push(bt, 'ohat', { vol: 0.25 });
      push(bt, 'bass', { f: midiToFreq(bassRoot), d: barDur });
      push(bt, 'pad', { freqs: triad, d: barDur * 1.5 });
      continue;
    }

    const fill = (bar - introBars) % 8 === 7;
    for (let b = 0; b < 4; b++) {
      const t = bt + b * spb;
      if (song.drum === 'four' || b === 0 || b === 2) push(t, 'kick');
      if (song.drum === 'drive' && b === 2) push(t + spb / 2, 'kick');
      if (b === 1 || b === 3) push(t, 'snare');
      if (song.drum === 'drive') {
        for (let s = 0; s < 4; s++) push(t + s * stepDur, 'hat', { vol: s % 2 ? 0.07 : 0.14 });
      } else if (song.drum === 'four') {
        push(t, 'hat', { vol: 0.1 });
        push(t + spb / 2, 'ohat', { vol: 0.12 });
      } else {
        push(t, 'hat', { vol: 0.14 });
        push(t + spb / 2, 'hat', { vol: 0.09 });
      }
    }
    if (fill) for (let s = 1; s < 4; s++) push(bt + 3 * spb + s * stepDur, 'snare', { vol: 0.3 + s * 0.08 });

    bassPat.forEach((off, i) => {
      if (off === null) return;
      push(bt + i * (spb / 2), 'bass', { f: midiToFreq(bassRoot + off), d: spb / 2 * 0.9 });
    });
    push(bt, 'pad', { freqs: triad, d: barDur });
  }

  events.sort((a, b) => a.t - b.t);
  notes.sort((a, b) => a.t - b.t);

  return {
    song, diff: diffKey, spb, barDur,
    length: totalBars * barDur,
    notes, events, sections, countdown,
  };
}
