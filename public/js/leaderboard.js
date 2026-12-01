// 온라인 랭킹 (Cloud Firestore, 무료 Spark 플랜 범위).
// Firebase Hosting에 배포하면 /__/firebase/init.json 에서 설정을 자동으로 받아오므로
// API 키를 코드에 직접 넣을 필요가 없습니다. 로컬에서 열면 자동으로 "내 기록"만 사용합니다.

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';
let dbPromise = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const res = await fetch('/__/firebase/init.json');
      if (!res.ok) throw new Error('no firebase config');
      const config = await res.json();
      const { initializeApp } = await import(`${SDK}/firebase-app.js`);
      const fs = await import(`${SDK}/firebase-firestore.js`);
      const app = initializeApp(config);
      return { fs, db: fs.getFirestore(app) };
    })().catch((e) => {
      console.info('[랭킹] 온라인 랭킹 비활성화:', e.message);
      return null;
    });
  }
  return dbPromise;
}

export async function isOnline() {
  return !!(await getDb());
}

export async function topScores(song, diff, n = 10) {
  const c = await getDb();
  if (!c) return null;
  const { fs, db } = c;
  try {
    const q = fs.query(
      fs.collection(db, 'scores'),
      fs.where('song', '==', song),
      fs.where('diff', '==', diff),
      fs.orderBy('score', 'desc'),
      fs.limit(n),
    );
    const snap = await fs.getDocs(q);
    return snap.docs.map((d) => d.data());
  } catch (e) {
    console.warn('[랭킹] 불러오기 실패', e);
    return null;
  }
}

export async function submitScore({ song, diff, name, score, acc, combo }) {
  const c = await getDb();
  if (!c) throw new Error('온라인 랭킹을 사용할 수 없습니다');
  const { fs, db } = c;
  await fs.addDoc(fs.collection(db, 'scores'), {
    song, diff,
    name: String(name).trim().slice(0, 12),
    score: Math.round(score),
    acc: Math.round(acc * 100) / 100,
    combo: Math.round(combo),
    createdAt: fs.serverTimestamp(),
  });
}

// ---- 로컬 최고 기록 ----
const key = (song, diff) => `causchoolfnf:best:${song}:${diff}`;

export function localBest(song, diff) {
  try { return JSON.parse(localStorage.getItem(key(song, diff))); } catch { return null; }
}

export function saveLocalBest(song, diff, rec) {
  const prev = localBest(song, diff);
  if (prev && prev.score >= rec.score) return false;
  try { localStorage.setItem(key(song, diff), JSON.stringify(rec)); } catch {}
  return true;
}
