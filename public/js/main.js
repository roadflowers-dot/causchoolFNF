// 화면 전환, 설정, 싱크 보정, 결과/랭킹 처리
import { AudioEngine } from './audio.js';
import { Game } from './game.js';
import { SONGS, DIFFS } from './songs.js';
import { CHARACTERS } from './draw.js';
import * as Board from './leaderboard.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------- 설정 ----------
const DEFAULTS = { offset: 0, speed: 1.2, volume: 0.8, downscroll: false, noFail: false };
const SKEY = 'causchoolfnf:settings';
let settings = { ...DEFAULTS };
try { settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SKEY) || '{}') }; } catch {}
const saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch {} };

const audio = new AudioEngine();
audio.setVolume(settings.volume);

let selSong = SONGS[0];
let selDiff = 'normal';
let lastResult = null;

const game = new Game($('#stage'), audio, () => settings, {
  onEnd: showResults,
  onPauseRequest: () => (game.paused ? resumeGame() : pauseGame()),
});

// ---------- 화면 전환 ----------
function show(id) {
  $('#ui').classList.remove('hidden');
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${id}`));
  if (id === 'select') renderSelect();
  if (id === 'settings') renderSettings();
  if (id !== 'calib') stopCalib();
}

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (!go) return;
  e.preventDefault();
  audio.ensure(); // 사용자 동작 시점에 오디오 잠금 해제 (모바일 필수)
  show(go.dataset.go);
});

// ---------- 곡 선택 ----------
function renderSelect() {
  const list = $('#song-list');
  list.innerHTML = '';
  for (const s of SONGS) {
    const b = document.createElement('button');
    b.className = 'song' + (s === selSong ? ' sel' : '');
    b.innerHTML = `<div><b>${s.title}</b><div class="meta">${s.desc} · BPM ${s.bpm} · VS ${CHARACTERS[s.opponent].name}</div></div>
      <div class="stars">${'★'.repeat(s.stars)}${'☆'.repeat(3 - s.stars)}</div>`;
    b.onclick = () => { selSong = s; renderSelect(); };
    b.ondblclick = () => startGame();
    list.appendChild(b);
  }
  const dl = $('#diff-list');
  dl.innerHTML = '';
  for (const [k, d] of Object.entries(DIFFS)) {
    const b = document.createElement('button');
    b.textContent = d.label;
    b.className = k === selDiff ? 'sel' : '';
    b.onclick = () => { selDiff = k; renderSelect(); };
    dl.appendChild(b);
  }
  renderBoard();
}

async function renderBoard() {
  const song = selSong.id;
  const diff = selDiff;
  const best = Board.localBest(song, diff);
  $('#local-best').textContent = best
    ? `내 최고 기록: ${best.score.toLocaleString()}점 · ${best.acc}% · ${best.rank}`
    : '내 최고 기록: 아직 없음';
  const ol = $('#board');
  ol.innerHTML = '<li class="muted">불러오는 중…</li>';
  const rows = await Board.topScores(song, diff);
  if (song !== selSong.id || diff !== selDiff) return; // 그 사이 선택이 바뀜
  $('#board-mode').textContent = rows ? '· 온라인' : '· 오프라인';
  if (!rows) {
    ol.innerHTML = '<li class="muted">온라인 랭킹은 Firebase에 배포하면 활성화됩니다.</li>';
    return;
  }
  if (!rows.length) {
    ol.innerHTML = '<li class="muted">첫 번째 기록의 주인공이 되어 보세요!</li>';
    return;
  }
  ol.innerHTML = '';
  for (const r of rows) {
    const li = document.createElement('li');
    li.textContent = r.name;
    const sp = document.createElement('span');
    sp.textContent = `${r.score.toLocaleString()} · ${r.acc}%`;
    li.appendChild(sp);
    ol.appendChild(li);
  }
}

$('#btn-play').onclick = () => startGame();

// ---------- 플레이 ----------
function startGame() {
  audio.ensure();
  $('#ui').classList.add('hidden');
  $('#btn-pause').hidden = false;
  if (document.activeElement) document.activeElement.blur();
  game.start(selSong, selDiff);
}

function pauseGame() {
  if (game.mode !== 'play') return;
  game.pause();
  show('pause');
}

function resumeGame() {
  $('#ui').classList.add('hidden');
  if (document.activeElement) document.activeElement.blur();
  game.resume();
}

$('#btn-pause').onclick = (e) => { e.currentTarget.blur(); pauseGame(); };
$('#btn-resume').onclick = resumeGame;
$('#btn-restart').onclick = () => { game.stop(); startGame(); };
$('#btn-quit').onclick = () => { game.stop(); $('#btn-pause').hidden = true; show('select'); };
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

// ---------- 결과 ----------
function showResults(r) {
  lastResult = r;
  $('#btn-pause').hidden = true;
  $('#res-title').textContent = r.failed ? '탈락… 다시 도전!' : r.fc ? '풀 콤보! 🎉' : '클리어!';
  $('#res-rank').textContent = r.rank;
  $('#res-score').textContent = `${r.score.toLocaleString()}점`;
  $('#res-detail').textContent = `${r.song.title} (${DIFFS[r.diff].label}) · 정확도 ${r.acc}% · 최대 콤보 ${r.maxCombo}`;
  const labels = { PERFECT: '완벽', GREAT: '좋아', GOOD: '괜찮아', BAD: '아쉽다', MISS: '놓침' };
  $('#res-counts').innerHTML = Object.entries(r.counts).map(([k, v]) => `<li>${labels[k]} <b>${v}</b></li>`).join('');
  const isNew = !r.failed && Board.saveLocalBest(r.song.id, r.diff, { score: r.score, acc: r.acc, rank: r.rank });
  $('#submit-msg').textContent = isNew ? '🏆 내 최고 기록 갱신!' : '';
  const form = $('#submit-form');
  form.hidden = r.failed;
  form.querySelector('button').disabled = false;
  try { $('#player-name').value = localStorage.getItem('causchoolfnf:name') || ''; } catch {}
  show('results');
}

$('#submit-form').onsubmit = async (e) => {
  e.preventDefault();
  const r = lastResult;
  const name = $('#player-name').value.trim();
  if (!r || !name) return;
  try { localStorage.setItem('causchoolfnf:name', name); } catch {}
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  $('#submit-msg').textContent = '등록 중…';
  try {
    await Board.submitScore({ song: r.song.id, diff: r.diff, name, score: r.score, acc: r.acc, combo: r.maxCombo });
    $('#submit-msg').textContent = '✅ 랭킹에 등록되었습니다!';
  } catch (err) {
    btn.disabled = false;
    $('#submit-msg').textContent = `등록 실패: ${err.message}`;
  }
};
$('#btn-retry').onclick = () => startGame();
$('#btn-to-select').onclick = () => show('select');

// ---------- 설정 화면 ----------
function renderSettings() {
  const bind = (id, key, fmt, parse = Number) => {
    const el = $(id);
    const out = $(id.replace('set-', 'out-'));
    el.value = settings[key];
    if (out) out.textContent = fmt(settings[key]);
    el.oninput = () => {
      settings[key] = parse(el.value);
      if (out) out.textContent = fmt(settings[key]);
      if (key === 'volume') audio.setVolume(settings.volume);
      saveSettings();
    };
  };
  bind('#set-offset', 'offset', (v) => `${v > 0 ? '+' : ''}${v}ms`);
  bind('#set-speed', 'speed', (v) => `x${Number(v).toFixed(1)}`);
  bind('#set-volume', 'volume', (v) => `${Math.round(v * 100)}%`);
  for (const [id, key] of [['#set-downscroll', 'downscroll'], ['#set-nofail', 'noFail']]) {
    const el = $(id);
    el.checked = settings[key];
    el.onchange = () => { settings[key] = el.checked; saveSettings(); };
  }
}

// ---------- 싱크 보정 ----------
// 메트로놈 클릭에 맞춰 탭한 시점과 실제 소리 시점의 차이(중앙값)를 오프셋으로 사용합니다.
const CAL_BPM = 100;
const CAL_BEATS = 20;
const CAL_WARMUP = 4;
let cal = null;

function stopCalib() {
  if (!cal) return;
  clearInterval(cal.timer);
  cancelAnimationFrame(cal.raf);
  cal = null;
}

$('#calib-start').onclick = (e) => {
  e.currentTarget.blur(); // Space 키가 버튼을 다시 누르지 않도록
  stopCalib();
  const ctx = audio.ensure();
  const spb = 60 / CAL_BPM;
  const t0 = ctx.currentTime + 0.5;
  for (let i = 0; i < CAL_BEATS; i++) audio.click(audio.sfx, t0 + i * spb, i % 4 === 0);
  cal = { t0, spb, deltas: [], result: null };
  $('#calib-apply').disabled = true;
  $('#calib-result').textContent = '박자에 맞춰 탭하세요…';
  const pad = $('#calib-pad');
  const tick = () => {
    if (!cal) return;
    const t = audio.audibleTime() - cal.t0;
    const beat = Math.floor(t / spb);
    pad.classList.toggle('flash', t >= 0 && t % spb < 0.08 && beat < CAL_BEATS);
    $('#calib-count').textContent = t < 0 ? '준비' : beat < CAL_WARMUP ? `${CAL_WARMUP - beat}` : beat < CAL_BEATS ? '탭!' : '끝';
    if (t > CAL_BEATS * spb + 0.3) return finishCalib();
    cal.raf = requestAnimationFrame(tick);
  };
  cal.raf = requestAnimationFrame(tick);
};

function calibTap(perf) {
  if (!cal) return;
  const t = audio.audibleTime(perf) - cal.t0;
  const k = Math.round(t / cal.spb);
  if (k < CAL_WARMUP || k >= CAL_BEATS) return;
  const d = t - k * cal.spb;
  if (Math.abs(d) < cal.spb / 2) cal.deltas.push(d);
}

function finishCalib() {
  const d = cal.deltas.slice().sort((a, b) => a - b);
  $('#calib-pad').classList.remove('flash');
  if (d.length < 6) {
    $('#calib-result').textContent = `탭이 부족해요 (${d.length}회). 다시 시도해 주세요.`;
    cal = null;
    return;
  }
  const median = d[Math.floor(d.length / 2)];
  const ms = Math.round(median * 1000);
  const spread = Math.round((d[Math.floor(d.length * 0.8)] - d[Math.floor(d.length * 0.2)]) * 1000);
  // 이미 적용된 오프셋과 무관하게 순수 오디오 시계 기준으로 측정했으므로 측정값이 곧 권장 오프셋
  $('#calib-result').textContent = `측정 결과 ${ms > 0 ? '+' : ''}${ms}ms (편차 ±${Math.round(spread / 2)}ms) — 적용을 누르세요`;
  $('#calib-apply').disabled = false;
  $('#calib-apply').dataset.value = String(Math.max(-300, Math.min(300, ms)));
  cal = null;
}

$('#calib-apply').onclick = () => {
  settings.offset = Number($('#calib-apply').dataset.value || 0);
  saveSettings();
  $('#calib-result').textContent = `오프셋 ${settings.offset}ms 적용 완료!`;
  $('#calib-apply').disabled = true;
};
$('#calib-pad').addEventListener('pointerdown', (e) => { e.preventDefault(); calibTap(e.timeStamp); });
window.addEventListener('keydown', (e) => {
  if (!$('#screen-calib').classList.contains('active') || e.repeat) return;
  if (e.code === 'Space' || e.code in { KeyD: 1, KeyF: 1, KeyJ: 1, KeyK: 1 }) {
    e.preventDefault();
    calibTap(e.timeStamp);
  }
});

// 폰트가 로드되면 캔버스 글자도 해당 폰트로 그려짐
document.fonts?.load('20px "Black Han Sans"');

// 개발용: ?debug 로 열면 콘솔에서 window.__game 으로 접근 가능
if (new URLSearchParams(location.search).has('debug')) window.__game = game;
