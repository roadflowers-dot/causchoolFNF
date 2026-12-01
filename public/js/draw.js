// 무대(교실)와 캐릭터를 캔버스 도형으로 직접 그립니다. 이미지 파일이 필요 없습니다.
// 나중에 직접 그린 스프라이트 이미지로 교체하기 쉽도록 함수를 분리해 두었습니다.

export const CHARACTERS = {
  student: { name: '새내기', skin: '#f6d5b8', hair: '#2b2d42', top: '#3a86ff', bottom: '#22223b', acc: 'headphones', mic: '#ff006e' },
  ta: { name: '조교', skin: '#f1c9a5', hair: '#6d4c41', top: '#2a9d8f', bottom: '#264653', acc: 'cap', mic: '#e9c46a' },
  senior: { name: '선배', skin: '#eac2a0', hair: '#8338ec', top: '#ef476f', bottom: '#1d3557', acc: 'glasses', mic: '#06d6a0' },
  prof: { name: '교수님', skin: '#e8bf9d', hair: '#c9c9c9', top: '#495057', bottom: '#212529', acc: 'glasses', tie: '#d62828', mic: '#adb5bd' },
};

const LIGHTS = ['#ff5d8f', '#4cc9f0', '#80ed99', '#ffd166'];

export function drawStage(g, w, h, { title, bpm, bop, beat }) {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#15122e');
  bg.addColorStop(1, '#2b1d4f');
  g.fillStyle = bg;
  g.fillRect(-w, -h, w * 3, h * 3);

  // 칠판
  const bwid = Math.min(w * 0.62, 720);
  const bx = (w - bwid) / 2;
  const by = h * 0.1;
  const bh = Math.min(h * 0.3, 240);
  g.fillStyle = '#7a5235';
  g.fillRect(bx - 12, by - 12, bwid + 24, bh + 24);
  g.fillStyle = '#1e3d33';
  g.fillRect(bx, by, bwid, bh);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${Math.round(Math.min(44, bwid / 12))}px "Black Han Sans", sans-serif`;
  g.fillText(title || '', w / 2, by + bh * 0.42);
  g.font = `${Math.round(Math.min(20, bwid / 26))}px "Black Han Sans", sans-serif`;
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillText(`♩ = ${bpm}`, w / 2, by + bh * 0.72);
  // 분필 받침
  g.fillStyle = '#5c3d28';
  g.fillRect(bx - 12, by + bh + 8, bwid + 24, 8);

  // 박자에 맞춰 깜빡이는 조명
  const n = 8;
  const b = Math.floor(beat);
  for (let i = 0; i < n; i++) {
    const x = (w / (n + 1)) * (i + 1);
    const on = (i + b) % 4 === 0;
    g.globalAlpha = 0.25 + (on ? 0.75 * bop : 0);
    g.fillStyle = LIGHTS[i % 4];
    g.beginPath();
    g.arc(x, h * 0.04, 9, 0, Math.PI * 2);
    g.fill();
    if (on) {
      g.globalAlpha = 0.12 * bop;
      g.beginPath();
      g.moveTo(x - 8, h * 0.04);
      g.lineTo(x + 8, h * 0.04);
      g.lineTo(x + w * 0.12, h);
      g.lineTo(x - w * 0.12, h);
      g.fill();
    }
  }
  g.globalAlpha = 1;

  // 바닥
  const fy = h * 0.74;
  g.fillStyle = '#3b2a5c';
  g.fillRect(-w, fy, w * 3, h);
  g.strokeStyle = 'rgba(255,255,255,0.07)';
  g.lineWidth = 2;
  for (let i = -10; i <= 10; i++) {
    g.beginPath();
    g.moveTo(w / 2 + i * 40, fy);
    g.lineTo(w / 2 + i * 160, h);
    g.stroke();
  }
}

/**
 * 캐릭터 그리기. (x, y) = 발 위치, facing: 1 = 오른쪽을 봄, -1 = 왼쪽을 봄
 * pose: null(대기) | 0~3(←↓↑→ 방향으로 노래) | 'miss'
 */
export function drawPerson(g, ch, x, y, sc, pose, bop, facing) {
  let dx = 0;
  let dy = 0;
  if (pose === 0) dx = -14;
  if (pose === 3) dx = 14;
  if (pose === 1) dy = 10;
  if (pose === 2) dy = -14;
  if (pose === 'miss') dx = Math.sin(performance.now() / 25) * 4;
  const singing = typeof pose === 'number';

  g.save();
  g.translate(x + dx * sc, y);
  g.scale(sc * facing, sc);
  const squash = 1 - bop * 0.035;
  g.scale(1, squash);
  g.lineWidth = 4;
  g.strokeStyle = '#111';
  g.lineJoin = 'round';

  // 다리
  g.fillStyle = ch.bottom;
  g.beginPath(); g.roundRect(-24, -72, 18, 72, 6); g.fill(); g.stroke();
  g.beginPath(); g.roundRect(6, -72, 18, 72, 6); g.fill(); g.stroke();
  g.fillStyle = '#111';
  g.beginPath(); g.ellipse(-12, -2, 16, 7, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(18, -2, 16, 7, 0, 0, Math.PI * 2); g.fill();

  g.translate(0, dy);

  // 뒤쪽 팔
  g.strokeStyle = ch.top;
  g.lineWidth = 16;
  g.lineCap = 'round';
  g.beginPath(); g.moveTo(-26, -138); g.lineTo(-34, -92); g.stroke();

  // 몸통
  g.lineWidth = 4;
  g.strokeStyle = '#111';
  g.fillStyle = ch.top;
  g.beginPath(); g.roundRect(-36, -156, 72, 90, 20); g.fill(); g.stroke();
  if (ch.tie) {
    g.fillStyle = ch.tie;
    g.beginPath(); g.moveTo(-6, -152); g.lineTo(6, -152); g.lineTo(9, -105); g.lineTo(0, -95); g.lineTo(-9, -105); g.closePath(); g.fill();
  }

  // 마이크 든 팔 (방향에 따라)
  let hx = 52;
  let hy = -130;
  if (pose === 2) { hx = 40; hy = -205; }
  else if (pose === 1) { hx = 50; hy = -100; }
  else if (pose === 0 || pose === 3) {
    // 화면 기준 방향을 캐릭터 기준으로 변환
    const forward = (pose === 3 ? 1 : -1) === facing;
    hx = forward ? 66 : 30; hy = forward ? -150 : -175;
  }
  g.strokeStyle = ch.top;
  g.lineWidth = 16;
  g.beginPath(); g.moveTo(24, -140); g.lineTo(hx, hy); g.stroke();
  g.fillStyle = ch.skin;
  g.beginPath(); g.arc(hx, hy, 9, 0, Math.PI * 2); g.fill();
  g.fillStyle = ch.mic;
  g.beginPath(); g.arc(hx + 6, hy - 12, 8, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#222';
  g.fillRect(hx + 2, hy - 6, 6, 12);

  // 머리
  const hyh = -196;
  g.lineWidth = 4;
  g.strokeStyle = '#111';
  g.fillStyle = ch.skin;
  g.beginPath(); g.arc(0, hyh, 40, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = ch.hair;
  g.beginPath();
  g.arc(0, hyh - 4, 41, Math.PI * 1.02, Math.PI * 1.98);
  g.quadraticCurveTo(10, hyh - 18, -38, hyh - 6);
  g.fill();

  // 얼굴
  g.fillStyle = '#111';
  if (pose === 'miss') {
    g.lineWidth = 3;
    for (const ex of [6, 26]) {
      g.beginPath(); g.moveTo(ex - 5, hyh - 5); g.lineTo(ex + 5, hyh + 5); g.moveTo(ex + 5, hyh - 5); g.lineTo(ex - 5, hyh + 5); g.stroke();
    }
  } else {
    g.beginPath(); g.ellipse(8, hyh, 4, 6, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(26, hyh, 4, 6, 0, 0, Math.PI * 2); g.fill();
  }
  if (singing) {
    g.fillStyle = '#5a0f1f';
    g.beginPath(); g.ellipse(18, hyh + 20, 8, pose === 2 ? 10 : 7, 0, 0, Math.PI * 2); g.fill();
  } else {
    g.lineWidth = 3;
    g.beginPath(); g.arc(18, hyh + 14, 7, 0.2, Math.PI - 0.2); g.stroke();
  }

  // 액세서리
  g.lineWidth = 4;
  if (ch.acc === 'glasses') {
    g.strokeStyle = '#111';
    g.beginPath(); g.arc(8, hyh, 10, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(30, hyh, 10, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(18, hyh); g.lineTo(20, hyh); g.stroke();
  } else if (ch.acc === 'headphones') {
    g.strokeStyle = '#111';
    g.lineWidth = 7;
    g.beginPath(); g.arc(0, hyh, 46, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    g.fillStyle = ch.mic;
    g.lineWidth = 4;
    g.beginPath(); g.roundRect(-52, hyh - 16, 16, 32, 6); g.fill(); g.stroke();
  } else if (ch.acc === 'cap') {
    g.fillStyle = ch.top;
    g.beginPath(); g.arc(0, hyh - 10, 41, Math.PI, 0); g.fill(); g.stroke();
    g.beginPath(); g.roundRect(10, hyh - 16, 50, 10, 5); g.fill(); g.stroke();
  }

  g.restore();
}
