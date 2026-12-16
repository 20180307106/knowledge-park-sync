import { THEMES, DIFFICULTIES, PACKS, makeId, makeRoomCode, sanitizeNickname, encodeRoomConfig, decodeRoomConfig } from './game.js';
import { RoomClient, SupabaseTransport, FakeBus } from './sync.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, isConfigured } from './config.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmtTime = (sec) => sec == null ? '--:--'
  : `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

const picked = { theme: 'red-mansion', difficulty: 'normal', pack: 'english' };
let session = null; // { code, playerId, nickname, joinedAt, config, demo }
try { session = JSON.parse(localStorage.getItem('kps-session') || 'null'); } catch {}
let client = null;
let state = null;
let demoBus = null;
let demoPeer = null;
let demoTimer = null;
let selectedSpotId = null;
let lastFeedAt = 0;
let prevProgress = new Map();
let toastTimer = null;
let waitingTimer = null;

function toast(text, ms = 3200) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}
async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(okMsg); } catch { toast('复制失败，请长按手动复制'); }
    ta.remove();
  }
}
function saveSession() {
  if (session) {
    const saved = { ...session };
    if (client) {
      saved.config = client.config;
      saved.phase = client.phase;
      saved.startsAt = client.startsAt;
      saved.run = client.run;
    }
    try { localStorage.setItem('kps-session', JSON.stringify(saved)); } catch {}
  } else localStorage.removeItem('kps-session');
}
function inviteUrl() {
  const cfg = client?.config || session.config;
  return `${location.origin}${location.pathname}?room=${session.code}&c=${encodeRoomConfig(cfg)}`;
}

/* ---------- 落地页 ---------- */
function loadMeta() {
  $('theme-picker').innerHTML = Object.values(THEMES).map((t) => `
    <button type="button" class="theme-card ${t.id === picked.theme ? 'selected' : ''}" data-theme="${t.id}">
      <img src="${esc(t.rooms[0].image)}" alt="${esc(t.name)}"><span>${t.emoji} ${esc(t.name)}</span>
    </button>`).join('');
  $('difficulty-picker').innerHTML = Object.values(DIFFICULTIES).map((d) => `
    <button type="button" class="pill ${d.id === picked.difficulty ? 'selected' : ''}" data-diff="${d.id}">
      ${esc(d.name)}<small>${d.mechanisms} 机关 · ${d.passwordDigits} 位密码</small>
    </button>`).join('');
  $('pack-picker').innerHTML = Object.values(PACKS).map((p) => `
    <button type="button" class="pill ${p.id === picked.pack ? 'selected' : ''}" data-pack="${p.id}">
      ${p.emoji} ${esc(p.name)}
    </button>`).join('');
  const bind = (attr, key) => document.querySelectorAll(`[data-${attr}]`).forEach((b) => b.onclick = () => {
    picked[key] = b.dataset[attr];
    document.querySelectorAll(`[data-${attr}]`).forEach((x) => x.classList.toggle('selected', x === b));
  });
  bind('theme', 'theme'); bind('diff', 'difficulty'); bind('pack', 'pack');
}

function requireConfigured() {
  if (isConfigured()) return true;
  $('setup-box').classList.remove('hidden');
  $('setup-box').scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast('联机服务还没配置好，先看页面上的说明，或点「本地演示」预览');
  return false;
}

async function createRoom(demo = false) {
  if (!demo && !requireConfigured()) return;
  const nickname = sanitizeNickname($('create-nickname').value);
  const me = { id: makeId(), nickname, joinedAt: Date.now() };
  const config = {
    settings: { ...picked },
    seed: Math.floor(Math.random() * 2 ** 31),
    hostId: me.id,
    createdAt: Date.now(),
  };
  session = { code: makeRoomCode(), playerId: me.id, nickname, joinedAt: me.joinedAt, config, demo };
  saveSession();
  await enterRoom({ isCreator: true });
  toast(demo ? '演示房间开好了，模拟玩家马上进来' : '房间创建好了，把邀请链接发给朋友吧！');
}

async function joinRoom(code, nickname, configFromLink, demo = false) {
  if (!demo && !requireConfigured()) return;
  const same = session && session.code === code && !demo;
  const me = same
    ? { id: session.playerId, nickname: session.nickname, joinedAt: session.joinedAt }
    : { id: makeId(), nickname: sanitizeNickname(nickname), joinedAt: Date.now() };
  session = {
    code, playerId: me.id, nickname: me.nickname, joinedAt: me.joinedAt,
    config: configFromLink || (same ? session.config : null), demo,
    phase: same ? session.phase : undefined,
    startsAt: same ? session.startsAt : undefined,
    run: same ? session.run : undefined,
  };
  saveSession();
  await enterRoom({ isCreator: false });
}

async function enterRoom({ isCreator }) {
  $('view-landing').classList.add('hidden');
  $('view-room').classList.remove('hidden');
  $('conn-status').classList.remove('hidden');
  $('room-code').textContent = session.code;
  if (session.config) history.replaceState(null, '', `?room=${session.code}&c=${encodeRoomConfig(session.config)}`);
  else history.replaceState(null, '', `?room=${session.code}`);

  let transport;
  if (session.demo) {
    demoBus = new FakeBus();
    transport = demoBus.transport();
    setConn(true, '本地演示');
  } else {
    if (!window.supabase?.createClient) {
      toast('实时服务脚本加载失败，请检查网络后刷新');
      setConn(false, '未连接');
      return;
    }
    const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    transport = new SupabaseTransport(sb, session.code);
    transport.onStatus((s) => {
      if (s === 'SUBSCRIBED') setConn(true, '已连接');
      else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') setConn(false, '重连中…');
    });
  }
  client = new RoomClient({
    transport,
    code: session.code,
    me: { id: session.playerId, nickname: session.nickname, joinedAt: session.joinedAt },
    config: session.config,
    isCreator,
    savedRun: session.run || null,
    savedPhase: session.phase,
    savedStartsAt: session.startsAt,
    onChange: (s) => { state = s; saveSession(); render(); },
    onToast: (text, ms) => toast(text, ms),
    onKicked: () => {
      toast('你被房主移出了房间');
      session = null; saveSession();
      setTimeout(() => { location.href = location.pathname; }, 1200);
    },
  });
  try {
    await client.join();
  } catch (e) {
    toast(e.message);
    setConn(false, '未连接');
    return;
  }
  if (session.demo) startDemoPeer();
  // 只输房间码加入、又一直拿不到配置：多半房间不存在/已过期/房主不在线
  clearTimeout(waitingTimer);
  if (!client.config) {
    $('room-meta').textContent = '正在找这个房间…';
    waitingTimer = setTimeout(() => {
      if (client && !client.config) {
        toast('没找到这个房间：可能房间码不对、房间已过期（2 小时），或房主已经离开。让朋友重新发邀请链接试试', 5200);
        $('room-meta').textContent = '没找到这个房间，请核对房间码，或让房主重新发邀请链接';
      }
    }, 4500);
  }
  if (client.expired()) toast('这个房间创建已超过 2 小时，可能已过期，建议房主重新开一局', 5200);
}

/* ---------- 本地演示：模拟第二位玩家 ---------- */
function startDemoPeer() {
  const peerMe = { id: makeId(), nickname: '小团（模拟）', joinedAt: Date.now() + 1 };
  demoPeer = new RoomClient({
    transport: demoBus.transport(), code: session.code, me: peerMe,
    config: session.config, isCreator: false,
    onChange: () => {}, onToast: () => {}, onKicked: () => {},
  });
  setTimeout(async () => {
    await demoPeer.join();
    setTimeout(() => demoPeer.setReady(true), 900);
    // 比赛开始后模拟玩家慢慢推进
    demoTimer = setInterval(() => {
      if (!demoPeer || demoPeer.phase !== 'racing' || !demoPeer.run || demoPeer.run.finishedAt) return;
      if (Date.now() < demoPeer.startsAt) return;
      const run = demoPeer.run;
      if (run.activeMechanismId) {
        const mech = run.mechanisms.find((m) => m.id === run.activeMechanismId);
        demoPeer.act({ type: 'answer', mechanismId: mech.id, choice: mech.correct });
        return;
      }
      const next = run.rooms.flatMap((r, ri) => r.hotspots.map((h) => ({ h, ri })))
        .find(({ h }) => !h.discovered);
      if (next) {
        if (run.currentRoomIdx !== next.ri) demoPeer.act({ type: 'move', roomIdx: next.ri });
        demoPeer.act({ type: 'explore', hotspotId: next.h.id });
        return;
      }
      const byPos = new Map(run.clues.map((c) => [c.pos, c.digit]));
      const code = Array.from({ length: run.password.length }, (_, i) => byPos.get(i + 1) || '0').join('');
      demoPeer.act({ type: 'password', code });
    }, 2600);
  }, 700);
}

function setConn(on, text) {
  const el = $('conn-status');
  el.classList.toggle('on', on);
  el.classList.toggle('off', !on);
  $('conn-text').textContent = text;
}
const me = () => state?.progress.find((p) => p.playerId === session.playerId);
const isHost = () => state && state.hostId === session.playerId;
function act(action) {
  const result = client.act(action);
  if (result.error) toast(result.error);
  else if (result.notice) toast(result.notice, 4200);
  saveSession();
}
/* ---------- 渲染 ---------- */
function render() {
  if (!state) return;
  const s = state.settings;
  $('room-meta').textContent =
    `${s.themeEmoji} ${s.themeName} · ${s.difficultyName} · ${s.packName}题包 · ${state.progress.length}/6 人`;
  const inLobby = state.phase === 'lobby';
  $('lobby-panel').classList.toggle('hidden', !inLobby);
  $('game-panel').classList.toggle('hidden', inLobby);
  $('progress-window').classList.toggle('hidden', inLobby);
  if (inLobby) renderLobby();
  else renderGame();
  renderProgress();
  renderFeed();
  renderCountdown();
}

function renderLobby() {
  $('lobby-intro').textContent = state.settings.intro;
  $('lobby-players').innerHTML = state.progress.map((p) => `
    <div class="player-card">
      <div class="avatar" style="background:${p.color}">${esc(p.nickname.slice(0, 1))}</div>
      <div class="nick">${esc(p.nickname)}${p.playerId === session.playerId ? '（我）' : ''}</div>
      <div class="badges">
        ${p.isHost ? '<span class="badge host">房主</span>' : ''}
        <span class="badge ${p.ready ? 'ready' : ''}">${p.ready ? '已准备' : '未准备'}</span>
        ${p.connected ? '' : '<span class="badge offline">离线</span>'}
      </div>
      ${isHost() && p.playerId !== session.playerId
        ? `<button class="btn small ghost" data-kick="${p.playerId}" style="margin-top:8px">移出</button>` : ''}
    </div>`).join('');
  document.querySelectorAll('[data-kick]').forEach((b) => b.onclick = () => {
    if (confirm('确定把这位玩家移出房间吗？')) client.kick(b.dataset.kick);
  });
  const mine = me();
  const readyBtn = $('ready-btn');
  readyBtn.textContent = mine?.ready ? '✅ 已准备（点此取消）' : '我准备好了';
  readyBtn.classList.toggle('ready-on', !!mine?.ready);
  const startBtn = $('start-btn');
  startBtn.classList.toggle('hidden', !isHost());
  const allReady = state.progress.every((p) => p.ready);
  startBtn.disabled = !(state.progress.length >= 2 && allReady);
  $('lobby-hint').textContent = isHost()
    ? (state.progress.length < 2
      ? '把邀请链接发给朋友，至少 2 人才能开始。'
      : allReady ? '全员准备好了，点开始游戏！' : '等所有人都准备好就能开始。')
    : '房主开始后大家倒计时同时出发，各闯各的，右上角看实时排名。';
}

function renderGame() {
  const run = state.run;
  if (!run) return;
  const room = run.rooms[run.currentRoomIdx];
  $('scene-name').textContent = `${state.settings.themeEmoji} ${room.name}`;
  $('team-score').textContent = `⭐ ${run.score} 分`;
  $('room-tabs').innerHTML = run.rooms.map((r, i) => {
    const doneCount = r.hotspots.filter((h) => h.discovered).length;
    return `<button class="room-tab ${i === run.currentRoomIdx ? 'current' : ''}" data-room="${i}">
      ${esc(r.name)} <span class="done-dot">${doneCount}/${r.hotspots.length}</span></button>`;
  }).join('');
  document.querySelectorAll('[data-room]').forEach((b) => b.onclick = () => {
    selectedSpotId = null;
    act({ type: 'move', roomIdx: Number(b.dataset.room) });
  });
  const img = $('scene-img');
  if (!img.src.endsWith(room.image)) img.src = room.image;
  $('hotspots').innerHTML = room.hotspots.map((h) => `
    <button class="hotspot ${h.discovered ? 'discovered' : ''}" data-spot="${h.id}"
      style="left:${h.x}%;top:${h.y}%;transform:translate(${h.x > 72 ? '-88%' : h.x < 28 ? '-12%' : '-50%'},-50%)">
      <span class="pin"><span class="pulse"></span>${h.done ? '✅ ' : ''}${esc(h.label)}</span>
    </button>`).join('');
  document.querySelectorAll('[data-spot]').forEach((b) => b.onclick = () => {
    selectedSpotId = b.dataset.spot;
    const spot = room.hotspots.find((h) => h.id === selectedSpotId);
    if (spot && !spot.discovered) act({ type: 'explore', hotspotId: selectedSpotId });
    else renderSpotDetail();
  });
  $('scene-desc').textContent = room.desc;
  renderSpotDetail();
  renderQuestion();
  renderSide();
  renderFinish();
  updateTimer();
}

function renderSpotDetail() {
  const run = state.run;
  const room = run.rooms[run.currentRoomIdx];
  const spot = room.hotspots.find((h) => h.id === selectedSpotId && h.discovered)
    || [...room.hotspots].reverse().find((h) => h.discovered);
  const el = $('spot-detail');
  if (!spot) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = `<strong>${esc(spot.label)}</strong>：${esc(spot.resultText || '')}`;
}

function renderQuestion() {
  const run = state.run;
  const el = $('question-card');
  const mech = run.mechanisms.find((m) => m.id === run.activeMechanismId);
  if (!mech) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = `
    <div class="q-head"><strong>⚙️ 机关题</strong>
      <span class="hint">${state.settings.packName} · 已解 ${run.lock.mechanismsSolved}/${run.lock.mechanismsTotal}${mech.attempts ? ` · 已错 ${mech.attempts} 次` : ''}</span>
    </div>
    <p class="q-text">${esc(mech.q)}</p>
    <div class="options">${mech.options.map((o, i) =>
      `<button class="option" data-choice="${i}">${'ABCD'[i]}. ${esc(o)}</button>`).join('')}
    </div>`;
  el.querySelectorAll('[data-choice]').forEach((b) => b.onclick = () => {
    act({ type: 'answer', mechanismId: mech.id, choice: Number(b.dataset.choice) });
  });
}

function renderSide() {
  const run = state.run;
  $('game-players').innerHTML = state.progress.map((p) => `
    <div class="player-row ${p.playerId === session.playerId ? 'me' : ''}">
      <div class="avatar" style="background:${p.color}">${esc(p.nickname.slice(0, 1))}</div>
      <div class="who"><strong>${p.rank}. ${esc(p.nickname)}${p.finished ? ' 🏁' : ''}</strong>
      <span>${p.left ? '已退出' : p.connected ? esc(p.roomName || '') : '离线'} · 机关 ${p.mechSolved}/${p.mechTotal} · 线索 ${p.cluesFound}/${p.cluesTotal}</span></div>
      <div class="pts">${p.score}</div>
    </div>`).join('');
  const byPos = new Map(run.clues.map((c) => [c.pos, c]));
  const prevLockValue = $('lock-input')?.value || '';
  const lockHadFocus = document.activeElement?.id === 'lock-input';
  $('lock-box').innerHTML = `
    <div class="lock-slots">${Array.from({ length: run.lock.digits }, (_, i) => {
      const c = byPos.get(i + 1);
      return `<div class="lock-slot ${c ? 'found' : ''}"><b>${c ? esc(c.digit) : '?'}</b><span>第${i + 1}位</span></div>`;
    }).join('')}</div>
    <p class="hint">${run.lock.canOpen
      ? '机关全解开了，按线索本位序输入密码！'
      : `先解开全部机关（${run.lock.mechanismsSolved}/${run.lock.mechanismsTotal}），门锁才会响应。`}</p>
    <div class="lock-row">
      <input id="lock-input" inputmode="numeric" maxlength="${run.lock.digits}"
        placeholder="${'•'.repeat(run.lock.digits)}" ${run.finishedAt ? 'disabled' : ''}>
      <button id="lock-btn" class="btn primary" ${run.finishedAt ? 'disabled' : ''}>开锁</button>
    </div>`;
  const lockInput = $('lock-input');
  if (lockInput && prevLockValue) lockInput.value = prevLockValue;
  if (lockInput && lockHadFocus) lockInput.focus();
  const lockBtn = $('lock-btn');
  if (lockBtn) lockBtn.onclick = () => {
    const code = $('lock-input').value.replace(/\D/g, '');
    if (code.length !== run.lock.digits) return toast(`密码是 ${run.lock.digits} 位数字`);
    act({ type: 'password', code });
  };
  $('clue-box').innerHTML = run.clues.length
    ? [...run.clues].sort((a, b) => a.pos - b.pos).map((c) => `
      <div class="clue-item"><span class="clue-digit">${esc(c.digit)}</span>
      <span>第 ${c.pos} 位 · ${esc(c.source)}</span></div>`).join('')
    : '<p class="empty">还没找到数字线索，去点场景里的热点探索吧。</p>';
  $('inventory-box').innerHTML = run.inventory.length
    ? run.inventory.map((i) => `<div class="inv-item">🎒 ${esc(i.name)}</div>`).join('')
    : '<p class="empty">背包是空的。</p>';
  const hintBtn = $('hint-btn');
  hintBtn.textContent = `💡 提示（剩 ${run.hintsLeft >= 99 ? '∞' : run.hintsLeft} 次，-20 分）`;
  hintBtn.disabled = run.hintsLeft <= 0 || !!run.finishedAt;
  hintBtn.onclick = () => act({ type: 'hint' });
  $('phrase-row').innerHTML = state.phrases.map((p, i) =>
    `<button class="phrase" data-phrase="${i}">${esc(p)}</button>`).join('');
  document.querySelectorAll('[data-phrase]').forEach((b) => b.onclick = () =>
    client.phrase(Number(b.dataset.phrase)));
}

function renderFeed() {
  const el = $('feed');
  if (!el || !state) return;
  el.innerHTML = [...state.feed].reverse().map((f) =>
    `<div class="feed-item ${esc(f.kind)}">${esc(f.text)}</div>`).join('');
}

function renderFinish() {
  const run = state.run;
  const el = $('finish-card');
  const mine = me();
  if (!run.finishedAt && state.phase !== 'finished') { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = `
    <img src="assets/elephant-happy.webp" alt="绿团团">
    <h2>${run.finishedAt ? '🎉 你逃出来了！' : '比赛结束'}</h2>
    <div class="big-score">${run.score} 分</div>
    <p>你的用时 ${fmtTime(run.finishTimeSec)} · 第 ${mine?.rank ?? '-'} 名
    ${state.phase !== 'finished' ? '· 等其他人完成中…' : ''}</p>
    ${state.progress.map((p) => `
      <div class="rank-row">
        <div class="avatar" style="background:${p.color}">${esc(p.nickname.slice(0, 1))}</div>
        <div class="who"><strong>${p.rank}. ${esc(p.nickname)}${p.finished ? ' 🏁' : ''}</strong>
        <span>机关 ${p.mechSolved}/${p.mechTotal} · 线索 ${p.cluesFound}/${p.cluesTotal} · ${p.finished ? `用时 ${fmtTime(p.finishTimeSec)}` : '未逃出'}</span></div>
        <div class="pts"><strong>${p.score}</strong> 分</div>
      </div>`).join('')}
    ${isHost() ? '<button id="restart-btn" class="btn primary big">再来一局（新题新密码）</button>'
      : '<p class="hint">等房主开启下一局。</p>'}`;
  const rb = $('restart-btn');
  if (rb) rb.onclick = () => startRace(true);
}

/* ---------- 右上角进度同步窗口 ---------- */
function renderProgress() {
  const win = $('progress-window');
  if (state.phase === 'lobby') return;
  const mine = me();
  $('progress-summary').textContent = mine
    ? `我第 ${mine.rank} 名 · ${mine.mechSolved}/${mine.mechTotal} 机关`
    : '';
  $('progress-body').innerHTML = state.progress.map((p) => {
    const total = p.mechTotal + p.cluesTotal;
    const pct = total ? Math.round(((p.mechSolved + p.cluesFound) / total) * 100) : 0;
    const prev = prevProgress.get(p.playerId);
    const changed = prev && (prev.mechSolved !== p.mechSolved
      || prev.cluesFound !== p.cluesFound || prev.finished !== p.finished);
    return `
    <div class="prog-row ${p.playerId === session.playerId ? 'me' : ''} ${changed ? 'flash' : ''}">
      <div class="prog-rank">${p.rank}</div>
      <div class="prog-avatar" style="background:${p.color}">${esc(p.nickname.slice(0, 1))}
        <span class="online ${p.connected ? 'on' : ''}"></span></div>
      <div class="prog-who">
        <strong>${esc(p.nickname)}${p.isHost ? ' 👑' : ''}${p.finished ? ' 🏁' : ''}</strong>
        <span>${p.left ? '已退出' : p.connected ? esc(p.roomName || '大厅') : '离线'} · 机关 ${p.mechSolved}/${p.mechTotal} · 线索 ${p.cluesFound}/${p.cluesTotal}</span>
        <div class="prog-bar"><i style="width:${p.finished ? 100 : pct}%"></i></div>
      </div>
      <div class="prog-score">${p.score}<span>${fmtTime(p.elapsedSec)}</span></div>
    </div>`;
  }).join('');
  prevProgress = new Map(state.progress.map((p) => [p.playerId, p]));
  win.classList.remove('hidden');
}

function renderCountdown() {
  const el = $('countdown');
  if (state.phase === 'countdown' && state.startsAt) {
    el.classList.remove('hidden');
    $('countdown-num').textContent = Math.max(1, Math.ceil((state.startsAt - Date.now()) / 1000));
  } else {
    el.classList.add('hidden');
  }
}

function updateTimer() {
  if (!state || state.phase === 'lobby' || !state.startsAt) return;
  const run = state.run;
  const elapsed = Math.max(0, Math.floor(((run?.finishedAt || Date.now()) - state.startsAt) / 1000));
  const limit = state.settings.timeLimitSec;
  const el = $('timer');
  if (limit > 0 && !run?.finishedAt) {
    const left = limit - elapsed;
    el.textContent = left >= 0 ? `⏳ 剩余 ${fmtTime(left)}` : `⏱ 超时 ${fmtTime(-left)}`;
    el.classList.toggle('urgent', left < 60);
  } else {
    el.textContent = `⏱ ${fmtTime(elapsed)}`;
    el.classList.remove('urgent');
  }
  renderCountdown();
}
setInterval(updateTimer, 500);
setInterval(() => { if (state && state.phase !== 'lobby') renderProgress(); }, 5000);

function startRace(rematch) {
  const result = client.startRace(rematch);
  if (result.error) toast(result.error);
  saveSession();
}

/* ---------- 事件绑定 ---------- */
$('create-btn').onclick = () => createRoom(false);
$('demo-btn').onclick = () => createRoom(true);
$('join-btn').onclick = async () => {
  const code = $('join-code').value.trim().toUpperCase();
  const nickname = $('join-nickname').value.trim();
  if (!/^[A-Z0-9]{6}$/.test(code)) return toast('请输入 6 位房间码');
  $('join-btn').disabled = true;
  try {
    const params = new URLSearchParams(location.search);
    const cfg = params.get('room')?.toUpperCase() === code ? decodeRoomConfig(params.get('c') || '') : null;
    await joinRoom(code, nickname, cfg);
    toast('加入成功！');
  } catch (e) { toast(e.message); }
  $('join-btn').disabled = false;
};
$('copy-code').onclick = () => copyText(session.code, '房间码已复制');
$('copy-invite').onclick = () => copyText(
  session.demo ? '演示模式没有邀请链接，配置好联机服务后就能邀请朋友啦' : inviteUrl(),
  session.demo ? '演示模式' : '邀请链接已复制，发给朋友吧！');
$('ready-btn').onclick = () => client.setReady(!me()?.ready);
$('start-btn').onclick = () => startRace(false);
$('leave-btn').onclick = async () => {
  if (!confirm('确定离开这个房间吗？')) return;
  clearInterval(demoTimer);
  try { await client.leave(); } catch {}
  session = null; saveSession();
  setTimeout(() => { location.href = location.pathname; }, 300);
};
$('progress-toggle').onclick = () => {
  const win = $('progress-window');
  win.classList.toggle('collapsed');
  $('progress-toggle').setAttribute('aria-expanded', String(!win.classList.contains('collapsed')));
};
if (window.innerWidth < 640) $('progress-window').classList.add('collapsed');

/* ---------- 启动 ---------- */
(() => {
  loadMeta();
  if (!isConfigured()) $('setup-box').classList.remove('hidden');
  const params = new URLSearchParams(location.search);
  const inviteCode = (params.get('room') || '').toUpperCase();
  const cfgFromLink = decodeRoomConfig(params.get('c') || '');
  if (/^[A-Z0-9]{6}$/.test(inviteCode)) {
    $('join-code').value = inviteCode;
    if (session && session.code === inviteCode && !session.demo) {
      if (cfgFromLink && !session.config) session.config = cfgFromLink;
      enterRoom({ isCreator: session.config?.hostId === session.playerId });
      return;
    }
    $('join-nickname').focus();
    if (cfgFromLink) toast('朋友邀请你加入密室比赛，填个昵称就能进房间');
  }
  if (session && !session.demo) {
    $('resume-text').textContent = `你上次在房间 ${session.code}，要回去继续吗？`;
    $('resume-box').classList.remove('hidden');
    $('resume-btn').onclick = async () => {
      try { await joinRoom(session.code, session.nickname, session.config); }
      catch (e) {
        toast(e.message);
        session = null; saveSession();
        $('resume-box').classList.add('hidden');
      }
    };
    $('resume-clear').onclick = () => {
      session = null; saveSession();
      $('resume-box').classList.add('hidden');
    };
  }
})();
