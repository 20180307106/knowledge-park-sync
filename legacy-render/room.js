// 房间核心逻辑（内存版，单进程）：一个房间一个 Room 实例。
// Phase 1 玩法：每位玩家在自己设备上独立闯关（同一种子 => 同设置/同题/同密码），
// 操作互不影响；服务器校验每人的 run，并把全员进度实时广播到右上角进度窗口。
// Phase 2 若要做全共享状态同步，只需把 runs 合并为一份 shared run 并调整
// handleAction 的作用域，房间/大厅/邀请/重连/进度广播层不用重写。
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { DIFFICULTIES, THEMES, PACKS, PLAYER_COLORS, QUICK_PHRASES } from './data.js';

export const MAX_PLAYERS = 6;
export const COUNTDOWN_MS = 3000;
export const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
export const FINISHED_TTL_MS = 30 * 60 * 1000;

const randHex = (bytes = 16) => randomBytes(bytes).toString('hex');
const sha256 = (text) => createHash('sha256').update(String(text)).digest('hex');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(arr, rnd) {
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
  return clean || `游客${randomInt(100, 1000)}`;
}

export class Room {
  constructor(code, body = {}) {
    this.code = code;
    this.phase = 'lobby'; // lobby | racing | finished
    this.settings = {
      theme: THEMES[body.theme] ? body.theme : 'red-mansion',
      difficulty: DIFFICULTIES[body.difficulty] ? body.difficulty : 'normal',
      pack: PACKS[body.pack] ? body.pack : 'english',
    };
    this.hostId = null;
    this.players = new Map(); // id -> player
    this.tokens = new Map(); // sha256(token) -> playerId
    this.runs = new Map(); // playerId -> run
    this.sockets = new Set(); // ws objects with .playerId
    this.feedLog = [];
    this.seed = null;
    this.startsAt = null;
    this.createdAt = Date.now();
    this.lastActivity = Date.now();
    const host = this.addPlayer(body.nickname);
    this.hostId = host.player.id;
    host.player.ready = true;
    this.hostCredentials = { playerId: host.player.id, token: host.token };
  }

  effectivePhase() {
    if (this.phase === 'racing' && this.startsAt && Date.now() < this.startsAt) return 'countdown';
    return this.phase;
  }
  touch() { this.lastActivity = Date.now(); }
  expired(now = Date.now()) {
    const ttl = this.phase === 'finished' ? FINISHED_TTL_MS : ROOM_TTL_MS;
    return now - this.lastActivity >= ttl;
  }

  addPlayer(nickname) {
    const id = randHex(6);
    const token = randHex(24);
    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = PLAYER_COLORS.find((c) => !used.has(c))
      || PLAYER_COLORS[this.players.size % PLAYER_COLORS.length];
    const player = {
      id, nickname: sanitizeNickname(nickname), color, ready: false,
      connected: false, left: false, joinedAt: Date.now(),
      answerCooldownUntil: 0, lastPhraseAt: 0,
    };
    this.players.set(id, player);
    this.tokens.set(sha256(token), id);
    return { player, token };
  }

  // 返回 { status, body }
  join(body = {}) {
    if (body.token) {
      const pid = this.tokens.get(sha256(body.token));
      const player = pid && this.players.get(pid);
      if (player) {
        player.left = false;
        this.touch();
        return { status: 200, body: { code: this.code, playerId: pid, token: body.token, reconnected: true } };
      }
      return { status: 401, body: { error: '身份已失效，请重新加入' } };
    }
    if (this.phase !== 'lobby') {
      return { status: 403, body: { error: '比赛已经开始，不能中途加入（已在房间的玩家可刷新重连）' } };
    }
    if (this.players.size >= MAX_PLAYERS) {
      return { status: 403, body: { error: `房间已满（最多 ${MAX_PLAYERS} 人）` } };
    }
    const { player, token } = this.addPlayer(body.nickname);
    this.feed(player.id, `${player.nickname} 加入了房间`, 'system');
    this.touch();
    this.broadcast();
    return { status: 200, body: { code: this.code, playerId: player.id, token } };
  }

  attach(ws) { this.sockets.add(ws); }
  detach(ws) {
    this.sockets.delete(ws);
    const player = ws.playerId && this.players.get(ws.playerId);
    if (!player) return;
    const still = [...this.sockets].some((s) => s.playerId === player.id && s.readyState === 1);
    if (still) return;
    player.connected = false;
    if (!player.left) this.feed(player.id, `${player.nickname} 暂时离线了`, 'system');
    if (this.hostId === player.id) {
      const next = [...this.players.values()]
        .filter((p) => p.connected && !p.left)
        .sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) {
        this.hostId = next.id;
        next.ready = true;
        this.feed(next.id, `房主离线，${next.nickname} 成为新房主`, 'system');
      }
    }
    this.touch();
    this.broadcast();
  }

  handleMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 4096) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'auth') {
      const pid = this.tokens.get(sha256(msg.token || ''));
      const player = pid && this.players.get(pid);
      if (!player) {
        this.send(ws, { type: 'error', message: '身份验证失败' });
        try { ws.close(4001, 'bad token'); } catch {}
        return;
      }
      ws.playerId = pid;
      const was = player.connected;
      player.connected = true;
      player.left = false;
      if (!was && this.phase !== 'lobby') this.feed(pid, `${player.nickname} 回到了比赛`, 'system');
      this.touch();
      this.send(ws, { type: 'welcome', playerId: pid });
      this.broadcast();
      return;
    }
    const player = ws.playerId && this.players.get(ws.playerId);
    if (!player) return this.send(ws, { type: 'error', message: '请先验证身份' });
    const result = this.handleAction(player, msg) || {};
    if (result.error) return this.send(ws, { type: 'error', message: result.error });
    this.touch();
    this.broadcast();
    if (result.notice) this.send(ws, { type: 'notice', message: result.notice });
  }

  feed(playerId, text, kind = 'action') {
    this.feedLog.push({ at: Date.now(), playerId, text, kind });
    if (this.feedLog.length > 80) this.feedLog = this.feedLog.slice(-80);
  }

  // 同一种子生成完全相同的 run（同题、同选项顺序、同密码、同热点分配）
  newRun(seed) {
    const { theme: themeId, difficulty: diffId, pack: packId } = this.settings;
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
        correct: options.findIndex((o) => o.correct), // 只存服务器，绝不下发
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
      passwordAttempts: 0, lockCooldownUntil: 0, finishedAt: null,
      contributions: { clues: 0, answers: 0, items: 0, explores: 0 },
    };
  }

  startRace() {
    this.seed = randomInt(0, 2 ** 31);
    this.startsAt = Date.now() + COUNTDOWN_MS;
    this.phase = 'racing';
    this.runs = new Map();
    for (const p of this.players.values()) {
      this.runs.set(p.id, this.newRun(this.seed));
      p.ready = true;
    }
    clearTimeout(this.countdownTimer);
    this.countdownTimer = setTimeout(() => this.broadcast(), COUNTDOWN_MS + 50);
    this.countdownTimer.unref?.();
  }

  handleAction(player, msg) {
    const isHost = this.hostId === player.id;
    const run = this.runs.get(player.id);
    const diff = DIFFICULTIES[this.settings.difficulty];
    const racing = () => {
      if (this.phase !== 'racing' || !run) return { error: '比赛未开始' };
      if (Date.now() < this.startsAt) return { error: '倒计时中，马上开始' };
      if (run.finishedAt) return { error: '你已经逃出啦，等其他人完成' };
      return null;
    };
    switch (msg.type) {
      case 'ready': {
        if (this.phase !== 'lobby') return { error: '比赛已开始' };
        player.ready = !!msg.ready;
        return null;
      }
      case 'kick': {
        if (!isHost || this.phase !== 'lobby') return { error: '只有房主能在大厅移出玩家' };
        const target = this.players.get(msg.playerId);
        if (!target || target.id === player.id) return { error: '玩家不存在' };
        this.removePlayer(target);
        this.feed(player.id, `${target.nickname} 被房主移出了房间`, 'system');
        return null;
      }
      case 'start': {
        if (!isHost) return { error: '只有房主能开始比赛' };
        if (this.phase !== 'lobby') return { error: '比赛已经开始' };
        const players = [...this.players.values()];
        if (players.length < 2) return { error: '至少 2 位玩家才能开始，把邀请链接发给朋友吧' };
        if (!players.every((p) => p.ready)) return { error: '还有玩家没准备好' };
        this.startRace();
        this.feed(player.id, '比赛开始倒计时！各闯各的，右上角看实时排名', 'system');
        return null;
      }
      case 'restart': {
        if (!isHost) return { error: '只有房主能再来一局' };
        if (this.phase !== 'racing' && this.phase !== 'finished') return { error: '现在不能重开' };
        this.startRace();
        this.feed(player.id, '房主开启了新的一局，题目和密码都换新了', 'system');
        return null;
      }
      case 'move': {
        const bad = racing(); if (bad) return bad;
        const idx = Number(msg.roomIdx);
        if (!Number.isInteger(idx) || idx < 0 || idx >= run.rooms.length) return { error: '房间不存在' };
        run.currentRoomIdx = idx; // 只移动自己的视角，不影响别人；进度窗口会更新所在房间
        return null;
      }
      case 'explore': {
        const bad = racing(); if (bad) return bad;
        const room = run.rooms[run.currentRoomIdx];
        const spot = room.hotspots.find((h) => h.id === msg.hotspotId);
        if (!spot) return { error: '这个热点不在你当前房间' };
        if (spot.discovered) return { error: '这里你已经探索过了' };
        if (spot.kind === 'mechanism' && run.activeMechanismId) return { error: '先解开你当前机关，再探索新的' };
        spot.discovered = true;
        run.contributions.explores++;
        if (spot.kind === 'clue') {
          spot.resultText = `${spot.baseText} 你找到一张字条：密码第 ${spot.cluePos} 位是 ${spot.clueDigit}。`;
          run.clues.push({ digit: spot.clueDigit, pos: spot.cluePos, source: `${room.name} · ${spot.label}`, at: Date.now() });
          run.contributions.clues++;
          run.score += Math.round(30 * diff.scoreMul);
          this.feed(player.id, `${player.nickname} 找到一条数字线索（${run.clues.length}/${diff.passwordDigits}）`, 'clue');
        } else if (spot.kind === 'item') {
          spot.resultText = `${spot.baseText} 你在旁边发现了「${spot.item}」，收进背包。`;
          run.inventory.push({ name: spot.item, at: Date.now() });
          run.contributions.items++;
          run.score += Math.round(20 * diff.scoreMul);
        } else if (spot.kind === 'mechanism') {
          const mech = run.mechanisms.find((m) => m.hotspotId === spot.id);
          run.activeMechanismId = mech.id;
          spot.resultText = `${spot.baseText} 机关被触发了——答对这道知识题才能继续！`;
        } else {
          spot.resultText = spot.baseText;
          run.score += Math.round(5 * diff.scoreMul);
        }
        return null;
      }
      case 'answer': {
        const bad = racing(); if (bad) return bad;
        const mech = run.mechanisms.find((m) => m.id === run.activeMechanismId);
        if (!mech || mech.id !== msg.mechanismId) return { error: '这道机关题已经不在了' };
        if (Date.now() < player.answerCooldownUntil) return { error: '答错冷却中，稍等几秒' };
        const choice = Number(msg.choice);
        if (!Number.isInteger(choice) || choice < 0 || choice >= mech.options.length) return { error: '选项无效' };
        if (choice === mech.correct) {
          mech.solved = true;
          run.activeMechanismId = null;
          const spot = run.rooms[mech.roomIdx].hotspots.find((h) => h.id === mech.hotspotId);
          if (spot) spot.done = true;
          run.contributions.answers++;
          run.score += Math.round(100 * diff.scoreMul);
          const solved = run.mechanisms.filter((m) => m.solved).length;
          this.feed(player.id, `${player.nickname} 解开一个机关（${solved}/${run.mechanisms.length}）`, 'answer');
          return { notice: `答对了！${mech.explain}` };
        }
        mech.attempts++;
        player.answerCooldownUntil = Date.now() + 3000;
        run.score -= 10;
        return { notice: '答错了，-10 分，冷却 3 秒再试' };
      }
      case 'password': {
        const bad = racing(); if (bad) return bad;
        if (!run.mechanisms.every((m) => m.solved)) return { error: '先解开你的全部机关，门锁才会响应' };
        if (Date.now() < run.lockCooldownUntil) return { error: '你的门锁冷却中，稍后再试' };
        const attempt = String(msg.code || '').replace(/\D/g, '');
        if (attempt.length !== run.password.length) return { error: `密码是 ${run.password.length} 位数字` };
        if (attempt === run.password) {
          run.finishedAt = Date.now();
          const elapsed = Math.max(0, Math.round((run.finishedAt - this.startsAt) / 1000));
          run.score += Math.round(200 * diff.scoreMul) + Math.max(0, Math.round((900 - elapsed) / 3));
          this.feed(player.id, `🏁 ${player.nickname} 逃出成功！用时 ${Math.floor(elapsed / 60)}分${elapsed % 60}秒`, 'finish');
          this.maybeFinish();
          return { notice: '密码正确，你逃出来了！' };
        }
        run.passwordAttempts++;
        run.score -= 20;
        if (run.passwordAttempts >= 5) {
          run.passwordAttempts = 0;
          run.lockCooldownUntil = Date.now() + 30000;
          return { notice: '密码输错，你的门锁锁定 30 秒' };
        }
        return { notice: `密码输错，-20 分（连续错 ${run.passwordAttempts}/5 将锁定）` };
      }
      case 'hint': {
        const bad = racing(); if (bad) return bad;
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
      case 'phrase': {
        const now = Date.now();
        if (now - player.lastPhraseAt < 1000) return { error: '发太快啦' };
        const idx = Number(msg.index);
        if (!Number.isInteger(idx) || idx < 0 || idx >= QUICK_PHRASES.length) return { error: '短语无效' };
        player.lastPhraseAt = now;
        this.feed(player.id, `${player.nickname}：${QUICK_PHRASES[idx]}`, 'phrase');
        return null;
      }
      case 'leave': {
        if (this.phase === 'lobby') {
          const nick = player.nickname;
          this.removePlayer(player);
          if (this.hostId === player.id) {
            const next = [...this.players.values()].sort((a, b) => a.joinedAt - b.joinedAt)[0];
            this.hostId = next ? next.id : null;
            if (next) next.ready = true;
          }
          this.feed(player.id, `${nick} 离开了房间`, 'system');
        } else {
          player.connected = false;
          player.left = true;
          this.feed(player.id, `${player.nickname} 退出了比赛`, 'system');
          this.maybeFinish();
        }
        return null;
      }
      default:
        return { error: '未知操作' };
    }
  }

  removePlayer(player) {
    this.players.delete(player.id);
    this.runs.delete(player.id);
    for (const [hash, pid] of this.tokens) if (pid === player.id) this.tokens.delete(hash);
    for (const ws of this.sockets) {
      if (ws.playerId === player.id) { try { ws.close(4002, 'removed'); } catch {} }
    }
  }

  maybeFinish() {
    const everyone = [...this.players.values()].filter((p) => !p.left);
    if (everyone.length && everyone.every((p) => this.runs.get(p.id)?.finishedAt)) {
      this.phase = 'finished';
    }
  }

  // 全员进度（右上角窗口）：只含摘要，不含任何人的题目/密码/线索数字
  progressBoard() {
    const diff = DIFFICULTIES[this.settings.difficulty];
    const now = Date.now();
    const entries = [...this.players.values()].map((p) => {
      const run = this.runs.get(p.id);
      const finished = !!run?.finishedAt;
      return {
        playerId: p.id, nickname: p.nickname, color: p.color,
        connected: p.connected, left: p.left, ready: p.ready, isHost: p.id === this.hostId,
        roomName: run ? run.rooms[run.currentRoomIdx].name : null,
        roomIdx: run ? run.currentRoomIdx : null,
        mechSolved: run ? run.mechanisms.filter((m) => m.solved).length : 0,
        mechTotal: diff.mechanisms,
        cluesFound: run ? run.clues.length : 0,
        cluesTotal: diff.passwordDigits,
        score: run ? run.score : 0,
        finished,
        elapsedSec: run && this.startsAt
          ? Math.max(0, Math.round(((run.finishedAt || now) - this.startsAt) / 1000))
          : null,
        finishTimeSec: finished ? Math.max(0, Math.round((run.finishedAt - this.startsAt) / 1000)) : null,
        contributions: run ? run.contributions : { clues: 0, answers: 0, items: 0, explores: 0 },
        joinedAt: p.joinedAt,
      };
    });
    entries.sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return a.finishTimeSec - b.finishTimeSec;
      return b.mechSolved - a.mechSolved || b.cluesFound - a.cluesFound
        || b.score - a.score || a.joinedAt - b.joinedAt;
    });
    entries.forEach((e, i) => { e.rank = i + 1; delete e.joinedAt; });
    return entries;
  }

  // 个性化状态：公共信息 + 进度榜 + 自己的 run（别人的 run 细节绝不下发）
  publicState(forPlayerId) {
    const diff = DIFFICULTIES[this.settings.difficulty];
    const theme = THEMES[this.settings.theme];
    const run = this.runs.get(forPlayerId);
    const base = {
      code: this.code, phase: this.effectivePhase(), hostId: this.hostId,
      serverTime: Date.now(), startsAt: this.startsAt,
      settings: {
        theme: this.settings.theme, themeName: theme.name, themeEmoji: theme.emoji, intro: theme.intro,
        difficulty: this.settings.difficulty, difficultyName: diff.name,
        pack: this.settings.pack, packName: PACKS[this.settings.pack].name,
        mechanismsTotal: diff.mechanisms, passwordDigits: diff.passwordDigits,
        timeLimitSec: diff.timeLimitSec,
      },
      progress: this.progressBoard(),
      phrases: QUICK_PHRASES,
      feed: this.feedLog,
      run: null,
    };
    if (!run || this.phase === 'lobby') return base;
    return {
      ...base,
      run: {
        currentRoomIdx: run.currentRoomIdx, score: run.score, hintsLeft: run.hintsLeft,
        finishedAt: run.finishedAt,
        finishTimeSec: run.finishedAt ? Math.max(0, Math.round((run.finishedAt - this.startsAt) / 1000)) : null,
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
      },
    };
  }

  send(ws, obj) { try { ws.send(JSON.stringify(obj)); } catch {} }
  broadcast() {
    for (const ws of this.sockets) {
      if (ws.playerId && this.players.has(ws.playerId) && ws.readyState === 1) {
        this.send(ws, { type: 'state', state: this.publicState(ws.playerId) });
      }
    }
  }
  closeAll() {
    for (const ws of this.sockets) { try { ws.close(4000, 'room expired'); } catch {} }
    this.sockets.clear();
  }
}
