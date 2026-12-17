// 房间同步层：Supabase Realtime 的 Broadcast + Presence（无数据库表、无服务器）。
// 一个房间码一个 channel：presence 管在场/准备，broadcast 管开始/进度/动态。
// 传输层可替换：SupabaseTransport（真联机）、FakeBus（测试与本地演示）。
import {
  MAX_PLAYERS, COUNTDOWN_MS, ROOM_TTL_MS, PLAYER_COLORS, QUICK_PHRASES,
  normalizeSettings, expandSettings, createRun, applyAction, progressOf,
  rankProgress, runView, sanitizeNickname,
} from './game.js';

const PROGRESS_THROTTLE_MS = 800;

// ---------- 传输：Supabase ----------
export class SupabaseTransport {
  constructor(client, code) {
    this.channel = client.channel(`kps-room-${code}`, {
      config: { broadcast: { self: false }, presence: { key: undefined } },
    });
    this.msgCb = null; this.presenceCb = null; this.statusCb = null;
    this.channel.on('broadcast', { event: 'msg' }, ({ payload }) => this.msgCb?.(payload));
    this.channel.on('presence', { event: 'sync' }, () => {
      const state = this.channel.presenceState();
      const list = Object.values(state).flat();
      this.presenceCb?.(list);
    });
  }
  connect(me) {
    return new Promise((resolve, reject) => {
      let settled = false;
      this.channel.subscribe(async (status) => {
        this.statusCb?.(status);
        if (status === 'SUBSCRIBED') {
          await this.channel.track(me);
          if (!settled) { settled = true; resolve(); }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (!settled) { settled = true; reject(new Error('连接实时服务失败，请检查网络后重试')); }
        }
      });
    });
  }
  async track(me) { try { await this.channel.track(me); } catch {} }
  send(payload) { this.channel.send({ type: 'broadcast', event: 'msg', payload }); }
  onMessage(cb) { this.msgCb = cb; }
  onPresence(cb) { this.presenceCb = cb; }
  onStatus(cb) { this.statusCb = cb; }
  async close() { try { await this.channel.untrack(); } catch {} try { this.channel.unsubscribe(); } catch {} }
}

// ---------- 传输：内存假总线（测试 + 本地演示模拟玩家） ----------
export class FakeBus {
  constructor() { this.peers = new Set(); }
  transport() {
    const bus = this;
    const t = {
      me: null, msgCb: null, presenceCb: null, statusCb: null,
      async connect(me) { t.me = me; bus.peers.add(t); bus.emitPresence(); t.statusCb?.('SUBSCRIBED'); },
      async track(me) { t.me = me; bus.emitPresence(); },
      send(payload) { for (const p of bus.peers) if (p !== t) queueMicrotask(() => p.msgCb?.(payload)); },
      onMessage(cb) { t.msgCb = cb; },
      onPresence(cb) { t.presenceCb = cb; },
      onStatus(cb) { t.statusCb = cb; },
      async close() { bus.peers.delete(t); bus.emitPresence(); },
    };
    return t;
  }
  emitPresence() {
    const list = [...this.peers].map((p) => p.me).filter(Boolean);
    for (const p of this.peers) queueMicrotask(() => p.presenceCb?.(list));
  }
}

// ---------- 房间客户端 ----------
export class RoomClient {
  // opts: { transport, code, me:{id,nickname,joinedAt}, config|null, isCreator,
  //         savedRun, savedPhase, onChange, onToast, onKicked }
  constructor(opts) {
    this.transport = opts.transport;
    this.code = opts.code;
    this.me = { ...opts.me, nickname: sanitizeNickname(opts.me.nickname) };
    this.config = opts.config || null; // { settings, seed, hostId, createdAt }
    this.isCreator = !!opts.isCreator;
    this.phase = opts.savedPhase || 'lobby'; // lobby | racing | finished
    this.startsAt = opts.savedStartsAt || null;
    this.seed = this.config?.seed ?? null;
    this.run = opts.savedRun || null;
    this.ready = this.isCreator;
    this.left = false;
    this.presence = new Map(); // id -> presence payload（在线玩家）
    this.known = new Map(); // id -> {id,nickname,joinedAt}（见过的所有玩家，含离线）
    this.progress = new Map(); // id -> 最新进度摘要
    this.feedLog = [];
    this.onChange = opts.onChange || (() => {});
    this.onToast = opts.onToast || (() => {});
    this.onKicked = opts.onKicked || (() => {});
    this.lastProgressSent = 0;
    this.progressTimer = null;
    this.lastPhraseAt = 0;
    this.stateRequestedAt = 0;
    this.known.set(this.me.id, { id: this.me.id, nickname: this.me.nickname, joinedAt: this.me.joinedAt });
  }

  get settings() { return this.config ? normalizeSettings(this.config.settings) : null; }
  get hostId() {
    const online = [...this.presence.values()];
    if (this.config?.hostId && this.presence.has(this.config.hostId)) return this.config.hostId;
    const pool = online.length ? online : [{ id: this.me.id, joinedAt: this.me.joinedAt }];
    return [...pool].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))[0].id;
  }
  get isHost() { return this.hostId === this.me.id; }
  expired(now = Date.now()) {
    return this.config?.createdAt ? now - this.config.createdAt > ROOM_TTL_MS : false;
  }

  presencePayload() {
    return {
      id: this.me.id, nickname: this.me.nickname, joinedAt: this.me.joinedAt,
      ready: this.ready, left: this.left,
    };
  }

  async join() {
    this.transport.onMessage((m) => this.handleMessage(m));
    this.transport.onPresence((list) => this.handlePresence(list));
    await this.transport.connect(this.presencePayload());
    this.presence.set(this.me.id, this.presencePayload());
    // 向在场玩家要一份完整状态（设置/阶段/进度/动态）；房主或任一玩家都会回复
    this.requestState();
    this.emit();
  }

  requestState() {
    this.stateRequestedAt = Date.now();
    this.send({ type: 'state-request', from: this.me.id });
  }

  send(payload) { this.transport.send({ ...payload, from: this.me.id, at: Date.now() }); }

  handlePresence(list) {
    const before = new Set(this.presence.keys());
    this.presence = new Map(list.map((p) => [p.id, p]));
    if (!this.presence.has(this.me.id)) this.presence.set(this.me.id, this.presencePayload());
    for (const p of list) {
      if (!this.known.has(p.id)) {
        this.known.set(p.id, { id: p.id, nickname: p.nickname, joinedAt: p.joinedAt });
        if (p.id !== this.me.id && this.phase === 'lobby') {
          this.addFeed(p.id, `${sanitizeNickname(p.nickname)} 加入了房间`, 'system');
        }
      } else {
        this.known.get(p.id).nickname = sanitizeNickname(p.nickname);
      }
    }
    for (const id of before) {
      if (!this.presence.has(id) && id !== this.me.id) {
        const nick = this.known.get(id)?.nickname || '玩家';
        this.addFeed(id, `${nick} 暂时离线了`, 'system');
      }
    }
    // 大厅满员保护（软限制：无服务器权威，只能提示后来者）
    if (this.phase === 'lobby' && this.presence.size > MAX_PLAYERS && !this.isCreator) {
      const sorted = [...this.presence.values()].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
      if (sorted.findIndex((p) => p.id === this.me.id) >= MAX_PLAYERS) {
        this.onToast(`房间已满（最多 ${MAX_PLAYERS} 人），请让房主重新开一局`);
      }
    }
    this.maybeFinish();
    this.emit();
  }

  addFeed(playerId, text, kind = 'action', at = Date.now()) {
    this.feedLog.push({ at, playerId, text, kind });
    if (this.feedLog.length > 80) this.feedLog = this.feedLog.slice(-80);
  }

  stateSnapshot() {
    return {
      config: this.config, phase: this.phase, startsAt: this.startsAt, seed: this.seed,
      progress: [...this.progress.values()],
      feed: this.feedLog.slice(-40),
      known: [...this.known.values()],
    };
  }

  handleMessage(msg) {
    if (!msg || msg.from === this.me.id) return;
    switch (msg.type) {
      case 'state-request': {
        // 只有掌握配置的玩家回复，避免多份冲突状态；优先房主
        if (this.config && (this.isHost || this.isCreator)) {
          this.send({ type: 'state', to: msg.from, ...this.stateSnapshot() });
          this.sendProgress(true);
        } else if (this.config) {
          // 非房主延迟回复，房主在场时其回复先到即可
          setTimeout(() => {
            if (this.config) this.send({ type: 'state', to: msg.from, ...this.stateSnapshot() });
          }, 600);
        }
        break;
      }
      case 'state': {
        if (msg.to && msg.to !== this.me.id) return;
        const hadConfig = !!this.config;
        if (!this.config && msg.config) this.config = msg.config;
        if (msg.phase && (this.phase === 'lobby' || msg.phase !== 'lobby')) {
          const wasLobby = this.phase === 'lobby';
          this.phase = msg.phase;
          this.startsAt = msg.startsAt ?? this.startsAt;
          if (msg.seed != null) this.seed = msg.seed;
          if (wasLobby && this.phase !== 'lobby' && !this.run && this.settings && this.seed != null) {
            this.run = createRun(this.settings, this.seed);
          }
        }
        for (const p of msg.progress || []) {
          const cur = this.progress.get(p.playerId);
          if (!cur || (p.at || 0) >= (cur.at || 0)) this.progress.set(p.playerId, p);
        }
        for (const k of msg.known || []) {
          if (!this.known.has(k.id)) this.known.set(k.id, k);
        }
        if (msg.feed?.length && this.feedLog.length < msg.feed.length) this.feedLog = msg.feed;
        if (!hadConfig && this.config) this.addFeed(this.me.id, '已同步房间设置', 'system');
        this.sendProgress(true);
        break;
      }
      case 'ready': {
        const p = this.presence.get(msg.from);
        if (p) p.ready = !!msg.ready;
        break;
      }
      case 'start': case 'rematch': {
        if (msg.config) this.config = msg.config;
        this.seed = msg.seed;
        this.startsAt = msg.startsAt;
        this.phase = 'racing';
        this.run = createRun(this.settings, this.seed);
        this.progress.clear();
        this.addFeed(msg.from, msg.type === 'start'
          ? '比赛开始倒计时！各闯各的，右上角看实时排名'
          : '房主开启了新的一局，题目和密码都换新了', 'system');
        this.sendProgress(true);
        break;
      }
      case 'progress': {
        if (msg.progress?.playerId) {
          const cur = this.progress.get(msg.progress.playerId);
          if (!cur || (msg.progress.at || 0) >= (cur.at || 0)) {
            this.progress.set(msg.progress.playerId, msg.progress);
          }
          if (!this.known.has(msg.progress.playerId)) {
            this.known.set(msg.progress.playerId, {
              id: msg.progress.playerId, nickname: msg.progress.nickname,
              joinedAt: msg.progress.joinedAt,
            });
          }
        }
        this.maybeFinish();
        break;
      }
      case 'activity': {
        this.addFeed(msg.from, String(msg.text || '').slice(0, 120), msg.kind || 'action', msg.at);
        if (['clue', 'answer', 'finish'].includes(msg.kind)) this.onToast(String(msg.text || ''), 2600);
        break;
      }
      case 'kick': {
        if (msg.targetId === this.me.id) this.onKicked();
        else {
          const nick = this.known.get(msg.targetId)?.nickname || '玩家';
          this.addFeed(msg.from, `${nick} 被房主移出了房间`, 'system');
          this.presence.delete(msg.targetId);
        }
        break;
      }
      case 'leave': {
        const nick = this.known.get(msg.from)?.nickname || '玩家';
        this.addFeed(msg.from, this.phase === 'lobby' ? `${nick} 离开了房间` : `${nick} 退出了比赛`, 'system');
        this.presence.delete(msg.from);
        const prog = this.progress.get(msg.from);
        if (prog) prog.left = true;
        this.maybeFinish();
        break;
      }
      default: break;
    }
    this.emit();
  }

  // ---------- 本地动作 ----------
  setReady(ready) {
    this.ready = !!ready;
    this.presence.set(this.me.id, this.presencePayload());
    this.transport.track(this.presencePayload());
    this.send({ type: 'ready', ready: this.ready });
    this.emit();
  }

  startRace(rematch = false) {
    if (!this.isHost) return { error: '只有房主能开始比赛' };
    if (!rematch) {
      if (this.phase !== 'lobby') return { error: '比赛已经开始' };
      const players = [...this.presence.values()];
      if (players.length < 2) return { error: '至少 2 位玩家才能开始，把邀请链接发给朋友吧' };
      if (!players.every((p) => p.ready)) return { error: '还有玩家没准备好' };
    }
    this.seed = Math.floor(Math.random() * 2 ** 31);
    if (this.config) this.config = { ...this.config, seed: this.seed, hostId: this.me.id };
    this.startsAt = Date.now() + COUNTDOWN_MS;
    this.phase = 'racing';
    this.run = createRun(this.settings, this.seed);
    this.progress.clear();
    this.addFeed(this.me.id, rematch
      ? '房主开启了新的一局，题目和密码都换新了'
      : '比赛开始倒计时！各闯各的，右上角看实时排名', 'system');
    this.send({
      type: rematch ? 'rematch' : 'start',
      seed: this.seed, startsAt: this.startsAt, config: this.config,
    });
    this.sendProgress(true);
    this.emit();
    return {};
  }

  act(action) {
    if (this.phase === 'lobby') return { error: '比赛未开始' };
    const result = applyAction(this.run, this.settings, action, {
      startsAt: this.startsAt, nickname: this.me.nickname,
    });
    if (result.error) return result;
    for (const f of result.feed || []) {
      this.addFeed(this.me.id, f.text, f.kind);
      this.send({ type: 'activity', text: f.text, kind: f.kind });
    }
    this.sendProgress(!!result.important);
    this.maybeFinish();
    this.emit();
    return result;
  }

  phrase(index) {
    const now = Date.now();
    if (now - this.lastPhraseAt < 1000) return { error: '发太快啦' };
    if (!Number.isInteger(index) || index < 0 || index >= QUICK_PHRASES.length) return { error: '短语无效' };
    this.lastPhraseAt = now;
    const text = `${this.me.nickname}：${QUICK_PHRASES[index]}`;
    this.addFeed(this.me.id, text, 'phrase');
    this.send({ type: 'activity', text, kind: 'phrase' });
    this.emit();
    return {};
  }

  kick(playerId) {
    if (!this.isHost || this.phase !== 'lobby') return { error: '只有房主能在大厅移出玩家' };
    this.send({ type: 'kick', targetId: playerId });
    const nick = this.known.get(playerId)?.nickname || '玩家';
    this.addFeed(this.me.id, `${nick} 被房主移出了房间`, 'system');
    this.presence.delete(playerId);
    this.emit();
    return {};
  }

  async leave() {
    this.send({ type: 'leave' });
    await this.transport.close();
  }

  sendProgress(immediate = false) {
    const doSend = () => {
      this.lastProgressSent = Date.now();
      const entry = this.myProgress();
      this.progress.set(this.me.id, entry);
      this.send({ type: 'progress', progress: entry });
    };
    const wait = PROGRESS_THROTTLE_MS - (Date.now() - this.lastProgressSent);
    if (immediate || wait <= 0) {
      clearTimeout(this.progressTimer);
      doSend();
    } else if (!this.progressTimer) {
      this.progressTimer = setTimeout(() => { this.progressTimer = null; doSend(); }, wait);
      this.progressTimer.unref?.();
    }
  }

  myProgress() {
    const entry = progressOf(
      { ...this.me, ready: this.ready, left: this.left, color: this.colorOf(this.me.id) },
      this.run, this.settings || {}, this.startsAt,
    );
    entry.at = Date.now();
    return entry;
  }

  // 颜色按加入顺序确定性分配，避免撞色
  colorOf(id) {
    const sorted = [...this.known.values()]
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0) || String(a.id).localeCompare(String(b.id)));
    const idx = sorted.findIndex((p) => p.id === id);
    return PLAYER_COLORS[(idx < 0 ? 0 : idx) % PLAYER_COLORS.length];
  }

  maybeFinish() {
    if (this.phase !== 'racing') return;
    const board = this.board();
    const active = board.filter((p) => !p.left);
    if (active.length && active.every((p) => p.finished)) {
      this.phase = 'finished';
    }
  }

  board() {
    // 合并：在线 presence + 已知玩家 + 各自最新进度；自己的进度以本地为准
    const ids = new Set([...this.known.keys(), ...this.presence.keys(), ...this.progress.keys()]);
    const entries = [...ids].map((id) => {
      const known = this.known.get(id) || { id, nickname: '玩家', joinedAt: 0 };
      const pres = this.presence.get(id);
      const prog = id === this.me.id ? this.myProgress() : this.progress.get(id);
      const base = prog || progressOf(
        { ...known, ready: !!pres?.ready, color: this.colorOf(id) },
        null, this.settings || {}, this.startsAt,
      );
      return {
        ...base,
        nickname: sanitizeNickname(pres?.nickname || known.nickname || base.nickname),
        color: this.colorOf(id),
        connected: this.presence.has(id),
        ready: id === this.me.id ? this.ready : !!(pres?.ready ?? base.ready),
        left: !!(base.left && !this.presence.has(id)),
        isHost: id === this.hostId,
        joinedAt: known.joinedAt || base.joinedAt || 0,
      };
    });
    // 大厅里离线又没进度的玩家不占位
    const visible = this.phase === 'lobby'
      ? entries.filter((e) => e.connected)
      : entries;
    return rankProgress(visible);
  }

  // 与旧版 UI 相同的 state 形状
  viewState() {
    if (!this.config) return null;
    const phase = this.phase === 'racing' && this.startsAt && Date.now() < this.startsAt
      ? 'countdown' : this.phase;
    return {
      code: this.code, phase, hostId: this.hostId,
      serverTime: Date.now(), startsAt: this.startsAt,
      settings: expandSettings(this.settings),
      progress: this.board(),
      phrases: QUICK_PHRASES,
      feed: this.feedLog,
      run: this.phase === 'lobby' ? null : runView(this.run, this.startsAt),
    };
  }

  emit() { this.onChange(this.viewState()); }
}
