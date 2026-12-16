'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmtTime = (sec) => sec == null ? '--:--'
  : `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

let meta = null;
const picked = { theme: 'red-mansion', difficulty: 'normal', pack: 'english' };
let session = null; // { code, playerId, token, nickname }
try { session = JSON.parse(localStorage.getItem('kps-session') || 'null'); } catch {}
let ws = null;
let state = null;
let serverOffset = 0;
let reconnectTimer = null;
let reconnectDelay = 1000;
let selectedSpotId = null;
let lastFeedAt = 0;
let prevProgress = new Map();
let toastTimer = null;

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
  if (session) localStorage.setItem('kps-session', JSON.stringify(session));
  else localStorage.removeItem('kps-session');
}
function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  else toast('连接断开了，正在重连…');
}

/* ---------- 落地页 ---------- */
async function loadMeta() {
  meta = await (await fetch('/api/meta')).json();
  $('theme-picker').innerHTML = meta.themes.map((t) => `
    <button type="button" class="theme-card ${t.id === picked.theme ? 'selected' : ''}" data-theme="${t.id}">
      <img src="${esc(t.image)}" alt="${esc(t.name)}"><span>${t.emoji} ${esc(t.name)}</span>
    </button>`).join('');
  $('difficulty-picker').innerHTML = meta.difficulties.map((d) => `
    <button type="button" class="pill ${d.id === picked.difficulty ? 'selected' : ''}" data-diff="${d.id}">
      ${esc(d.name)}<small>${d.mechanisms} 机关 · ${d.passwordDigits} 位密码</small>
    </button>`).join('');
  $('pack-picker').innerHTML = meta.packs.map((p) => `
    <button type="button" class="pill ${p.id === picked.pack ? 'selected' : ''}" data-pack="${p.id}">
      ${p.emoji} ${esc(p.name)}
    </button>`).join('');
  document.querySelectorAll('[data-theme]').forEach((b) => b.onclick = () => {
    picked.theme = b.dataset.theme;
    document.querySelectorAll('[data-theme]').forEach((x) => x.classList.toggle('selected', x === b));
  });
  document.querySelectorAll('[data-diff]').forEach((b) => b.onclick = () => {
    picked.difficulty = b.dataset.diff;
    document.querySelectorAll('[data-diff]').forEach((x) => x.classList.toggle('selected', x === b));
  });
  document.querySelectorAll('[data-pack]').forEach((b) => b.onclick = () => {
    picked.pack = b.dataset.pack;
    document.querySelectorAll('[data-pack]').forEach((x) => x.classList.toggle('selected', x === b));
  });
}

async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '请求失败，请重试');
  return data;
}

async function createRoom() {
  const nickname = $('create-nickname').value.trim();
  $('create-btn').disabled = true;
  try {
    const data = await api('/api/rooms', { nickname, ...picked });
    session = { code: data.code, playerId: data.playerId, token: data.token, nickname };
    saveSession();
    enterRoom();
    toast('房间创建好了，把邀请链接发给朋友吧！');
  } catch (e) { toast(e.message); }
  $('create-btn').disabled = false;
}

async function joinRoom(code, nickname, token) {
  const data = await api(`/api/rooms/${encodeURIComponent(code)}/join`, { nickname, token });
  session = { code: data.code, playerId: data.playerId, token: data.token, nickname };
  saveSession();
  enterRoom();
}

function enterRoom() {
  $('view-landing').classList.add('hidden');
  $('view-room').classList.remove('hidden');
  $('conn-status').classList.remove('hidden');
  $('room-code').textContent = session.code;
  history.replaceState(null, '', `?room=${session.code}`);
  connectWs();
}

/* ---------- WebSocket ---------- */
function setConn(on, text) {
  const el = $('conn-status');
  el.classList.toggle('on', on);
  el.classList.toggle('off', !on);
  $('conn-text').textContent = text;
}
function connectWs() {
  clearTimeout(reconnectTimer);
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws?room=${session.code}`);
  setConn(false, '连接中…');
  ws.onopen = () => {
    reconnectDelay = 1000;
    setConn(true, '已连接');
    ws.send(JSON.stringify({ type: 'auth', token: session.token }));
  };
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === 'state') {
      state = msg.state;
      serverOffset = state.serverTime - Date.now();
      render();
    } else if (msg.type === 'notice') {
      toast(msg.message, 4200);
    } else if (msg.type === 'error') {
      toast(msg.message);
    }
  };
  ws.onclose = (ev) => {
    setConn(false, '已断开');
    if (ev.code === 4001 || ev.code === 4002) {
      toast(ev.code === 4002 ? '你被房主移出了房间' : '身份已失效，请重新加入');
      session = null; saveSession();
      setTimeout(() => { location.href = '/'; }, 1200);
      return;
    }
    if (!session) return;
    setConn(false, '重连中…');
    reconnectTimer = setTimeout(connectWs, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 10000);
  };
  ws.onerror = () => { try { ws.close(); } catch {} };
}
const nowServer = () => Date.now() + serverOffset;
const me = () => state?.progress.find((p) => p.playerId === session.playerId);
const isHost = () => state && state.hostId === session.playerId;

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
  // 别人有新进展时弹小提示
  for (const item of state.feed) {
    if (item.at > lastFeedAt && item.playerId !== session.playerId
      && ['clue', 'answer', 'finish'].includes(item.kind) && lastFeedAt !== 0) {
      toast(item.text, 2600);
    }
  }
  if (state.feed.length) lastFeedAt = Math.max(lastFeedAt, state.feed[state.feed.length - 1].at);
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
    if (confirm('确定把这位玩家移出房间吗？')) send({ type: 'kick', playerId: b.dataset.kick });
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
    send({ type: 'move', roomIdx: Number(b.dataset.room) });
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
    if (spot && !spot.discovered) send({ type: 'explore', hotspotId: selectedSpotId });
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
    send({ type: 'answer', mechanismId: mech.id, choice: Number(b.dataset.choice) });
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
    send({ type: 'password', code });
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
  hintBtn.onclick = () => send({ type: 'hint' });
  $('phrase-row').innerHTML = state.phrases.map((p, i) =>
    `<button class="phrase" data-phrase="${i}">${esc(p)}</button>`).join('');
  document.querySelectorAll('[data-phrase]').forEach((b) => b.onclick = () =>
    send({ type: 'phrase', index: Number(b.dataset.phrase) }));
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
  if (rb) rb.onclick = () => send({ type: 'restart' });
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
    $('countdown-num').textContent = Math.max(1, Math.ceil((state.startsAt - nowServer()) / 1000));
  } else {
    el.classList.add('hidden');
  }
}

function updateTimer() {
  if (!state || state.phase === 'lobby' || !state.startsAt) return;
  const run = state.run;
  const elapsed = Math.max(0, Math.floor(((run?.finishedAt || nowServer()) - state.startsAt) / 1000));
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

/* ---------- 事件绑定 ---------- */
$('create-btn').onclick = createRoom;
$('join-btn').onclick = async () => {
  const code = $('join-code').value.trim().toUpperCase();
  const nickname = $('join-nickname').value.trim();
  if (!/^[A-Z0-9]{6}$/.test(code)) return toast('请输入 6 位房间码');
  $('join-btn').disabled = true;
  try { await joinRoom(code, nickname); toast('加入成功！'); }
  catch (e) { toast(e.message); }
  $('join-btn').disabled = false;
};
$('copy-code').onclick = () => copyText(session.code, '房间码已复制');
$('copy-invite').onclick = () => copyText(
  `${location.origin}/?room=${session.code}`, '邀请链接已复制，发给朋友吧！');
$('ready-btn').onclick = () => send({ type: 'ready', ready: !me()?.ready });
$('start-btn').onclick = () => send({ type: 'start' });
$('leave-btn').onclick = () => {
  if (!confirm('确定离开这个房间吗？')) return;
  send({ type: 'leave' });
  session = null; saveSession();
  setTimeout(() => { location.href = '/'; }, 300);
};
$('progress-toggle').onclick = () => {
  const win = $('progress-window');
  win.classList.toggle('collapsed');
  $('progress-toggle').setAttribute('aria-expanded', String(!win.classList.contains('collapsed')));
};
if (window.innerWidth < 640) $('progress-window').classList.add('collapsed');

/* ---------- 启动 ---------- */
(async () => {
  await loadMeta().catch(() => toast('页面加载失败，请刷新重试'));
  const params = new URLSearchParams(location.search);
  const inviteCode = (params.get('room') || '').toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(inviteCode)) {
    $('join-code').value = inviteCode;
    if (session && session.code === inviteCode) {
      enterRoom(); // 自己房间的邀请链接，直接重连
      return;
    }
    $('join-nickname').focus();
  }
  if (session) {
    $('resume-text').textContent = `你上次在房间 ${session.code}，要回去继续吗？`;
    $('resume-box').classList.remove('hidden');
    $('resume-btn').onclick = async () => {
      try { await joinRoom(session.code, session.nickname, session.token); }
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
