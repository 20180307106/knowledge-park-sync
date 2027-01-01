/* ================= 联机房间（真同步，Supabase Realtime） =================
   十二款游戏都能自由创建房间：房主选游戏与设置生成房间码+邀请链接，
   朋友各自设备打开链接加入大厅，准备后房主开始。
   开局复用邀请码局的种子机制（launchInvite）：同一颗种子 = 同一套题/
   同一布局/同一副牌/同一身份，各玩各的、互不干扰；右上角进度窗通过
   Supabase Broadcast 实时同步所有人的进度与排名。
   牌类/狼人杀是同种子各自打电脑比成绩，不是真人同桌共享牌局，界面如实说明。
   传输层可替换：真 Supabase / 假总线（本地测试）。 */
(function(){
"use strict";
var CFG = window.PARK_SUPABASE || {};
var MAX_PLAYERS = 9;
var CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
var TABLE_GAMES = { guandan:1, mahjong:1, uno:1, werewolf:1, whoami:1 };

function rid(){ return Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4); }
function makeRoomCode(){
  var s = "";
  for(var i=0;i<6;i++) s += CODE_CHARS[Math.floor(Math.random()*CODE_CHARS.length)];
  return s;
}
function cleanName(n){ return String(n||"").trim().slice(0,8) || "玩家"; }

/* ---------- 传输层 ---------- */
function supabaseTransport(code){
  var client = window.supabase.createClient(CFG.url, CFG.key);
  var ch = client.channel("kps-park-" + code, {
    config: { broadcast: { self:false }, presence: { key: undefined } }
  });
  var t = { msgCb:null, presCb:null, statusCb:null };
  ch.on("broadcast", { event:"msg" }, function(m){ if(t.msgCb) t.msgCb(m.payload); });
  ch.on("presence", { event:"sync" }, function(){
    var st = ch.presenceState(), list = [];
    Object.keys(st).forEach(function(k){ st[k].forEach(function(p){ list.push(p); }); });
    if(t.presCb) t.presCb(list);
  });
  t.connect = function(me){
    return new Promise(function(resolve, reject){
      var settled = false;
      ch.subscribe(function(status){
        if(t.statusCb) t.statusCb(status);
        if(status === "SUBSCRIBED"){
          ch.track(me).then(function(){ if(!settled){ settled=true; resolve(); } });
        } else if((status === "CHANNEL_ERROR" || status === "TIMED_OUT") && !settled){
          settled = true; reject(new Error("连接实时服务失败，检查网络后重试"));
        }
      });
    });
  };
  t.track = function(me){ return ch.track(me).catch(function(){}); };
  t.send = function(payload){ ch.send({ type:"broadcast", event:"msg", payload:payload }); };
  t.close = function(){ try{ ch.untrack(); }catch(e){} try{ ch.unsubscribe(); }catch(e){} };
  return t;
}
/* 假总线：本地测试用（?fake=1，不连真服务）。同页多客户端走内存，
   跨标签页走 BroadcastChannel，方便本地双开验证同桌牌局。 */
var fakeBus = { peers:new Set() };
function fakeTransport(code){
  var t = { me:null, msgCb:null, presCb:null, statusCb:null };
  var bc = null, seen = {}, hb = null;
  function emitPres(){
    var list = [], now = Date.now();
    fakeBus.peers.forEach(function(p){ if(p.me) list.push(p.me); });
    Object.keys(seen).forEach(function(id){
      if(now - seen[id].at < 3500 && !list.some(function(x){ return x.id === id; }))
        list.push(seen[id].me);
    });
    fakeBus.peers.forEach(function(p){ if(p.presCb) p.presCb(list.slice()); });
    if(t.presCb) t.presCb(list.slice());
  }
  t.connect = function(me){
    t.me = me; fakeBus.peers.add(t);
    if(window.BroadcastChannel && code){
      bc = new BroadcastChannel("park-fake-" + code);
      bc.onmessage = function(e){
        var d = e.data || {};
        if(d.kind === "pres" && d.me && d.me.id !== t.me.id){ seen[d.me.id] = { me:d.me, at:Date.now() }; emitPres(); }
        if(d.kind === "msg" && d.from !== t.me.id && t.msgCb) t.msgCb(d.payload);
        if(d.kind === "bye" && d.id){ delete seen[d.id]; emitPres(); }
      };
      var beat = function(){ if(bc && t.me) bc.postMessage({ kind:"pres", me:t.me }); };
      beat(); hb = setInterval(beat, 1000);
    }
    emitPres();
    if(t.statusCb) t.statusCb("SUBSCRIBED");
    return Promise.resolve();
  };
  t.track = function(me){
    t.me = me; emitPres();
    if(bc) bc.postMessage({ kind:"pres", me:me });
    return Promise.resolve();
  };
  t.send = function(payload){
    fakeBus.peers.forEach(function(p){
      if(p !== t) setTimeout(function(){ if(p.msgCb) p.msgCb(payload); }, 0);
    });
    if(bc) bc.postMessage({ kind:"msg", from:t.me.id, payload:payload });
  };
  t.close = function(){
    fakeBus.peers.delete(t);
    if(hb) clearInterval(hb);
    if(bc){ bc.postMessage({ kind:"bye", id:t.me && t.me.id }); bc.close(); }
    emitPres();
  };
  return t;
}
var useFake = /[?&]fake=1/.test(location.search);

/* 客户端版本：2 = 支持知识答题轻松版（每局最多3道）规则协商。
   旧页面 presence 无 v 字段，房主据此判断是否有人还没刷新。 */
var CLIENT_V = 2;
/* 下一局答题规则：同桌真人全部是新版页面才切轻松版，
   只要有一人旧版/离线就保持旧规则，绝不崩局 */
function decideQuizRule(players, seats){
  var humans = (seats || []).filter(function(x){ return x.human && x.id; });
  if(!humans.length) return "light3";
  var byId = {};
  (players || []).forEach(function(pl){ byId[pl.id] = pl; });
  var allNew = humans.every(function(h){
    return byId[h.id] && (byId[h.id].v | 0) >= CLIENT_V;
  });
  return allNew ? "light3" : "every";
}

/* ---------- 房间客户端 ---------- */
function RoomClient(hooks){
  this.hooks = hooks || {};
  this.code = ""; this.me = null; this.players = [];
  this.transport = null; this.cfg = null; this.phase = "idle";
  this.prog = {}; /* id -> {n,fin,sc,tm,pr} */
}
RoomClient.prototype.presenceMe = function(){
  return { id:this.me.id, name:this.me.name, host:this.me.host,
           ready:this.me.ready, joinedAt:this.me.joinedAt, v:CLIENT_V };
};
RoomClient.prototype.hostId = function(){
  var sorted = this.players.slice().sort(function(a,b){ return a.joinedAt - b.joinedAt; });
  for(var i=0;i<sorted.length;i++) if(sorted[i].host) return sorted[i].id;
  return sorted.length ? sorted[0].id : null;
};
RoomClient.prototype.isHost = function(){ return this.me && this.hostId() === this.me.id; };
RoomClient.prototype.join = function(code, name, asHost){
  var self = this;
  this.code = code;
  var saved = null;
  try{ saved = JSON.parse(sessionStorage.getItem("park-room-" + code) || "null"); }
  catch(e){}
  this.me = { id:(saved && saved.id) || rid(), name:cleanName(name),
              host:!!asHost || !!(saved && saved.host),
              ready:!!asHost, joinedAt:(saved && saved.joinedAt) || Date.now() };
  try{ sessionStorage.setItem("park-room-" + code, JSON.stringify(
    { id:this.me.id, host:this.me.host, joinedAt:this.me.joinedAt })); }
  catch(e){}
  this.phase = "lobby";
  this.transport = useFake ? fakeTransport(code) : supabaseTransport(code);
  this.transport.msgCb = function(m){ self.onMsg(m); };
  this.transport.presCb = function(list){
    /* 同 id 去重，保留最新 */
    var byId = {};
    list.forEach(function(p){ byId[p.id] = p; });
    var players = Object.keys(byId).map(function(k){ return byId[k]; })
      .sort(function(a,b){ return a.joinedAt - b.joinedAt; });
    var sig = JSON.stringify(players.map(function(p){
      return [p.id, p.name, p.host, p.ready, p.v | 0]; }));
    var changed = sig !== self._presSig;
    self._presSig = sig;
    self.players = players;
    if(changed && self.hooks.onPlayers) self.hooks.onPlayers(self.players);
    /* 新人进大厅时房主补发当前设置，免得他不知道要玩什么 */
    if(self.isHost() && self.cfg && self.phase === "lobby"){
      self.send({ t:"cfg", cfg:self.cfg });
    }
  };
  this.transport.statusCb = function(s){ if(self.hooks.onStatus) self.hooks.onStatus(s); };
  return this.transport.connect(this.presenceMe()).then(function(){
    if(!asHost) self.send({ t:"hello", from:self.me.id });
  });
};
RoomClient.prototype.send = function(m){
  if(!this.transport) return;
  m.from = this.me ? this.me.id : "";
  this.transport.send(m);
};
RoomClient.prototype.setReady = function(ready){
  this.me.ready = !!ready;
  if(this.transport) this.transport.track(this.presenceMe());
};
RoomClient.prototype.setCfg = function(cfg){
  this.cfg = cfg;
  if(this.isHost()) this.send({ t:"cfg", cfg:cfg });
};
RoomClient.prototype.start = function(cfg, seats){
  if(cfg && cfg.g === "guandan" && cfg.qz)
    cfg = Object.assign({}, cfg,
      { qr: decideQuizRule(this.players, seats || buildSeats(cfg, this.players)) });
  var startAt = Date.now() + 3000;
  this.seats = seats || null;
  this.send({ t:"start", cfg:cfg, seats:seats || null, startAt:startAt });
  this.onMsg({ t:"start", cfg:cfg, seats:seats || null, startAt:startAt, from:this.me.id, self:true });
};
RoomClient.prototype.backToLobby = function(broadcast){
  if(broadcast && this.isHost()) this.send({ t:"lobby" });
  this.phase = "lobby"; this.prog = {};
  if(this.hooks.onLobby) this.hooks.onLobby();
};
RoomClient.prototype.sendProgress = function(p){
  this.prog[this.me.id] = p;
  this.send({ t:"prog", p:p });
};
RoomClient.prototype.onMsg = function(m){
  if(!m || (m.from === (this.me && this.me.id) && !m.self)) return;
  if(m.t === "hello"){
    if(this.isHost() && this.cfg) this.send({ t:"cfg", cfg:this.cfg });
    if(this.isHost() && this.phase === "playing" && this.cfg){
      this.send({ t:"playing", cfg:this.cfg, seats:this.seats || null });
    }
  } else if(m.t === "cfg"){
    this.cfg = m.cfg;
    if(this.hooks.onCfg) this.hooks.onCfg(m.cfg);
  } else if(m.t === "start"){
    this.cfg = m.cfg; this.seats = m.seats || null; this.phase = "playing"; this.prog = {};
    if(this.hooks.onStart) this.hooks.onStart(m.cfg, m.startAt, m.seats || null);
  } else if(m.t === "playing"){
    this.cfg = m.cfg; this.seats = m.seats || null;
    if(this.hooks.onCfg) this.hooks.onCfg(m.cfg, true, m.seats || null);
  } else if(m.t === "act" || m.t === "applied" || m.t === "sync-req" || m.t === "sync" || m.t === "quiz-clock" || m.t === "taunt" || m.t === "react"){
    if(this.hooks.onTableMsg) this.hooks.onTableMsg(m);
  } else if(m.t === "prog"){
    if(m.p && m.p.id) this.prog[m.p.id] = m.p;
    if(this.hooks.onProgress) this.hooks.onProgress(this.prog);
  } else if(m.t === "lobby"){
    this.phase = "lobby"; this.prog = {};
    if(this.hooks.onLobby) this.hooks.onLobby();
  }
};
RoomClient.prototype.leave = function(){
  if(this.transport) this.transport.close();
  this.transport = null; this.phase = "idle"; this.players = []; this.prog = {};
};

/* ---------- UI 状态 ---------- */
var room = null;           /* 当前 RoomClient */
var roomDraft = { game:"escape", pack:null, theme:0, level:1, memLevel:2, wwSize:1, gdQuiz:0,
  whoN:4, whoFill:1, whoSec:60, whoCats:["animal"] };
var joinCodeDraft = "";
var progInterval = null;
var countdownTimer = null;

function draftCfg(seed){
  return { g:roomDraft.game, p:roomDraft.pack || state.pack.key,
    t:roomDraft.theme, l:roomDraft.level, m:roomDraft.memLevel,
    ww:roomDraft.wwSize, qz:roomDraft.gdQuiz|0,
    whoN:roomDraft.whoN|0, whoFill:roomDraft.whoFill|0, whoSec:roomDraft.whoSec|0,
    whoCats:(roomDraft.whoCats || []).slice(),
    h:cleanName(state.myName),
    s: seed != null ? seed : Math.floor(realRandom() * 4294967295) };
}
var WHO_CATS = (window.ParkWhoAmI && ParkWhoAmI.CATEGORIES) || [
  {id:"film",name:"影视剧",icon:"🎬"},{id:"animal",name:"动物",icon:"🐰"},
  {id:"plant",name:"植物",icon:"🌿"},{id:"food",name:"食物",icon:"🍜"},
  {id:"anime",name:"动漫卡通",icon:"🎨"},{id:"job",name:"职业",icon:"💼"}];
function whoCatNames(cats){
  return WHO_CATS.filter(function(c){
    return Array.isArray(cats) && cats.indexOf(c.id) >= 0;
  }).map(function(c){ return c.name; }).join("、");
}
function whoCatRow(onChange){
  var row = document.createElement("div"); row.className = "who-cat-row";
  WHO_CATS.forEach(function(c){
    var on = (roomDraft.whoCats || []).indexOf(c.id) >= 0;
    var b = document.createElement("button");
    b.type = "button"; b.className = "who-cat" + (on ? " on" : "");
    b.dataset.whoCat = c.id; b.setAttribute("aria-pressed", on ? "true" : "false");
    b.textContent = c.icon + " " + c.name + (on ? " ✓" : "");
    b.onclick = function(){
      var i = roomDraft.whoCats.indexOf(c.id);
      if(i >= 0) roomDraft.whoCats.splice(i, 1);
      else roomDraft.whoCats.push(c.id);
      onChange();
    };
    row.appendChild(b);
  });
  var all = document.createElement("button");
  all.type = "button"; all.className = "who-cat"; all.dataset.whoCatAll = "1";
  all.textContent = "全选";
  all.onclick = function(){
    roomDraft.whoCats = WHO_CATS.map(function(c){ return c.id; });
    onChange();
  };
  row.appendChild(all);
  var hint = document.createElement("span"); hint.className = "hint";
  hint.textContent = (roomDraft.whoCats || []).length
    ? "已选 " + roomDraft.whoCats.length + " 类：" + whoCatNames(roomDraft.whoCats)
    : "至少选一类词组才能开始";
  row.appendChild(hint);
  return row;
}
function inviteLink(code){
  return location.origin + location.pathname + "?room=" + code;
}
function honestNote(gameId){
  if(gameId === "guandan" && roomDraft.gdQuiz)
    return "知识答题掼蛋：真人同桌同一局，每单局每人最多答 3 道题，游戏中随机时机出题（30 秒倒计时），答对直接出牌，答错或超时自动【不要】轮到下一位，答满 3 道后正常出牌不再答题；空位电脑补齐，电脑同样最多 3 道、约七成答对。";
  if(gameId === "whoami") return "独立派对游戏，不使用知识包：房主选词组类型（影视剧/动物/植物/食物/动漫卡通/职业，可多选全选）和几个人一起玩，确认开始（不用点准备）；每人头顶一张自己看不见的词牌，自由提是非问题、大家投票回答，或直接猜；一局结束房主点下一局带全员继续。";
  if(TABLE_GAMES[gameId]) return "真人同桌同一局：同一副牌轮流出牌，彼此实时看到对方动作；空位由电脑补齐，手牌/身份只自己能看。";
  if(gameId === "pet") return "大家同种子各自照顾小伙伴七天，右上角进度窗实时同步成长进度比一比。";
  return "大家同一套题目、同一布局各玩各的，右上角进度窗实时同步进度和排名。";
}
function seatCountFor(cfg){
  if(cfg.g === "werewolf") return cfg.ww === 0 ? 6 : 9;
  if(cfg.g === "whoami") return Math.min(6, Math.max(2, cfg.whoN|0 || 4));
  return 4;
}
var AI_NAMES = ["兔子·跳跳","熊猫·圆圆","浣熊·阿浣","红熊猫·阿红","青蛙·呱呱","猫头鹰·博士","狐狸·阿狐","小驰"];
function buildSeats(cfg, players){
  var n = seatCountFor(cfg), seats = [], i;
  var humans = players.map(function(p){ return { name:p.name, human:true, id:p.id }; });
  function ai(k){ return { name:AI_NAMES[k % AI_NAMES.length] + "（电脑）", human:false, id:null }; }
  if(cfg.g === "guandan" && humans.length === 2){
    seats = [humans[0], ai(0), humans[1], ai(1)]; /* 两位真人组队对家 */
  } else if(cfg.g === "whoami"){
    seats = humans.slice(0, 6);
    if(cfg.whoFill) while(seats.length < n) seats.push(ai(seats.length));
  } else if(cfg.g === "werewolf"){
    seats = humans.slice();
    while(seats.length < n) seats.push(ai(seats.length));
    var a = (cfg.s >>> 0) || 1; /* 种子洗座位，身份随机 */
    for(i = seats.length - 1; i > 0; i--){
      a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
      var j = a % (i + 1), t = seats[i]; seats[i] = seats[j]; seats[j] = t;
    }
  } else {
    seats = humans.slice();
    while(seats.length < n) seats.push(ai(seats.length));
  }
  return seats.slice(0, n);
}

/* ---------- 房间设置区（首页 playerSetup） ---------- */
function renderRoomSetup(){
  var box = $("#playerSetup");
  if(state.mode !== "room") return;
  if(room && room.phase !== "idle"){ renderLobby(); return; }
  if(!roomDraft.pack) roomDraft.pack = state.pack.key;
  box.innerHTML = '<div class="setup inv-setup">'
    + '<div class="inv-name"><label for="roomName">我的昵称</label>'
    + '<input id="roomName" maxlength="8" placeholder="比如：小满" value="' + esc(state.myName || "") + '">'
    + '<span class="hint">十二款游戏都能开房间：选好游戏创建房间，把邀请链接发给朋友，大家各自设备进同一个大厅，准备好一起开始。</span></div>'
    + '<div class="inv-cols">'
    + '<div class="inv-card"><h3>创建房间</h3><div id="roomCreate"></div></div>'
    + '<div class="inv-card"><h3>加入朋友的房间</h3>'
    + '<input id="roomJoinCode" maxlength="6" placeholder="输入 6 位房间码" value="' + esc(joinCodeDraft) + '" style="text-transform:uppercase">'
    + '<div class="row-btns"><button class="btn" id="roomJoinBtn">加入房间</button></div>'
    + '<div id="roomJoinMsg" class="inv-msg"></div>'
    + '<p class="hint">朋友发的邀请链接点开会自动填好房间码，填昵称就能进。</p></div>'
    + '</div>'
    + '<p class="hint">想玩原来的联机密室试点（机关/线索细粒度进度）？<a href="escape-sync.html">点这里进联机密室</a>。</p>'
    + '</div>';
  var nameInput = $("#roomName");
  nameInput.oninput = function(){ state.myName = nameInput.value; };
  var c = $("#roomCreate");
  function label(t){ var p = document.createElement("p"); p.className = "inv-label"; p.textContent = t; c.appendChild(p); }
  label("选游戏");
  c.appendChild(chipRow(GAMES.map(function(g){ return {label:g.name}; }),
    GAMES.findIndex(function(g){ return g.id === roomDraft.game; }),
    function(i){ roomDraft.game = GAMES[i].id; renderRoomSetup(); }));
  if(roomDraft.game === "whoami"){
    label("知识包");
    var np = document.createElement("p"); np.className = "hint";
    np.textContent = "🎭 猜猜我是谁是独立派对游戏，不使用任何知识包。";
    c.appendChild(np);
    label("词组类型（可单选、多选、全选）");
    c.appendChild(whoCatRow(renderRoomSetup));
    label("几个人一起玩（总席位，房主选）");
    c.appendChild(chipRow([2,3,4,5,6].map(function(n){ return {label:n + " 人"}; }),
      roomDraft.whoN - 2, function(i){ roomDraft.whoN = i + 2; renderRoomSetup(); }));
    label("空位补电脑");
    c.appendChild(chipRow([{label:"补电脑", sub:"真人不够电脑凑"}, {label:"只真人", sub:"至少 2 位真人"}],
      roomDraft.whoFill ? 0 : 1,
      function(i){ roomDraft.whoFill = i === 0 ? 1 : 0; renderRoomSetup(); }));
    label("每回合时限");
    c.appendChild(chipRow([{label:"30 秒"},{label:"60 秒"},{label:"90 秒"},{label:"不限时"}],
      [30,60,90,0].indexOf(roomDraft.whoSec),
      function(i){ roomDraft.whoSec = [30,60,90,0][i]; renderRoomSetup(); }));
  } else {
  label("选知识包");
  c.appendChild(chipRow(PACKS.map(function(p){ return {label:p.name, sub:p.tagline}; }),
    Math.max(0, PACKS.findIndex(function(p){ return p.key === roomDraft.pack; })),
    function(i){ roomDraft.pack = PACKS[i].key; renderRoomSetup(); }));
  }
  if(roomDraft.game === "escape"){
    label("选密室主题");
    c.appendChild(chipRow(ESCAPE_THEMES.map(function(t){ return {label:t.name}; }), roomDraft.theme,
      function(i){ roomDraft.theme = i; renderRoomSetup(); }));
    label("选难度");
    c.appendChild(chipRow(ESCAPE_LEVELS.map(function(l){ return {label:l.name + "档", sub:l.puzzles + " 机关 · " + l.pwLen + " 位密码"}; }), roomDraft.level,
      function(i){ roomDraft.level = i; renderRoomSetup(); }));
  }
  if(roomDraft.game === "memory"){
    label("选难度");
    c.appendChild(chipRow(MEM_LEVELS.map(function(l){ return {label:l.name}; }), roomDraft.memLevel,
      function(i){ roomDraft.memLevel = i; renderRoomSetup(); }));
  }
  if(roomDraft.game === "guandan"){
    label("选掼蛋版本");
    c.appendChild(chipRow([
      {label:"经典掼蛋", sub:"进贡+排行榜"},
      {label:"知识答题掼蛋", sub:"每局每人最多 3 道 · 随机出题 · 答满正常玩"}],
      roomDraft.gdQuiz,
      function(i){ roomDraft.gdQuiz = i; renderRoomSetup(); }));
  }
  if(roomDraft.game === "werewolf"){
    label("选人数");
    c.appendChild(chipRow([{label:"6 人简版", sub:"屠城"}, {label:"9 人标准版", sub:"屠边"}],
      roomDraft.wwSize, function(i){ roomDraft.wwSize = i; renderRoomSetup(); }));
  }
  var note = document.createElement("p"); note.className = "hint";
  note.textContent = honestNote(roomDraft.game);
  c.appendChild(note);
  var row = document.createElement("div"); row.className = "row-btns";
  row.innerHTML = '<button class="btn rose" id="roomCreateBtn">创建房间</button>';
  c.appendChild(row);
  $("#roomCreateBtn").onclick = function(){ createRoom(); };
  var joinInput = $("#roomJoinCode");
  joinInput.oninput = function(){ joinCodeDraft = joinInput.value.toUpperCase(); };
  $("#roomJoinBtn").onclick = function(){
    var code = joinCodeDraft.trim().toUpperCase();
    if(code.length !== 6){ $("#roomJoinMsg").innerHTML = '<span class="inv-err">房间码是 6 位，检查一下。</span>'; return; }
    joinRoom(code);
  };
}

/* ---------- 大厅 ---------- */
function renderLobby(){
  var box = $("#playerSetup");
  if(!room || room.phase === "idle") return;
  var isHost = room.isHost();
  var cfg = room.cfg;
  var players = room.players;
  var allReady = players.length > 0 && players.every(function(p){ return p.ready; });
  var isWho = !!(cfg && cfg.g === "whoami");
  var whoN = isWho ? Math.min(6, Math.max(2, cfg.whoN|0 || 4)) : 0;
  var whoOver = isWho && players.length > whoN;
  var whoUnder = isWho && !cfg.whoFill && players.length < whoN;
  var whoCats = isWho ? (cfg.whoCats || []) : [];
  var whoNoCat = isWho && !whoCats.length;
  var whoCanStart = isWho && !whoOver && !whoUnder && !whoNoCat;
  var rows = players.map(function(p){
    var me = room.me && p.id === room.me.id;
    return '<div class="rank-row"><span class="r-name">' + esc(p.name) + (me ? "（我）" : "")
      + (p.id === room.hostId() ? ' <span class="room-badge">房主</span>' : "") + '</span>'
      + '<span class="r-stat">' + (isWho
          ? (p.id === room.hostId() ? "房主确认开始" : "等待房主开始")
          : (p.ready ? "已准备" : "未准备")) + '</span></div>';
  }).join("");
  var whoSlots = "";
  if(isWho){
    var slotRows = [];
    for(var si = 0; si < whoN; si++){
      var sp = players[si];
      slotRows.push('<div class="rank-row"><span class="r-name">席位 ' + (si+1) + "："
        + (sp ? esc(sp.name) + (sp.id === room.hostId() ? ' <span class="room-badge">房主</span>' : "")
              : cfg.whoFill ? "电脑补位 🤖" : "空位 · 等待加入")
        + '</span><span class="r-stat">'
        + (sp ? "真人" : cfg.whoFill ? "电脑" : "空位") + '</span></div>');
    }
    whoSlots = '<p class="inv-label">词组类型：'
      + (whoCats.length ? esc(whoCatNames(whoCats)) : "还没选（房主至少选一类）")
      + '</p>'
      + '<p class="inv-label">本局 ' + whoN + ' 个人一起玩'
      + (cfg.whoFill ? "（空位电脑补）" : "（只真人）") + '</p>'
      + '<div class="rank-list">' + slotRows.join("") + '</div>';
  }
  box.innerHTML = '<div class="setup inv-setup room-lobby">'
    + '<div class="room-head"><h3>房间 ' + esc(room.code) + '</h3>'
    + '<span class="hint">' + players.length + '/' + MAX_PLAYERS + ' 人 · 已连接</span></div>'
    + '<p class="inv-label">这一局：' + (cfg ? esc(inviteDesc(cfg)) : "等房主选游戏…") + '</p>'
    + (cfg ? '<p class="hint">' + esc(honestNote(cfg.g)) + '</p>' : "")
    + (cfg && cfg.g === "guandan" && cfg.qz
        && players.some(function(pl){ return (pl.v | 0) < CLIENT_V; })
        ? '<p class="hint">有人还是旧版页面：这一局先按旧规则（每回合答题）玩，'
          + '请他在局间刷新一次页面（房间码不变、同昵称重进），下一局自动切换轻松版。</p>'
        : "")
    + '<div class="rank-list">' + (rows || '<p class="hint">正在连接…</p>') + '</div>'
    + whoSlots
    + '<div id="roomHostCfg"></div>'
    + '<div class="row-btns">'
    + '<button class="btn" id="roomCopyLink">复制邀请链接</button>'
    + (isHost
        ? '<button class="btn rose" id="roomStartBtn"'
          + ((isWho ? whoCanStart : allReady) ? "" : " disabled") + '>开始游戏</button>'
        : isWho
          ? '<button class="btn rose" disabled>等待房主开始</button>'
          : '<button class="btn rose" id="roomReadyBtn">' + (room.me.ready ? "取消准备" : "我准备好了") + '</button>')
    + '<button class="btn ghost" id="roomLeaveBtn">离开房间</button>'
    + '</div>'
    + '<p class="hint">' + (isWho
        ? (isHost
            ? (whoNoCat ? "至少选一类词组才能开始（可单选、多选或全选）。"
                : whoOver ? "现在 " + players.length + " 位真人，超过你选的 " + whoN
                  + " 人，请把人数调大再开始。"
                : whoUnder ? "还差 " + (whoN - players.length)
                  + " 人（只真人模式），等朋友加入，或打开「补电脑」。"
                : "人数齐了，点开始游戏！不用等大家点准备。")
            : "等待房主开始游戏，不用点准备；房主选了 " + whoN + " 个人一起玩，词组："
              + (whoCats.length ? whoCatNames(whoCats) : "还没选")
              + (cfg.whoFill ? "；空位电脑补。" : "；只真人。"))
        : isHost
          ? (allReady ? "全员准备好了，点开始游戏！" : "等所有人都准备好就能开始（一个人也能先开局试玩）。")
          : "房主开始后大家同时进入同一局。") + '</p>'
    + '<div id="roomCountdown" class="room-countdown"></div>'
    + '</div>';
  $("#roomCopyLink").onclick = function(){
    copyText("来知识游戏乐园联机房间一起玩「" + (cfg ? inviteDesc(cfg) : "游戏") + "」！打开链接填昵称就能进大厅（房间码 " + room.code + "）：" + inviteLink(room.code),
      "邀请链接复制好啦，发给朋友吧");
  };
  $("#roomLeaveBtn").onclick = leaveRoom;
  if(isHost){
    renderHostCfg($("#roomHostCfg"));
    var sb = $("#roomStartBtn");
    if(sb) sb.onclick = function(){
      var cfg = draftCfg();
      if(cfg.g === "whoami"){
        if(!cfg.whoCats || !cfg.whoCats.length){
          toast("至少选一类词组才能开始");
          return;
        }
        var wn = Math.min(6, Math.max(2, cfg.whoN|0 || 4));
        if(room.players.length > wn){
          toast("真人 " + room.players.length + " 位超过所选 " + wn + " 人，请调大人数");
          return;
        }
        if(!cfg.whoFill && room.players.length < wn){
          toast("还差 " + (wn - room.players.length) + " 人，或打开补电脑");
          return;
        }
      }
      if(TABLE_GAMES[cfg.g] && room.players.length > seatCountFor(cfg)){
        toast("「" + gameById(cfg.g).name + "」最多 " + seatCountFor(cfg) + " 位真人同桌，现在 " + room.players.length + " 人，请换游戏或有人先离开");
        return;
      }
      room.start(cfg, TABLE_GAMES[cfg.g] ? buildSeats(cfg, room.players) : null);
    };
  } else {
    var rb = $("#roomReadyBtn");
    if(rb) rb.onclick = function(){ room.setReady(!room.me.ready); renderLobby(); };
  }
}
/* 房主在大厅里也能换游戏/设置，实时同步给全员 */
function renderHostCfg(c){
  if(!c) return;
  c.innerHTML = "";
  function label(t){ var p = document.createElement("p"); p.className = "inv-label"; p.textContent = t; c.appendChild(p); }
  function sync(){ room.setCfg(draftCfg(room.cfg ? room.cfg.s : undefined)); renderLobby(); }
  label("换游戏（房主）");
  c.appendChild(chipRow(GAMES.map(function(g){ return {label:g.name}; }),
    GAMES.findIndex(function(g){ return g.id === roomDraft.game; }),
    function(i){ roomDraft.game = GAMES[i].id; sync(); }));
  if(roomDraft.game === "whoami"){
    label("知识包");
    var np2 = document.createElement("p"); np2.className = "hint";
    np2.textContent = "🎭 独立派对游戏，不使用任何知识包。";
    c.appendChild(np2);
    label("词组类型（房主选，可单选、多选、全选）");
    c.appendChild(whoCatRow(sync));
    label("几个人一起玩（总席位，房主选，开局前可改）");
    c.appendChild(chipRow([2,3,4,5,6].map(function(n){ return {label:n + " 人"}; }),
      roomDraft.whoN - 2, function(i){ roomDraft.whoN = i + 2; sync(); }));
    label("空位补电脑");
    c.appendChild(chipRow([{label:"补电脑"}, {label:"只真人"}],
      roomDraft.whoFill ? 0 : 1,
      function(i){ roomDraft.whoFill = i === 0 ? 1 : 0; sync(); }));
    label("每回合时限");
    c.appendChild(chipRow([{label:"30 秒"},{label:"60 秒"},{label:"90 秒"},{label:"不限时"}],
      [30,60,90,0].indexOf(roomDraft.whoSec),
      function(i){ roomDraft.whoSec = [30,60,90,0][i]; sync(); }));
  } else {
  label("换知识包");
  c.appendChild(chipRow(PACKS.map(function(p){ return {label:p.name}; }),
    Math.max(0, PACKS.findIndex(function(p){ return p.key === roomDraft.pack; })),
    function(i){ roomDraft.pack = PACKS[i].key; sync(); }));
  }
  if(roomDraft.game === "escape"){
    label("密室主题");
    c.appendChild(chipRow(ESCAPE_THEMES.map(function(t){ return {label:t.name}; }), roomDraft.theme,
      function(i){ roomDraft.theme = i; sync(); }));
    label("难度");
    c.appendChild(chipRow(ESCAPE_LEVELS.map(function(l){ return {label:l.name + "档"}; }), roomDraft.level,
      function(i){ roomDraft.level = i; sync(); }));
  }
  if(roomDraft.game === "memory"){
    label("难度");
    c.appendChild(chipRow(MEM_LEVELS.map(function(l){ return {label:l.name}; }), roomDraft.memLevel,
      function(i){ roomDraft.memLevel = i; sync(); }));
  }
  if(roomDraft.game === "guandan"){
    label("掼蛋版本");
    c.appendChild(chipRow([{label:"经典掼蛋"}, {label:"知识答题掼蛋"}],
      roomDraft.gdQuiz, function(i){ roomDraft.gdQuiz = i; sync(); }));
  }
  if(roomDraft.game === "werewolf"){
    label("人数");
    c.appendChild(chipRow([{label:"6 人简版"}, {label:"9 人标准版"}], roomDraft.wwSize,
      function(i){ roomDraft.wwSize = i; sync(); }));
  }
}

function makeHooks(){
  return {
    onPlayers: function(){
      if(state.mode === "room" && room && room.phase === "lobby" &&
         !$("#homeView").classList.contains("hidden")) renderLobby();
      syncFriendsFromProg();
    },
    onCfg: function(cfg, playing, seats){
      if(playing && cfg && TABLE_GAMES[cfg.g] && seats && !tableSession){
        toast("这一局已经开始了，正在帮你回到牌桌…");
        room.phase = "playing";
        launchTableGame(cfg, seats);
        room.send({ t:"sync-req" });
        return;
      }
      if(cfg){
        roomDraft.game = cfg.g; roomDraft.pack = cfg.p;
        roomDraft.theme = cfg.t|0; roomDraft.level = cfg.l|0;
        roomDraft.memLevel = cfg.m|0; roomDraft.wwSize = cfg.ww|0;
        roomDraft.gdQuiz = cfg.qz|0;
        roomDraft.whoN = cfg.whoN|0 || 4; roomDraft.whoFill = cfg.whoFill|0;
        roomDraft.whoSec = cfg.whoSec|0;
        if(Array.isArray(cfg.whoCats)) roomDraft.whoCats = cfg.whoCats.slice();
      }
      if(playing) toast("这一局已经开始了，等房主下一局或回大厅");
      if(state.mode === "room" && room && room.phase === "lobby" &&
         !$("#homeView").classList.contains("hidden")) renderLobby();
    },
    onStart: function(cfg, startAt, seats){ startCountdown(cfg, startAt, seats); },
    onTableMsg: function(m){ onTableMsg(m); },
    onProgress: function(){ syncFriendsFromProg(); },
    onLobby: function(){
      stopProgressBroadcast(); tableSession = null;
      unseedRandom(); hideProgressWindow();
      state.invite = null; state.friends = [];
      $("#gameView").classList.add("hidden");
      $("#homeView").classList.remove("hidden");
      state.mode = "room";
      renderHome();
      toast("已回大厅，房主可以换游戏再开一局");
    },
    onStatus: function(){}
  };
}
function createRoom(){
  if(!useFake && (!CFG.url || !CFG.key)){ toast("联机服务还没配置好"); return; }
  room = new RoomClient(makeHooks());
  var code = makeRoomCode();
  room.join(code, state.myName, true).then(function(){
    room.setCfg(draftCfg());
    history.replaceState(null, "", "?room=" + code);
    renderLobby();
    toast("房间创建好了，把邀请链接发给朋友吧！");
  }).catch(function(e){ toast(e.message || "创建房间失败"); room = null; renderRoomSetup(); });
}
function joinRoom(code){
  if(!useFake && (!CFG.url || !CFG.key)){ toast("联机服务还没配置好"); return; }
  room = new RoomClient(makeHooks());
  room.join(code, state.myName, false).then(function(){
    history.replaceState(null, "", "?room=" + code);
    renderLobby();
    toast("加入成功！等房主开始");
  }).catch(function(e){
    var m = $("#roomJoinMsg");
    if(m) m.innerHTML = '<span class="inv-err">' + esc(e.message || "加入失败") + '</span>';
    room = null;
  });
}
function leaveRoom(){
  stopProgressBroadcast();
  if(room) room.leave();
  room = null;
  history.replaceState(null, "", location.pathname);
  state.invite = null; state.friends = [];
  hideProgressWindow();
  renderHome();
  toast("已离开房间");
}

/* ---------- 开局与进度广播 ---------- */
function startCountdown(cfg, startAt, seats){
  var delay = Math.max(0, (startAt || Date.now()) - Date.now());
  var el = $("#roomCountdown");
  var remain = Math.ceil(delay / 1000);
  function tick(){
    if(el) el.textContent = remain > 0 ? ("马上开始… " + remain) : "";
    if(remain <= 0){
      clearInterval(countdownTimer);
      launchRoomGame(cfg, seats);
      return;
    }
    remain--;
  }
  tick();
  countdownTimer = setInterval(tick, 1000);
}
function launchRoomGame(cfg, seats){
  if(TABLE_GAMES[cfg.g] && seats){ launchTableGame(cfg, seats); return; }
  tableSession = null;
  launchInvite(cfg);
  $("#gamePackTag").textContent = state.pack.name + "包 · 联机房间 " + room.code
    + " · 房主 " + (cfg.h || "朋友");
  var tools = document.querySelector("#progWin .prog-tools");
  if(tools) tools.classList.add("hidden");
  var head = document.querySelector("#progWin .prog-head span");
  if(head) head.textContent = "房间进度 · 实时";
  startProgressBroadcast();
  toast("开局啦！右上角实时看大家进度");
}
function myProg(finished, score){
  var sc = score != null ? score
    : (state.inviteDone ? state.inviteScore
    : (tableSession ? tableSession.engine.myScore() : currentScoreGuess()));
  return { id: room.me.id, n: cleanName(state.myName), fin: finished ? 1 : 0,
    sc: Math.max(0, Math.round(sc)),
    tm: Math.round((Date.now() - state.inviteStart) / 1000),
    pr: finished ? "已完成"
      : (tableSession ? tableSession.engine.progressText() : currentProgressText()) };
}
function startProgressBroadcast(){
  stopProgressBroadcast();
  function push(){ if(room && room.phase === "playing") room.sendProgress(myProg(state.inviteDone)); }
  push();
  progInterval = setInterval(push, 1500);
}
function stopProgressBroadcast(){
  if(progInterval){ clearInterval(progInterval); progInterval = null; }
}
function syncFriendsFromProg(){
  if(!room || room.phase !== "playing") return;
  var friends = [];
  Object.keys(room.prog).forEach(function(id){
    if(room.me && id === room.me.id) return;
    friends.push(room.prog[id]);
  });
  /* 还没报进度的在线玩家也显示出来 */
  room.players.forEach(function(p){
    if(room.me && p.id === room.me.id) return;
    if(!room.prog[p.id]) friends.push({ n:p.name, fin:0, sc:0, tm:0, pr:"刚进局" });
  });
  state.friends = friends;
  renderProgressWindow();
}

/* ---------- 结果页：房间排名 + 再来一局/回大厅 ---------- */
var whoTotals = {};      /* 猜猜我是谁跨局累计分：seatKey(id/昵称) -> 分 */
var whoCountedSeeds = {}; /* 已计入累计的局种子，防重连重演重复加分 */
function whoSeatKey(seat){ return seat.id || ("name:" + seat.name); }
var origInviteOnResult = inviteOnResult;
inviteOnResult = function(panel, score){
  if(!room || room.phase !== "playing"){ origInviteOnResult(panel, score); return; }
  state.inviteDone = true; state.inviteScore = Math.round(score);
  unseedRandom();
  room.sendProgress(myProg(true, score));
  renderProgressWindow();
  var result = panel.querySelector(".result");
  if(!result) return;
  var box = document.createElement("div");
  box.className = "inv-result";
  var isHost = room.isHost();
  var isWhoResult = !!(tableSession && tableSession.cfg.g === "whoami");
  box.innerHTML = '<h4>联机房间成绩</h4>'
    + '<p>你的成绩已实时同步到全员的进度窗。' + (isWhoResult
        ? (isHost ? "你是房主，点「下一局」直接带全员开新一局（同人数/补位/限时，累计分保留），或回大厅换游戏。"
                  : "等待房主开始下一局（累计分保留），或先回大厅。")
        : isHost
          ? "你是房主，可以再来一局（新题目）或带大家回大厅换游戏。"
          : "等房主再来一局，或先回大厅。") + '</p>'
    + '<div class="rank-list" id="roomRankList"></div>'
    + '<div class="row-btns">'
    + (isHost ? '<button class="btn rose" id="roomAgainBtn">'
        + (isWhoResult ? "下一局（全员）" : "再来一局（全员）") + '</button>'
              + '<button class="btn" id="roomLobbyBtn">回大厅换游戏（全员）</button>'
              : '<button class="btn" id="roomLobbyBtn">回大厅</button>')
    + '</div>';
  result.appendChild(box);
  renderRoomRank();
  var again = $("#roomAgainBtn");
  if(again) again.onclick = function(){
    var cfg = draftCfg();
    if(isWhoResult && tableSession){
      cfg.g = "whoami";
      cfg.whoN = tableSession.cfg.whoN|0 || 4;
      cfg.whoFill = tableSession.cfg.whoFill|0;
      cfg.whoSec = tableSession.cfg.whoSec|0;
      cfg.whoCats = (tableSession.cfg.whoCats || ["animal"]).slice();
      if(room.players.length > Math.min(6, Math.max(2, cfg.whoN))){
        toast("真人人数超过本局所选人数，请先回大厅调大人数");
        return;
      }
      if(!cfg.whoFill && room.players.length < Math.min(6, Math.max(2, cfg.whoN))){
        toast("真人人数不够本局所选人数，请先回大厅调整人数或打开补电脑");
        return;
      }
    }
    room.start(cfg, TABLE_GAMES[cfg.g] ? buildSeats(cfg, room.players) : null);
  };
  var lobby = $("#roomLobbyBtn");
  if(lobby) lobby.onclick = function(){ room.backToLobby(isHost); };
  var replay = $("#replayBtn");
  if(replay) replay.classList.add("hidden");
};
function renderRoomRank(){
  var el = $("#roomRankList");
  if(!el || !room) return;
  var rows = Object.keys(room.prog).map(function(id){
    var p = room.prog[id]; p.me = room.me && id === room.me.id; return p;
  });
  rows.sort(function(a,b){
    if((b.fin?1:0) !== (a.fin?1:0)) return (b.fin?1:0) - (a.fin?1:0);
    if((b.sc|0) !== (a.sc|0)) return (b.sc|0) - (a.sc|0);
    return (a.tm|0) - (b.tm|0);
  });
  el.innerHTML = rows.map(function(r, i){
    return '<div class="rank-row"><span class="r-no">' + (i+1) + '</span>'
      + '<span class="r-name">' + esc(r.n || "玩家") + (r.me ? "（我）" : "") + '</span>'
      + '<span class="r-stat">' + (r.fin ? "已完成 · 用时 " + fmtTime(r.tm|0)
          : esc(r.pr || "进行中") + " · " + fmtTime(r.tm|0)) + '</span>'
      + '<span class="r-score">★ ' + (r.sc|0) + '</span></div>';
  }).join("") || '<p class="hint">等大家报成绩…</p>';
}
var origOnProgress = null;
setInterval(function(){ if(room && room.phase === "playing") renderRoomRank(); }, 2000);


/* ---------- 同桌牌局会话（掼蛋/麻将/UNO/狼人杀） ----------
   房主权威：真人动作发给房主校验生效后广播 applied，各端同种子引擎重演；
   电脑动作房主计算后同样广播。断线重连：向房主请求动作日志重演恢复。 */
var tableSession = null;
var pendingQuizClock = null; /* 答题倒计时广播先于开局到达时暂存 */
/* 知识答题掼蛋题库：种子+知识包确定性生成，各端题目/选项顺序一致，
   同局内按洗牌顺序出题不重复（整包轮完才 reshuffle 进入下一轮） */
function buildQuizQuestions(cfg){
  var pack = packByKey(cfg.p);
  if(!pack || !pack.items.length) return [];
  var a = (cfg.s >>> 0) || 1;
  function rng(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffled(arr){
    arr = arr.slice();
    for(var i = arr.length - 1; i > 0; i--){
      var j = Math.floor(rng() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  var out = [];
  while(out.length < 600){
    shuffled(pack.items).forEach(function(item){
      var wrong = [];
      (item.distractors || []).forEach(function(d){
        if(d && d !== item.answer && wrong.indexOf(d) < 0) wrong.push(d);
      });
      var pool = shuffled(pack.items.map(function(i){ return i.answer; }));
      for(var i = 0; i < pool.length && wrong.length < 3; i++)
        if(pool[i] !== item.answer && wrong.indexOf(pool[i]) < 0) wrong.push(pool[i]);
      var options = shuffled([item.answer].concat(wrong.slice(0, 3)));
      out.push({ prompt: item.question, options: options,
                 answerIdx: options.indexOf(item.answer) });
    });
  }
  return out.slice(0, 600);
}
/* 掼蛋特效回调：牌型特效各端本地触发（重演抑制）；嘲讽经频道广播
   临时消息让其他真人看到，不进动作日志、重连不回放。旧客户端
   不认识 taunt 消息会直接忽略，不崩局。 */
function gdFxCfg(cfg){
  if(cfg.g !== "guandan") return {};
  return {
    onPlayFx: function(seat, combo, finished){
      if(!tableSession || tableSession.replaying || !window.ParkGdFx) return;
      window.ParkGdFx.playCombo({ combo:combo, actor:seat,
        finished:finished,
        isFinished:function(s){
          var st = tableSession && tableSession.engine.fxState
            ? tableSession.engine.fxState() : null;
          return !!(st && st.finished.indexOf(s) >= 0);
        } });
    },
    onTaunt: function(item, targets){
      var ts = tableSession;
      if(!ts || !room) return;
      var id = rid() + "-" + Date.now();
      ts.seenTaunts = ts.seenTaunts || {};
      ts.seenTaunts[id] = 1;
      room.send({ t:"taunt", id:id, seat:ts.mySeat, item:item,
                  targets:targets, at:Date.now() });
    }
  };
}
function tableEngineCfg(cfg, hostSeat, seats){
  var base = Object.assign({}, cfg, { hostSeat: hostSeat >= 0 ? hostSeat : 0,
    quiz: cfg.g === "guandan" && cfg.qz ? 1 : 0,
    quizRule: cfg.qr === "light3" ? "light3" : "every",
    questions: cfg.g === "guandan" && cfg.qz ? buildQuizQuestions(cfg) : null },
    gdFxCfg(cfg));
  if(cfg.g === "whoami"){
    base.onTimeout = function(seat){
      if(room && room.isHost() && tableSession && !tableSession.finished)
        hostApply(seat, { t:"timeout", seat:seat });
    };
    base.totals = (seats || []).map(function(seat){
      return whoTotals[whoSeatKey(seat)] | 0; });
    base.onReact = function(emoji){
      if(!tableSession || !room) return;
      room.send({ t:"react", seat:tableSession.mySeat, emoji:emoji, at:Date.now() });
    };
  }
  return base;
}
function launchTableGame(cfg, seats){
  clearTimers();
  state.mode = "room";
  state.invite = cfg; state.invitePreset = cfg; state.inviteDone = false;
  state.inviteStart = Date.now(); state.friends = [];
  state.pack = packByKey(cfg.p) || state.pack;
  state.game = cfg.g;
  setGameScene(gameById(cfg.g));
  $("#homeView").classList.add("hidden");
  $("#gameView").classList.remove("hidden");
  $("#gameTitle").textContent = gameById(cfg.g).name;
  $("#gamePackTag").textContent = cfg.g === "whoami"
    ? "独立派对游戏 · 不使用知识包 · 联机房间 " + room.code + " · 真人同桌"
    : state.pack.name + "包 · 联机房间 " + room.code + " · 真人同桌"
      + (cfg.g === "guandan" && cfg.qz ? " · 知识答题掼蛋" : "");
  window.scrollTo(0,0);
  var mySeat = -1;
  seats.forEach(function(s, i){ if(s.id && room.me && s.id === room.me.id) mySeat = i; });
  if(mySeat < 0 && room.me){
    /* 刷新后 id 变了：按昵称认领原座位（原 id 已不在房间时） */
    var presentIds = {};
    room.players.forEach(function(pl){ presentIds[pl.id] = 1; });
    seats.forEach(function(s, i){
      if(mySeat < 0 && s.human && s.name === room.me.name
          && !presentIds[s.id]){ s.id = room.me.id; mySeat = i; }
    });
  }
  var hostSeat = seats.findIndex(function(s){ return s.id && s.id === room.hostId(); });
  var engineCfg = tableEngineCfg(cfg, hostSeat, seats);
  var engine = window.ParkTable[cfg.g]({ seed:cfg.s, seats:seats, mySeat:mySeat, cfg:engineCfg });
  if(tableSession){ clearTimeout(tableSession.aiTimer);
    clearTimeout(tableSession.quizTimer); clearInterval(tableSession.quizTick); }
  tableSession = { cfg:cfg, seats:seats, mySeat:mySeat, engine:engine,
                   log:[], seq:0, aiTimer:null, finished:false,
                   quizClock:null, quizTimer:null, quizTick:null };
  if(pendingQuizClock){ tableSession.quizClock = pendingQuizClock;
    pendingQuizClock = null; }
  showProgressWindow();
  var tools = document.querySelector("#progWin .prog-tools");
  if(tools) tools.classList.add("hidden");
  var head = document.querySelector("#progWin .prog-head span");
  if(head) head.textContent = "房间进度 · 实时";
  renderTable();
  startProgressBroadcast();
  toast(mySeat >= 0 ? "同桌开局啦！轮到你时桌面会提示" : "你正在观战这一局");
  maybeQuizClock();
  maybeAI();
}
function renderTable(){
  if(!tableSession) return;
  tableSession.engine.render($("#gamePanel"), function(action){
    if(!tableSession || tableSession.finished) return;
    if(room.isHost()) hostApply(tableSession.mySeat, action);
    else room.send({ t:"act", seat:tableSession.mySeat, action:action });
  });
}
function applyTableAction(seat, action){
  var ts = tableSession;
  if(!ts || ts.finished) return false;
  if(action && action.seat != null && action.seat !== seat) return false;
  if(ts.engine.actor() !== seat
      && !(ts.cfg.g === "whoami" && action && action.t === "answer"))
    return false;
  if(!ts.engine.apply(action)) return false;
  ts.log.push({ seat:seat, action:action });
  ts.seq++;
  if(action.t === "next" && ts.cfg.g === "guandan" && ts.cfg.qz){
    if(action.quizRule === "light3")
      toast("新一局切换轻松版：每人最多答 3 道，随机出题，答满正常玩");
    else if(action.quizRule === "every")
      toast("有人还没刷新页面，这一局先按旧规则；局间刷新一次（房间码不变），下一局自动轻松版");
  }
  renderTable();
  if(room) room.sendProgress(myProg(false));
  var done = ts.engine.done();
  if(done){ finishTable(done); return true; }
  return true;
}
/* ---------- 知识答题掼蛋 30 秒倒计时（房主权威） ----------
   房主在每道题开始时定截止时刻并广播 quiz-clock，各端按同一截止
   显示倒计时；超时由房主广播 {t:'quiz',choice:-1} 自动不要轮转，
   截止后到达的答案一律按超时处理。断线恢复时 sync 携带当前
   quizClock，已答/已超时的题靠动作日志重演，不会重复计时。 */
function quizClockKey(info){ return info ? info.idx + ":" + info.seat : null; }
function updateQuizCountdownDom(){
  var ts = tableSession;
  if(!ts || !ts.quizClock) return;
  var remain = Math.max(0, ts.quizClock.deadline - Date.now());
  var secs = Math.ceil(remain / 1000);
  document.querySelectorAll("[data-gd-quiz-clock]").forEach(function(el){
    el.textContent = secs;
    el.style.color = secs <= 5 ? "#c0392b" : "";
  });
  document.querySelectorAll("[data-gd-quiz-bar]").forEach(function(el){
    el.style.width = (remain / 300) + "%";
    el.style.background = secs <= 5 ? "#c0392b" : "var(--sage,#5f7d5a)";
  });
}
function maybeQuizClock(){
  var ts = tableSession;
  if(!ts || ts.finished || !ts.engine.quizInfo) return;
  var info = ts.engine.quizInfo();
  if(!info){
    if(ts.quizClock){ ts.quizClock = null; clearTimeout(ts.quizTimer);
      clearInterval(ts.quizTick); }
    return;
  }
  var key = quizClockKey(info);
  if(ts.quizClock && ts.quizClock.key === key){
    updateQuizCountdownDom(); return;
  }
  if(!room || !room.isHost()){
    /* 非房主等房主广播截止时刻；先按 30 秒本地显示兜底 */
    if(!ts.quizClock || ts.quizClock.key !== key)
      ts.quizClock = { key:key, seat:info.seat, idx:info.idx,
                       deadline:Date.now() + 30000, provisional:true };
    startQuizTick(); updateQuizCountdownDom();
    return;
  }
  ts.quizClock = { key:key, seat:info.seat, idx:info.idx,
                   deadline:Date.now() + 30000 };
  room.send({ t:"quiz-clock", key:key, seat:info.seat, idx:info.idx,
              deadline:ts.quizClock.deadline });
  clearTimeout(ts.quizTimer);
  ts.quizTimer = setTimeout(function(){
    if(tableSession !== ts || ts.finished) return;
    var cur = ts.engine.quizInfo && ts.engine.quizInfo();
    if(!cur || quizClockKey(cur) !== key) return;
    hostApply(info.seat, { t:"quiz", seat:info.seat, choice:-1 });
  }, 30000);
  startQuizTick(); updateQuizCountdownDom();
}
function startQuizTick(){
  var ts = tableSession;
  if(!ts || ts.quizTick) return;
  ts.quizTick = setInterval(function(){
    if(tableSession !== ts || ts.finished || !ts.quizClock){
      clearInterval(ts.quizTick); ts.quizTick = null; return;
    }
    updateQuizCountdownDom();
  }, 200);
}
function hostApply(seat, action){
  var ts = tableSession;
  if(!ts) return;
  /* 下一局规则版本由房主按全员页面版本决定并随 next 广播：
     全员新版切轻松版，有人旧版/离线保持旧规则不崩局 */
  if(action && action.t === "next" && ts.cfg.g === "guandan" && ts.cfg.qz)
    action = Object.assign({}, action,
      { quizRule: decideQuizRule(room.players, ts.seats) });
  /* 截止后到达的答案按超时处理（房主时间为准） */
  if(action && action.t === "quiz" && action.choice >= 0 && ts.quizClock
      && ts.quizClock.seat === seat && Date.now() > ts.quizClock.deadline)
    action = { t:"quiz", seat:seat, choice:-1 };
  var seqBefore = ts.seq;
  if(applyTableAction(seat, action)){
    room.send({ t:"applied", seq:seqBefore, seat:seat, action:action });
    maybeQuizClock();
    maybeAI();
  }
}
function maybeAI(){
  var ts = tableSession;
  if(!ts || !room || !room.isHost() || ts.finished) return;
  var actor = ts.engine.actor();
  if(actor < 0 || ts.seats[actor].human) return;
  clearTimeout(ts.aiTimer);
  var quizInfo = ts.engine.quizInfo && ts.engine.quizInfo();
  var delay = quizInfo ? 1400 + Math.random() * 2200
    : (ts.cfg.g === "whoami" ? 1200 : 800);
  ts.aiTimer = setTimeout(function(){
    if(tableSession !== ts || ts.finished) return;
    if(ts.engine.actor() !== actor || ts.seats[actor].human) return;
    var action = ts.engine.aiAction();
    if(action) hostApply(actor, action);
  }, delay);
}
function finishTable(done){
  var ts = tableSession;
  ts.finished = true;
  if(ts.cfg.g === "whoami" && !whoCountedSeeds[ts.cfg.s]){
    whoCountedSeeds[ts.cfg.s] = 1;
    ts.seats.forEach(function(seat, i){
      var k = whoSeatKey(seat);
      whoTotals[k] = (whoTotals[k] | 0) + (done.scores[i] || 0);
    });
  }
  clearTimeout(ts.aiTimer);
  clearTimeout(ts.quizTimer); clearInterval(ts.quizTick);
  var myScore = ts.mySeat >= 0 ? (done.scores[ts.mySeat] || 0) : 0;
  showResult($("#gamePanel"), done.title, myScore, done.lines || [],
    function(){ toast("等房主再来一局，或回大厅换游戏"); });
}
function onTableMsg(m){
  if(m.t === "sync-req"){
    if(room.isHost() && tableSession){
      room.send({ t:"sync", to:m.from, cfg:tableSession.cfg,
                  seats:tableSession.seats, log:tableSession.log,
                  quizClock:tableSession.quizClock });
    }
    return;
  }
  if(m.t === "sync"){
    if(m.to !== (room.me && room.me.id)) return;
    if(!tableSession || tableSession.cfg.s !== m.cfg.s) launchTableGame(m.cfg, m.seats);
    var ts = tableSession;
    /* 从头重演日志恢复牌局 */
    var hs = ts.seats.findIndex(function(s){ return s.id && s.id === room.hostId(); });
    ts.engine = window.ParkTable[ts.cfg.g]({ seed:ts.cfg.s, seats:ts.seats,
      mySeat:ts.mySeat, cfg:tableEngineCfg(ts.cfg, hs, ts.seats) });
    ts.log = []; ts.seq = 0; ts.finished = false;
    clearTimeout(ts.quizTimer); clearInterval(ts.quizTick); ts.quizTick = null;
    ts.quizClock = m.quizClock || null;
    ts.replaying = true; /* 重演日志不重播牌型特效，嘲讽不进日志 */
    m.log.forEach(function(e){ applyTableAction(e.seat, e.action); });
    ts.replaying = false;
    maybeQuizClock();
    renderTable(); updateQuizCountdownDom();
    toast("牌局已恢复，继续玩");
    return;
  }
  if(m.t === "quiz-clock"){
    var clock = { key:m.key, seat:m.seat, idx:m.idx, deadline:m.deadline };
    if(!tableSession){ pendingQuizClock = clock; return; }
    tableSession.quizClock = clock;
    startQuizTick(); updateQuizCountdownDom();
    return;
  }
  if(!tableSession) return;
  if(m.t === "taunt"){
    var ts2 = tableSession;
    if(ts2.cfg.g !== "guandan" || !window.ParkGdFx) return;
    if(!m.id || !window.ParkGdFx.tauntById(m.item)) return;
    if(typeof m.at !== "number" || Math.abs(Date.now() - m.at) > 20000)
      return; /* 过期消息忽略 */
    ts2.seenTaunts = ts2.seenTaunts || {};
    if(ts2.seenTaunts[m.id]) return; /* 重复消息忽略 */
    var fromSeat = m.seat | 0;
    if(fromSeat < 0 || fromSeat > 3 || !ts2.seats[fromSeat]) return;
    if(ts2.seats[fromSeat].id !== m.from){
      var sender2 = room.players.filter(function(pl){
        return pl.id === m.from; })[0];
      var present2 = {};
      room.players.forEach(function(pl){ present2[pl.id] = 1; });
      if(!(sender2 && sender2.name === ts2.seats[fromSeat].name
          && !present2[ts2.seats[fromSeat].id])) return;
    }
    ts2.seenTaunts[m.id] = 1;
    var fxSt = ts2.engine.fxState ? ts2.engine.fxState()
      : { finished:[], phase:"play", over:false };
    if(fxSt.over || fxSt.phase !== "play") return;
    var tgts = (Array.isArray(m.targets) ? m.targets : [])
      .map(function(x){ return x | 0; })
      .filter(function(x, i, arr){
        return x >= 0 && x <= 3 && x !== fromSeat
          && fxSt.finished.indexOf(x) < 0 && arr.indexOf(x) === i;
      });
    if(!tgts.length) return;
    window.ParkGdFx.throwTaunt({ item:m.item, fromSeat:fromSeat,
      targets:tgts, localSeat:ts2.mySeat,
      isFinished:function(s){
        var cur = ts2.engine.fxState ? ts2.engine.fxState() : fxSt;
        return cur.finished.indexOf(s) >= 0;
      } });
    return;
  }
  if(m.t === "react"){
    if(tableSession.cfg.g !== "whoami") return;
    if(["😂","👏","🤔","🎉","😱"].indexOf(m.emoji) < 0) return;
    if(typeof m.at !== "number" || Math.abs(Date.now() - m.at) > 20000) return;
    var rSeat = m.seat | 0;
    if(rSeat < 0 || rSeat >= tableSession.seats.length) return;
    if(tableSession.seats[rSeat].id !== m.from){
      var rSender = room.players.filter(function(pl){ return pl.id === m.from; })[0];
      var rPresent = {};
      room.players.forEach(function(pl){ rPresent[pl.id] = 1; });
      if(!(rSender && rSender.name === tableSession.seats[rSeat].name
          && !rPresent[tableSession.seats[rSeat].id])) return;
    }
    if(tableSession.engine.showReact)
      tableSession.engine.showReact(tableSession.seats[rSeat].name + " " + m.emoji);
    return;
  }
  if(m.t === "act"){
    if(!room.isHost()) return;
    var seat = m.seat;
    if(!tableSession.seats[seat]) return;
    if(tableSession.seats[seat].id !== m.from){
      var sender = room.players.filter(function(pl){ return pl.id === m.from; })[0];
      var presentIds = {};
      room.players.forEach(function(pl){ presentIds[pl.id] = 1; });
      if(sender && sender.name === tableSession.seats[seat].name
          && !presentIds[tableSession.seats[seat].id])
        tableSession.seats[seat].id = m.from; /* 刷新重进认领原座位 */
      else return;
    }
    hostApply(seat, m.action);
  } else if(m.t === "applied"){
    if(room.isHost()) return;
    if(m.seq !== tableSession.seq){
      room.send({ t:"sync-req" }); /* 漏了动作，请求日志恢复 */
      return;
    }
    applyTableAction(m.seat, m.action);
    maybeQuizClock();
  }
}

/* ---------- 与原页面衔接 ---------- */
var origRenderHome = renderHome;
renderHome = function(){
  origRenderHome();
  if(state.mode === "room"){
    $("#modeDesc").textContent = "联机房间：十二款游戏都能开房间，朋友各自设备进同一个大厅，准备好一起开始，右上角实时看全员进度排名。";
    $("#heroBubble").textContent = "联机房间开啦！选一款游戏创建房间，把邀请链接发给朋友吧。";
    renderRoomSetup();
    document.querySelectorAll("#gameGrid .card").forEach(function(card, i){
      var g = GAMES[i];
      var rule = document.createElement("p");
      rule.className = "mp-rule";
      rule.textContent = "联机房间：" + honestNote(g.id);
      var btn = card.querySelector("button");
      btn.textContent = "用这款开房间";
      card.querySelector(".card-body").insertBefore(rule, btn);
      btn.onclick = function(){
        roomDraft.game = g.id;
        if(room && room.phase === "lobby" && room.isHost()){
          room.setCfg(draftCfg(room.cfg ? room.cfg.s : undefined));
          renderLobby();
        } else if(!room || room.phase === "idle"){
          renderRoomSetup();
        }
        document.querySelector(".modebar").scrollIntoView({ behavior:"smooth", block:"start" });
        toast("已选「" + g.name + "」，设置好点创建房间");
      };
    });
  }
};
var origGoHome = goHome;
goHome = function(){
  if(room && room.phase === "playing"){
    /* 局中回乐园 = 回大厅（不退房），其他人继续玩 */
    room.backToLobby(false);
    return;
  }
  origGoHome();
};
$("#backBtn").onclick = goHome;
var origPlayModeHandler = null;
$("#playModeSeg").addEventListener("click", function(e){
  var b = e.target.closest("button"); if(!b) return;
  if(b.dataset.playmode === "room"){
    state.mode = "room";
    renderHome();
    toast("联机房间：选游戏创建房间，或输入房间码加入");
  }
});

/* ---------- URL 入口 ---------- */
(function initFromUrl(){
  var q = new URLSearchParams(location.search);
  var code = (q.get("room") || "").toUpperCase();
  if(code && q.get("c")){
    /* 旧联机密室试点邀请链接，保留可用 */
    location.replace("escape-sync.html" + location.search);
    return;
  }
  if(code){
    joinCodeDraft = code;
    state.mode = "room";
    renderHome();
    toast("已填好房间码 " + code + "，填个昵称点加入房间");
    var ni = $("#roomName"); if(ni) ni.focus();
  }
})();

/* 测试钩子（本地模拟验证用） */
window.__parkRoom = { RoomClient:RoomClient, fakeBus:fakeBus,
  decideQuizRule:decideQuizRule,
  getRoom:function(){ return room; }, draftCfg:draftCfg,
  createRoom:createRoom, joinRoom:joinRoom, roomDraft:roomDraft,
  getTable:function(){ return tableSession; },
  /* 测试用：轮到我时用 AI 决策代替点击，走同一条动作通道 */
  driveAI:function(){
    if(!tableSession || tableSession.finished) return false;
    if(tableSession.engine.actor() !== tableSession.mySeat) return false;
    var seatObj = tableSession.seats[tableSession.mySeat];
    var wasHuman = seatObj.human; seatObj.human = false;
    var action = tableSession.engine.aiAction();
    seatObj.human = wasHuman;
    if(!action) return false;
    if(room.isHost()) hostApply(tableSession.mySeat, action);
    else room.send({ t:"act", seat:tableSession.mySeat, action:action });
    return true;
  } };
})();
