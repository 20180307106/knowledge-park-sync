// 游戏核心逻辑（浏览器与 Node 测试共用，纯函数、无网络）。
// 注意：静态站没有服务器权威，答案/密码都在客户端代码里，进度由客户端上报。
// 这是朋友间试点的取舍，不防作弊（见 README）。
import { DIFFICULTIES, THEMES, PACKS, PLAYER_COLORS, QUICK_PHRASES } from './data.js';

export { DIFFICULTIES, THEMES, PACKS, PLAYER_COLORS, QUICK_PHRASES };
export const MAX_PLAYERS = 6;
export const COUNTDOWN_MS = 3000;
export const ROOM_TTL_MS = 2 * 60 * 60 * 1000;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled(arr, rnd) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function sanitizeNickname(raw) {
  const clean = String(raw ?? '')
    .replace(/[<>&"'`\\]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim().slice(0, 10);
  return clean || `游客${100 + Math.floor(Math.random() * 900)}`;
}
export function makeId() {
  const buf = new Uint8Array(6);
  (globalThis.crypto || { getRandomValues: (b) => b.forEach((_, i) => { b[i] = Math.floor(Math.random() * 256); }) })
    .getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function makeRoomCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}
export function normalizeSettings(s = {}) {
  return {
    theme: THEMES[s.theme] ? s.theme : 'red-mansion',
    difficulty: DIFFICULTIES[s.difficulty] ? s.difficulty : 'normal',
    pack: PACKS[s.pack] ? s.pack : 'english',
  };
}
export function expandSettings(settings) {
  const s = normalizeSettings(settings);
  const theme = THEMES[s.theme];
  const diff = DIFFICULTIES[s.difficulty];
  return {
    ...s, themeName: theme.name, themeEmoji: theme.emoji, intro: theme.intro,
    difficultyName: diff.name, packName: PACKS[s.pack].name,
    mechanismsTotal: diff.mechanisms, passwordDigits: diff.passwordDigits,
    timeLimitSec: diff.timeLimitSec,
  };
}

// 邀请链接里编码房间配置（设置+种子+房主+创建时间），朋友点开即知本局设置，
// 不必等房主在线回复；只输房间码加入时则靠 state 同步拿到配置。
export function encodeRoomConfig(cfg) {
  const json = JSON.stringify(cfg);
  const b64 = typeof Buffer !== 'undefined'
    ? Buffer.from(json, 'utf8').toString('base64')
    : btoa(String.fromCharCode(...new TextEncoder().encode(json)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeRoomConfig(text) {
  try {
    const b64 = String(text).replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof Buffer !== 'undefined'
      ? Buffer.from(b64, 'base64').toString('utf8')
      : new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    const cfg = JSON.parse(json);
    if (!cfg || typeof cfg !== 'object') return null;
    return { ...cfg, settings: normalizeSettings(cfg.settings) };
  } catch { return null; }
}

// 同一种子生成完全相同的 run（同题、同选项顺序、同密码、同热点分配）
export function createRun(settings, seed) {
  const { theme: themeId, difficulty: diffId, pack: packId } = normalizeSettings(settings);
  const theme = THEMES[themeId];
  const diff = DIFFICULTIES[diffId];
  const rnd = mulberry32(seed);
  const rooms = theme.rooms.map((room, ri) => ({
    name: room.name, image: room.image, desc: room.desc,
    hotspots: room.hotspots.map((h, hi) => ({
      id: `r${ri}h${hi}`, label: h.label, x: h.x, y: h.y, baseText: h.text,
      kind: 'flavor', discovered: false, resultText: null, done: false,
    })),
  }));
  const order = shuffled(rooms.flatMap((r, ri) => r.hotspots.map((h) => ({ h, ri }))), rnd);
  const password = Array.from({ length: diff.passwordDigits }, () => Math.floor(rnd() * 10)).join('');
  const mechanisms = [];
  const questions = shuffled(PACKS[packId].questions, rnd);
  order.slice(0, diff.mechanisms).forEach(({ h, ri }, i) => {
    h.kind = 'mechanism';
    const q = questions[i % questions.length];
    const options = shuffled(q.options.map((text, idx) => ({ text, correct: idx === q.answer })), rnd);
    mechanisms.push({
      id: `m${i}`, hotspotId: h.id, roomIdx: ri, q: q.q,
      options: options.map((o) => o.text),
      correct: options.findIndex((o) => o.correct),
      explain: q.explain, solved: false, attempts: 0,
    });
  });
  const cluePositions = shuffled([...Array(diff.passwordDigits).keys()], rnd);
  order.slice(diff.mechanisms, diff.mechanisms + diff.passwordDigits).forEach(({ h }, i) => {
    h.kind = 'clue';
    h.cluePos = cluePositions[i] + 1;
    h.clueDigit = password[cluePositions[i]];
  });
  const items = shuffled(theme.items, rnd);
  order.slice(diff.mechanisms + diff.passwordDigits, diff.mechanisms + diff.passwordDigits + 2)
    .forEach(({ h }, i) => { h.kind = 'item'; h.item = items[i % items.length]; });
  return {
    password, currentRoomIdx: 0, rooms, mechanisms, activeMechanismId: null,
    clues: [], inventory: [], score: 0, hintsLeft: diff.hints,
    passwordAttempts: 0, lockCooldownUntil: 0, answerCooldownUntil: 0, finishedAt: null,
    contributions: { clues: 0, answers: 0, items: 0, explores: 0 },
  };
}

// 对自己的 run 执行一个动作。返回 { error?, notice?, feed?: [{text, kind}], important? }
// nickname 只用于拼动态文案。
export function applyAction(run, settings, action, { now = Date.now(), startsAt = null, nickname = '我' } = {}) {
  const diff = DIFFICULTIES[normalizeSettings(settings).difficulty];
  if (!run) return { error: '比赛未开始' };
  if (startsAt && now < startsAt) return { error: '倒计时中，马上开始' };
  if (run.finishedAt) return { error: '你已经逃出啦，等其他人完成' };
  switch (action.type) {
    case 'move': {
      const idx = Number(action.roomIdx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= run.rooms.length) return { error: '房间不存在' };
      run.currentRoomIdx = idx;
      return {};
    }
    case 'explore': {
      const room = run.rooms[run.currentRoomIdx];
      const spot = room.hotspots.find((h) => h.id === action.hotspotId);
      if (!spot) return { error: '这个热点不在你当前房间' };
      if (spot.discovered) return { error: '这里你已经探索过了' };
      if (spot.kind === 'mechanism' && run.activeMechanismId) return { error: '先解开你当前机关，再探索新的' };
      spot.discovered = true;
      run.contributions.explores++;
      if (spot.kind === 'clue') {
        spot.resultText = `${spot.baseText} 你找到一张字条：密码第 ${spot.cluePos} 位是 ${spot.clueDigit}。`;
        run.clues.push({ digit: spot.clueDigit, pos: spot.cluePos, source: `${room.name} · ${spot.label}`, at: now });
        run.contributions.clues++;
        run.score += Math.round(30 * diff.scoreMul);
        return { important: true, feed: [{ kind: 'clue', text: `${nickname} 找到一条数字线索（${run.clues.length}/${diff.passwordDigits}）` }] };
      }
      if (spot.kind === 'item') {
        spot.resultText = `${spot.baseText} 你在旁边发现了「${spot.item}」，收进背包。`;
        run.inventory.push({ name: spot.item, at: now });
        run.contributions.items++;
        run.score += Math.round(20 * diff.scoreMul);
        return {};
      }
      if (spot.kind === 'mechanism') {
        const mech = run.mechanisms.find((m) => m.hotspotId === spot.id);
        run.activeMechanismId = mech.id;
        spot.resultText = `${spot.baseText} 机关被触发了——答对这道知识题才能继续！`;
        return {};
      }
      spot.resultText = spot.baseText;
      run.score += Math.round(5 * diff.scoreMul);
      return {};
    }
    case 'answer': {
      const mech = run.mechanisms.find((m) => m.id === run.activeMechanismId);
      if (!mech || mech.id !== action.mechanismId) return { error: '这道机关题已经不在了' };
      if (now < run.answerCooldownUntil) return { error: '答错冷却中，稍等几秒' };
      const choice = Number(action.choice);
      if (!Number.isInteger(choice) || choice < 0 || choice >= mech.options.length) return { error: '选项无效' };
      if (choice === mech.correct) {
        mech.solved = true;
        run.activeMechanismId = null;
        const spot = run.rooms[mech.roomIdx].hotspots.find((h) => h.id === mech.hotspotId);
        if (spot) spot.done = true;
        run.contributions.answers++;
        run.score += Math.round(100 * diff.scoreMul);
        const solved = run.mechanisms.filter((m) => m.solved).length;
        return {
          important: true, notice: `答对了！${mech.explain}`,
          feed: [{ kind: 'answer', text: `${nickname} 解开一个机关（${solved}/${run.mechanisms.length}）` }],
        };
      }
      mech.attempts++;
      run.answerCooldownUntil = now + 3000;
      run.score -= 10;
      return { notice: '答错了，-10 分，冷却 3 秒再试' };
    }
    case 'password': {
      if (!run.mechanisms.every((m) => m.solved)) return { error: '先解开你的全部机关，门锁才会响应' };
      if (now < run.lockCooldownUntil) return { error: '你的门锁冷却中，稍后再试' };
      const attempt = String(action.code || '').replace(/\D/g, '');
      if (attempt.length !== run.password.length) return { error: `密码是 ${run.password.length} 位数字` };
      if (attempt === run.password) {
        run.finishedAt = now;
        const elapsed = startsAt ? Math.max(0, Math.round((now - startsAt) / 1000)) : 0;
        run.score += Math.round(200 * diff.scoreMul) + Math.max(0, Math.round((900 - elapsed) / 3));
        return {
          important: true, finished: true, notice: '密码正确，你逃出来了！',
          feed: [{ kind: 'finish', text: `🏁 ${nickname} 逃出成功！用时 ${Math.floor(elapsed / 60)}分${elapsed % 60}秒` }],
        };
      }
      run.passwordAttempts++;
      run.score -= 20;
      if (run.passwordAttempts >= 5) {
        run.passwordAttempts = 0;
        run.lockCooldownUntil = now + 30000;
        return { notice: '密码输错，你的门锁锁定 30 秒' };
      }
      return { notice: `密码输错，-20 分（连续错 ${run.passwordAttempts}/5 将锁定）` };
    }
    case 'hint': {
      if (run.hintsLeft <= 0) return { error: '你的提示次数用完了' };
      const target = run.rooms.flatMap((r, ri) => r.hotspots.map((h) => ({ h, ri })))
        .find(({ h }) => !h.discovered && (h.kind === 'clue' || h.kind === 'mechanism'));
      run.hintsLeft--;
      run.score -= 20;
      return {
        notice: target
          ? `提示（-20 分）：去「${run.rooms[target.ri].name}」看看「${target.h.label}」`
          : '提示（-20 分）：线索已集齐，按线索本的位序拼密码',
      };
    }
    default:
      return { error: '未知操作' };
  }
}

// 自己的进度摘要（广播给全员、显示在右上角窗口；不含题目/密码/线索数字）
export function progressOf(player, run, settings, startsAt, now = Date.now()) {
  const diff = DIFFICULTIES[normalizeSettings(settings).difficulty];
  const finished = !!run?.finishedAt;
  return {
    playerId: player.id, nickname: player.nickname, color: player.color,
    joinedAt: player.joinedAt, ready: !!player.ready, left: !!player.left,
    roomName: run ? run.rooms[run.currentRoomIdx].name : null,
    roomIdx: run ? run.currentRoomIdx : null,
    mechSolved: run ? run.mechanisms.filter((m) => m.solved).length : 0,
    mechTotal: diff.mechanisms,
    cluesFound: run ? run.clues.length : 0,
    cluesTotal: diff.passwordDigits,
    score: run ? run.score : 0,
    finished,
    elapsedSec: run && startsAt
      ? Math.max(0, Math.round(((run.finishedAt || now) - startsAt) / 1000)) : null,
    finishTimeSec: finished && startsAt
      ? Math.max(0, Math.round((run.finishedAt - startsAt) / 1000)) : null,
    contributions: run ? { ...run.contributions } : { clues: 0, answers: 0, items: 0, explores: 0 },
  };
}

export function rankProgress(entries) {
  const sorted = [...entries].sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished && b.finished) return (a.finishTimeSec ?? 1e9) - (b.finishTimeSec ?? 1e9) || b.score - a.score;
    return b.mechSolved - a.mechSolved || b.cluesFound - a.cluesFound
      || b.score - a.score || (a.joinedAt || 0) - (b.joinedAt || 0);
  });
  sorted.forEach((e, i) => { e.rank = i + 1; });
  return sorted;
}

// 自己的 run 的渲染视图（未探索热点不剧透 kind、未触发机关不显示题目）
export function runView(run, startsAt) {
  if (!run) return null;
  return {
    currentRoomIdx: run.currentRoomIdx, score: run.score, hintsLeft: run.hintsLeft,
    finishedAt: run.finishedAt,
    finishTimeSec: run.finishedAt && startsAt
      ? Math.max(0, Math.round((run.finishedAt - startsAt) / 1000)) : null,
    rooms: run.rooms.map((r) => ({
      name: r.name, image: r.image, desc: r.desc,
      hotspots: r.hotspots.map((h) => ({
        id: h.id, label: h.label, x: h.x, y: h.y, discovered: h.discovered, done: h.done,
        kind: h.discovered ? h.kind : null,
        resultText: h.discovered ? h.resultText : null,
      })),
    })),
    mechanisms: run.mechanisms.map((m) => ({
      id: m.id, roomIdx: m.roomIdx, solved: m.solved, attempts: m.attempts,
      q: (m.id === run.activeMechanismId || m.solved) ? m.q : null,
      options: (m.id === run.activeMechanismId || m.solved) ? m.options : null,
      explain: m.solved ? m.explain : null,
    })),
    activeMechanismId: run.activeMechanismId,
    clues: run.clues, inventory: run.inventory,
    lock: {
      digits: run.password.length,
      mechanismsSolved: run.mechanisms.filter((m) => m.solved).length,
      mechanismsTotal: run.mechanisms.length,
      cooldownUntil: run.lockCooldownUntil,
      canOpen: run.mechanisms.every((m) => m.solved),
    },
  };
}
