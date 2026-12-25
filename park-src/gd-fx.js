/* 掼蛋特效层（联机版，与游客版一致）：牌型三段式特效、命中后遗症约 2 秒、
   已出完玩家免疫、右侧嘲讽道具。纯表现层：不改规则/轮次，覆盖层
   pointer-events:none 不挡出牌答题；座位靠 [data-gd-seat] 定位，
   后遗症用固定覆盖层贴合座位，牌桌重绘不丢失。
   接口：
     ParkGdFx.playCombo({combo, actor, finished, isFinished})
     ParkGdFx.throwTaunt({item, fromSeat, targets, isFinished})
     ParkGdFx.mountTaunt({rootEl, getState, onThrow})
       getState() -> {mySeat, finished:[], active:bool}
       onThrow(itemId, targets)  本地已渲染，联机版在此广播给其他真人 */
(function(root){
"use strict";
var AFTER_MS = 2000;
var events = [];
function logEv(type, data){
  events.push(Object.assign({ type:type, at:Date.now() }, data || {}));
  if(events.length > 120) events.splice(0, events.length - 120);
}
function reduced(){
  try { return root.matchMedia
    && root.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  catch(e){ return false; }
}
function muted(){
  if(root.ParkCelebrate && root.ParkCelebrate.muted)
    return root.ParkCelebrate.muted();
  try { return localStorage.getItem("park-celebrate-muted") === "1"; }
  catch(e){ return false; }
}

/* ---------- 牌型 -> 特效 ---------- */
var COMBO_FX = {
  steel:     { big:"🧱", small:"🧱", label:"钢板！", after:"steel",
               emoji:"💥", bubble:"哐当！", ring:"rgba(130,160,200,.85)",
               particles:["✨","🔩","💥"] },
  wood:      { big:"🪵", small:"🪵", label:"三连对！", after:"wood",
               emoji:"🍂", bubble:"啪啪啪！", ring:"rgba(190,140,80,.85)",
               particles:["🍂","🍃","🪵"] },
  straight:  { big:"🌈", small:"🃏", label:"顺子！", after:"straight",
               emoji:"⭐", bubble:"哇——", ring:"rgba(170,120,240,.85)",
               particles:["⭐","🌈","✨"] },
  fullhouse: { big:"⭐", small:"🌟", label:"三带二！", after:"fullhouse",
               emoji:"⭐", bubble:"3+2！", ring:"rgba(250,200,60,.9)",
               particles:["⭐","🌟","✨"] },
  triple:    { big:"💎", small:"💎", label:"三同张！", after:"triple",
               emoji:"💎", bubble:"闪闪发光", ring:"rgba(110,170,250,.85)",
               particles:["💎","✨","🔷"] },
  pair:      { big:"💗", small:"💗", label:"对子！", after:"pair",
               emoji:"💗", bubble:"成双成对", ring:"rgba(244,150,190,.85)",
               particles:["💗","💕","✨"] }
};
function comboKind(combo){
  if(!combo || combo.type === "single") return null;
  if(combo.type === "bomb" || combo.bomb) return "bomb";
  if(combo.type === "tripleseq") return "steel";
  if(combo.type === "pairseq") return "wood";
  if(combo.type === "straight") return "straight";
  if(combo.type === "fullhouse") return "fullhouse";
  if(combo.type === "triple") return "triple";
  if(combo.type === "pair") return "pair";
  return null;
}
function bombTier(combo){
  if(combo.bomb === 99) return "kings";
  if(combo.bomb === 5.5) return "flush";
  var n = combo.size || combo.bomb || 4;
  return n >= 7 ? "7" : String(Math.max(4, n));
}
var BOMB_FX = {
  "4":     { big:"💣", size:96,  ring:"rgba(245,140,50,.9)",
             particles:["🔥","💥","✨"] },
  "5":     { big:"💣", size:116, ring:"rgba(168,85,247,.9)",
             particles:["⚡","💜","💥"] },
  "6":     { big:"💣", size:136, ring:"rgba(220,60,40,.92)",
             particles:["🔥","💥","🌟"] },
  "7":     { big:"💣", size:158, ring:"rgba(250,190,40,.95)",
             particles:["🌈","🔥","💥","⭐"] },
  "flush": { big:"🌈", size:140, ring:"rgba(120,200,250,.92)",
             particles:["🌈","⭐","💥"] },
  "kings": { big:"👑", size:150, ring:"rgba(250,200,40,.95)",
             particles:["👑","💥","⭐","🔥"] }
};
function comboFx(combo){
  var kind = comboKind(combo);
  if(!kind) return null;
  if(kind === "bomb"){
    var tier = bombTier(combo), b = BOMB_FX[tier];
    var label = tier === "kings" ? "四王炸！"
      : tier === "flush" ? "同花顺！"
      : (combo.size || combo.bomb) + " 张炸弹！";
    return { kind:"bomb", tier:tier, big:b.big, small:"💣", label:label,
             after:"bomb", emoji:"😵‍💫", bubble:"咳咳…被炸糊了",
             ring:b.ring, particles:b.particles, size:b.size };
  }
  var f = COMBO_FX[kind];
  return { kind:kind, tier:"", big:f.big, small:f.small, label:f.label,
           after:f.after, emoji:f.emoji, bubble:f.bubble, ring:f.ring,
           particles:f.particles, size:kind === "pair" ? 84 : 104 };
}
/* 小特效目标：除出牌者外仍在打的玩家（已出完免疫） */
function targetsFor(actor, finished){
  var fin = finished || [];
  return [0, 1, 2, 3].filter(function(s){
    return s !== actor && fin.indexOf(s) < 0;
  });
}

/* ---------- 嘲讽道具 ---------- */
var TAUNTS = [
  { id:"water",    name:"水桶",   icon:"🪣", after:"water",    emoji:"💦",
    bubble:"湿透啦！", big:"大水浪泼满屏！", particles:["💦","💧","🫧"] },
  { id:"tomato",   name:"番茄",   icon:"🍅", after:"tomato",   emoji:"🍅",
    bubble:"啪叽！", big:"番茄糊脸！", particles:["🍅","💥","🔴"] },
  { id:"tea",      name:"茶杯",   icon:"🍵", after:"tea",      emoji:"♨️",
    bubble:"烫烫烫", big:"茶水泼洒！", particles:["♨️","🍵","💧"] },
  { id:"rose",     name:"玫瑰",   icon:"🌹", after:"rose",     emoji:"💗",
    bubble:"送你的~", big:"玫瑰花瓣雨！", particles:["🌹","💗","🌸"] },
  { id:"chicken",  name:"公鸡",   icon:"🐔", after:"chicken",  emoji:"🪶",
    bubble:"咯咯咯！", big:"大公鸡扑屏！", particles:["🪶","🐔","✨"] },
  { id:"hammer",   name:"锤子",   icon:"🔨", after:"hammer",   emoji:"😵",
    bubble:"头上起包", big:"大锤砸屏！", particles:["⭐","💫","🔨"] },
  { id:"bandage",  name:"创可贴", icon:"🩹", after:"bandage",  emoji:"🩹",
    bubble:"贴上啦", big:"超大创可贴！", particles:["🩹","✨","💗"] },
  { id:"egg",      name:"臭鸡蛋", icon:"🥚", after:"egg",      emoji:"🤢",
    bubble:"好臭！", big:"臭鸡蛋糊脸！", particles:["🥚","💚","💨"] },
  { id:"slipper",  name:"拖鞋",   icon:"🩴", after:"slipper",  emoji:"😵‍💫",
    bubble:"哎哟！", big:"大拖鞋拍屏！", particles:["🩴","⭐","💫"] },
  { id:"snow",     name:"雪球",   icon:"❄️", after:"snow",     emoji:"🥶",
    bubble:"好冷！", big:"雪球冻屏！", particles:["❄️","⛄","✨"] }
];
function tauntById(id){
  for(var i = 0; i < TAUNTS.length; i++)
    if(TAUNTS[i].id === id) return TAUNTS[i];
  return null;
}

/* ---------- 音效（合成，跟随现有静音开关） ---------- */
var audioCtx = null;
function ac(){
  if(!audioCtx){
    var AC = root.AudioContext || root.webkitAudioContext;
    if(!AC) return null;
    audioCtx = new AC();
  }
  if(audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}
function tone(freq, dur, type, vol, slideTo){
  if(muted()) return;
  var c = ac(); if(!c) return;
  var t = c.currentTime + 0.02;
  var o = c.createOscillator(), g = c.createGain();
  o.type = type || "triangle";
  o.frequency.setValueAtTime(freq, t);
  if(slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(c.destination);
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, vol, freq){
  if(muted()) return;
  var c = ac(); if(!c) return;
  var len = Math.max(1, Math.floor(c.sampleRate * dur));
  var buf = c.createBuffer(1, len, c.sampleRate);
  var d = buf.getChannelData(0);
  for(var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  var src = c.createBufferSource(); src.buffer = buf;
  var f = c.createBiquadFilter(); f.type = "bandpass";
  f.frequency.value = freq || 1200; f.Q.value = 0.8;
  var g = c.createGain(); g.gain.value = vol || 0.1;
  src.connect(f); f.connect(g); g.connect(c.destination);
  src.start();
}
function fxSound(kind){
  if(kind === "bomb"){ noise(0.5, 0.16, 500); tone(90, 0.45, "sine", 0.18, 45); }
  else if(kind === "steel"){ tone(620, 0.25, "square", 0.05, 310); noise(0.18, 0.07, 3200); }
  else if(kind === "wood"){ tone(220, 0.16, "sine", 0.14, 150); noise(0.1, 0.06, 900); }
  else if(kind === "pair"){ tone(880, 0.18, "sine", 0.09, 1174); }
  else if(kind === "water" || kind === "tea"){ noise(0.4, 0.1, 1800); }
  else if(kind === "tomato" || kind === "egg"){ noise(0.22, 0.12, 700); tone(180, 0.2, "sine", 0.1, 90); }
  else if(kind === "chicken"){ tone(1200, 0.12, "square", 0.05, 800);
    setTimeout(function(){ tone(1400, 0.12, "square", 0.05, 900); }, 130); }
  else if(kind === "hammer" || kind === "slipper"){ tone(300, 0.2, "sine", 0.14, 140); }
  else { tone(784, 0.2, "triangle", 0.09, 1046); }
}

/* ---------- 座位定位与后遗症 ---------- */
function seatEl(seat){
  if(typeof document === "undefined") return null;
  var els = document.querySelectorAll('[data-gd-seat="' + seat + '"]');
  for(var i = 0; i < els.length; i++){
    var r = els[i].getBoundingClientRect();
    if(r.width > 0 && r.height > 0) return els[i];
  }
  return els[0] || null;
}
function seatCenter(seat){
  var el = seatEl(seat);
  if(!el) return null;
  var r = el.getBoundingClientRect();
  return { x:r.left + r.width / 2, y:r.top + r.height / 2, rect:r, el:el };
}
var aftermaths = {}; /* seat -> {el, timer, tick} */
function clearAftermath(seat){
  var a = aftermaths[seat];
  if(!a) return;
  clearTimeout(a.timer); clearInterval(a.tick);
  if(a.el.parentNode) a.el.parentNode.removeChild(a.el);
  delete aftermaths[seat];
}
function applyAftermath(seat, fx){
  if(typeof document === "undefined") return;
  clearAftermath(seat); /* 连续命中刷新计时，不叠层 */
  var c = seatCenter(seat);
  if(!c) return;
  var el = document.createElement("div");
  el.className = "gdfx-after gdfx-after-" + fx.after
    + (fx.tier ? " tier" + fx.tier : "");
  el.setAttribute("data-gdfx-after", String(seat));
  el.setAttribute("data-gdfx-kind", fx.after);
  var inner = "";
  if(fx.after === "bomb")
    inner += '<span class="gdfx-smoke" style="left:16%">💨</span>'
      + '<span class="gdfx-smoke" style="right:14%;animation-delay:.5s">💨</span>';
  if(fx.after === "bandage") inner += '<span class="gdfx-cross">✕</span>';
  inner += '<span class="gdfx-after-emoji">' + fx.emoji + "</span>";
  if(fx.bubble) inner += '<span class="gdfx-bubble">' + fx.bubble + "</span>";
  el.innerHTML = inner;
  document.body.appendChild(el);
  function place(){
    var cc = seatCenter(seat);
    if(!cc){ el.style.display = "none"; return; }
    el.style.display = "";
    el.style.left = cc.rect.left + "px";
    el.style.top = cc.rect.top + "px";
    el.style.width = cc.rect.width + "px";
    el.style.height = cc.rect.height + "px";
  }
  place();
  if(c.el && !reduced()){
    c.el.classList.remove("gdfx-shake");
    void c.el.offsetWidth;
    c.el.classList.add("gdfx-shake");
    setTimeout(function(){ c.el.classList.remove("gdfx-shake"); }, 500);
  }
  var tick = setInterval(place, 120);
  var timer = setTimeout(function(){
    el.classList.add("out");
    setTimeout(function(){ clearAftermath(seat); }, 360);
  }, AFTER_MS);
  aftermaths[seat] = { el:el, timer:timer, tick:tick };
  logEv("aftermath", { seat:seat, kind:fx.after, ms:AFTER_MS });
}

/* ---------- 飞行小特效 ---------- */
function flyTo(icon, from, seat, fx, isFinished, delay){
  setTimeout(function(){
    var c = seatCenter(seat);
    if(!c || typeof document === "undefined") return;
    var el = document.createElement("div");
    el.className = "gdfx-fly";
    el.setAttribute("data-gdfx-fly", String(seat));
    el.textContent = icon;
    el.style.fontSize = "44px";
    el.style.left = from.x + "px";
    el.style.top = from.y + "px";
    document.body.appendChild(el);
    var dx = c.x - from.x, dy = c.y - from.y;
    var dur = reduced() ? 260 : 560;
    var done = function(){
      if(el.parentNode) el.parentNode.removeChild(el);
      var cc = seatCenter(seat);
      if(cc){
        var hit = document.createElement("div");
        hit.className = "gdfx-hitburst";
        hit.textContent = "💥";
        hit.style.fontSize = "52px";
        hit.style.left = cc.x + "px";
        hit.style.top = cc.y + "px";
        document.body.appendChild(hit);
        setTimeout(function(){
          if(hit.parentNode) hit.parentNode.removeChild(hit);
        }, 480);
      }
      logEv("hit", { seat:seat, kind:fx.after });
      /* 飞行途中刚出完：不加后遗症 */
      if(isFinished && isFinished(seat)) return;
      applyAftermath(seat, fx);
    };
    if(el.animate){
      var anim = el.animate([
        { transform:"translate(-50%,-50%) rotate(0deg) scale(.7)" },
        { transform:"translate(calc(-50% + " + (dx * 0.5) + "px),calc(-50% + "
            + (dy * 0.5 - 90) + "px)) rotate(200deg) scale(1.1)", offset:0.55 },
        { transform:"translate(calc(-50% + " + dx + "px),calc(-50% + "
            + dy + "px)) rotate(360deg) scale(1)" }
      ], { duration:dur, easing:"cubic-bezier(.3,.6,.4,1)", fill:"forwards" });
      var fired = false;
      anim.onfinish = function(){ if(!fired){ fired = true; done(); } };
      setTimeout(function(){ if(!fired){ fired = true; done(); } }, dur + 120);
    } else {
      el.style.transition = "transform " + dur + "ms ease";
      requestAnimationFrame(function(){
        el.style.transform = "translate(calc(-50% + " + dx + "px),calc(-50% + "
          + dy + "px)) rotate(360deg)";
      });
      setTimeout(done, dur + 30);
    }
  }, delay || 0);
}
function burstParticles(x, y, icons, count){
  if(typeof document === "undefined") return;
  for(var i = 0; i < count; i++){
    var p = document.createElement("div");
    p.className = "gdfx-particle";
    p.textContent = icons[i % icons.length];
    p.style.fontSize = (20 + (i % 3) * 8) + "px";
    p.style.left = x + "px";
    p.style.top = y + "px";
    var a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
    var dist = 90 + Math.random() * 110;
    p.style.setProperty("--dx", Math.cos(a) * dist + "px");
    p.style.setProperty("--dy", Math.sin(a) * dist - 30 + "px");
    p.style.setProperty("--rot", (Math.random() * 260 - 130) + "deg");
    document.body.appendChild(p);
    (function(el){ setTimeout(function(){
      if(el.parentNode) el.parentNode.removeChild(el);
    }, 760); })(p);
  }
}

/* ---------- 牌型三段式：中央大特效 -> 中央爆开 -> 分小特效命中 ---------- */
var centralTimer = 0;
function playCombo(opts){
  opts = opts || {};
  var fx = comboFx(opts.combo);
  if(!fx || typeof document === "undefined") return null;
  var targets = targetsFor(opts.actor, opts.finished);
  var cx = root.innerWidth / 2;
  var cy = Math.max(150, root.innerHeight * 0.36);
  var wrap = document.createElement("div");
  wrap.className = "gdfx-central";
  wrap.setAttribute("data-gdfx-central", fx.kind);
  wrap.style.left = cx + "px";
  wrap.style.top = cy + "px";
  wrap.innerHTML = '<span class="gdfx-big" style="font-size:' + fx.size
    + 'px">' + fx.big + '</span><span class="gdfx-label" style="font-size:'
    + (fx.kind === "bomb" ? 22 : 19) + 'px">' + fx.label + "</span>";
  document.body.appendChild(wrap);
  logEv("central", { kind:fx.kind, tier:fx.tier, targets:targets.slice() });
  fxSound(fx.kind);
  var charge = reduced() ? 260 : 480;
  clearTimeout(centralTimer);
  centralTimer = setTimeout(function(){
    /* 第二段：大特效先在中央爆开 */
    wrap.classList.add("burst");
    var ring = document.createElement("div");
    ring.className = "gdfx-ring";
    ring.style.left = cx + "px";
    ring.style.top = cy + "px";
    ring.style.border = "6px solid " + fx.ring;
    document.body.appendChild(ring);
    setTimeout(function(){
      if(ring.parentNode) ring.parentNode.removeChild(ring);
    }, 600);
    burstParticles(cx, cy, fx.particles,
      fx.kind === "bomb" ? 16 : 10);
    if(fx.kind === "bomb" && (fx.tier === "6" || fx.tier === "7"
        || fx.tier === "kings") && !reduced()){
      var flash = document.createElement("div");
      flash.className = "gdfx-flash";
      document.body.appendChild(flash);
      setTimeout(function(){
        if(flash.parentNode) flash.parentNode.removeChild(flash);
      }, 380);
      if(document.body.animate)
        document.body.animate([
          { transform:"translate(0,0)" }, { transform:"translate(-5px,3px)" },
          { transform:"translate(5px,-3px)" }, { transform:"translate(0,0)" }
        ], { duration:320 });
    }
    logEv("burst", { kind:fx.kind });
    setTimeout(function(){
      if(wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }, 320);
    /* 第三段：爆开约 200ms 后才分出小特效，飞向仍在打的玩家 */
    targets.forEach(function(seat, i){
      flyTo(fx.small, { x:cx, y:cy }, seat, fx, opts.isFinished, 200 + i * 70);
    });
    logEv("split", { kind:fx.kind, count:targets.length });
  }, charge);
  return fx;
}

/* 被命中的真人屏幕：主牌桌区域超大道具糊屏约 1.35 秒 */
var bigScreenEl = null, bigScreenTimer = 0;
function bigScreen(item){
  if(typeof document === "undefined") return;
  if(bigScreenEl && bigScreenEl.parentNode)
    bigScreenEl.parentNode.removeChild(bigScreenEl);
  clearTimeout(bigScreenTimer);
  var el = document.createElement("div");
  el.className = "gdfx-bigscreen gdfx-big-" + item.after;
  el.setAttribute("data-gdfx-bigscreen", item.id);
  var dripColor = { tomato:"rgba(210,45,32,.8)", water:"rgba(60,160,240,.8)",
    tea:"rgba(170,115,50,.8)", egg:"rgba(245,190,35,.85)" }[item.after];
  var inner = "";
  if(item.after === "hammer") inner += '<span class="gdfx-crack">✳</span>';
  if(item.after === "bandage") inner += '<span class="gdfx-cross">✕</span>';
  if(dripColor){
    [12, 30, 52, 71, 88].forEach(function(left, i){
      inner += '<span class="gdfx-drip" style="left:' + left
        + '%;background:' + dripColor + ';animation-delay:' + (i * 0.09)
        + 's"></span>';
    });
  }
  inner += '<span class="gdfx-big-icon">' + item.icon + "</span>"
    + '<span class="gdfx-big-bubble">' + (item.big || item.bubble) + "</span>";
  el.innerHTML = inner;
  document.body.appendChild(el);
  bigScreenEl = el;
  burstParticles(root.innerWidth / 2, root.innerHeight * 0.44,
    item.particles, 18);
  logEv("bigscreen", { item:item.id });
  bigScreenTimer = setTimeout(function(){
    if(el.parentNode) el.parentNode.removeChild(el);
    if(bigScreenEl === el) bigScreenEl = null;
  }, 1400);
}

/* ---------- 嘲讽投掷 ---------- */
function throwTaunt(opts){
  opts = opts || {};
  var item = tauntById(opts.item);
  if(!item || typeof document === "undefined") return null;
  var targets = (opts.targets || []).slice();
  var from = seatCenter(opts.fromSeat);
  var start = from ? { x:from.x, y:from.y }
    : { x:root.innerWidth - 60, y:root.innerHeight * 0.4 };
  var fx = { after:item.after, emoji:item.emoji, bubble:item.bubble, tier:"" };
  fxSound(item.id);
  /* 本机真人被命中：自己屏幕主牌桌区超大糊屏；投掷者不在目标里不触发，
     已出完玩家已被目标过滤、不会触发 */
  if(opts.localSeat != null && targets.indexOf(opts.localSeat) >= 0
      && !(opts.isFinished && opts.isFinished(opts.localSeat))){
    setTimeout(function(){ bigScreen(item); }, reduced() ? 120 : 520);
  }
  targets.forEach(function(seat, i){
    flyTo(item.icon, start, seat, fx, opts.isFinished, i * 90);
  });
  logEv("taunt", { item:item.id, from:opts.fromSeat, targets:targets.slice() });
  return item;
}

/* ---------- 右侧嘲讽面板 ---------- */
var panelState = null; /* {rootEl, getState, onThrow, btn, panel, mode, aiming, cooldownUntil} */
function panelTargets(){
  if(!panelState) return [];
  var st = panelState.getState() || {};
  if(!st.active || st.mySeat == null || st.mySeat < 0) return [];
  return targetsFor(st.mySeat, st.finished);
}
function refreshPanel(){
  if(!panelState) return;
  var st = panelState.getState() || {};
  var targets = panelTargets();
  var visible = !!(panelState.rootEl && panelState.rootEl.isConnected
    && panelState.rootEl.querySelector
    && panelState.rootEl.querySelector("[data-gd-seat]")
    && panelState.rootEl.offsetParent !== null);
  panelState.btn.classList.toggle("hidden", !visible);
  if(!visible){ panelState.panel.classList.add("hidden"); cancelAim(); }
  panelState.btn.disabled = !targets.length;
  panelState.btn.textContent = targets.length ? "😜 嘲讽" : "😜 没人可扔";
  Array.prototype.forEach.call(
    panelState.panel.querySelectorAll(".gdfx-taunt-item"), function(b){
      b.disabled = !targets.length;
    });
  var tip = panelState.panel.querySelector(".gdfx-taunt-tip");
  if(tip) tip.textContent = !targets.length
    ? "没人可扔啦：其他玩家都出完啦。"
    : panelState.mode === "one"
      ? "指定一人：点道具后，再点一位还在打的玩家，只扔他一个。已出完的玩家扔不到。"
      : "扔全部：点道具就同时朝所有还在打的玩家各扔一个。已出完的玩家自动跳过。";
  Array.prototype.forEach.call(
    panelState.panel.querySelectorAll("[data-gdfx-mode]"), function(b){
      b.classList.toggle("on", b.getAttribute("data-gdfx-mode") === panelState.mode);
    });
}
function cancelAim(){
  if(!panelState || !panelState.aiming) return;
  panelState.aiming = null;
  if(panelState.banner && panelState.banner.parentNode)
    panelState.banner.parentNode.removeChild(panelState.banner);
  panelState.banner = null;
  Array.prototype.forEach.call(
    document.querySelectorAll("[data-gd-seat].gdfx-aim"), function(el){
      el.classList.remove("gdfx-aim");
      el.removeEventListener("click", aimClick, true);
    });
}
function aimClick(e){
  if(!panelState || !panelState.aiming) return;
  var el = e.target.closest ? e.target.closest("[data-gd-seat]") : null;
  if(!el) return;
  var seat = +el.getAttribute("data-gd-seat");
  if(panelTargets().indexOf(seat) < 0) return;
  e.preventDefault(); e.stopPropagation();
  var item = panelState.aiming;
  cancelAim();
  doThrow(item, [seat]);
}
function doThrow(itemId, targets){
  var now = Date.now();
  if(panelState && now < panelState.cooldownUntil) return;
  if(panelState) panelState.cooldownUntil = now + 700;
  var st = panelState.getState() || {};
  throwTaunt({ item:itemId, fromSeat:st.mySeat, targets:targets,
    localSeat:st.mySeat,
    isFinished:function(s){
      var cur = panelState.getState() || {};
      return (cur.finished || []).indexOf(s) >= 0;
    } });
  if(panelState.onThrow) panelState.onThrow(itemId, targets.slice());
  refreshPanel();
}
function startAim(itemId){
  cancelAim();
  panelState.aiming = itemId;
  panelState.panel.classList.add("hidden");
  var item = tauntById(itemId);
  var banner = document.createElement("div");
  banner.className = "gdfx-aim-banner";
  banner.innerHTML = "<span>" + item.icon + " 点一位玩家扔" + item.name
    + "</span>";
  var cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "取消";
  cancel.onclick = cancelAim;
  banner.appendChild(cancel);
  document.body.appendChild(banner);
  panelState.banner = banner;
  panelTargets().forEach(function(seat){
    var el = seatEl(seat);
    if(el){
      el.classList.add("gdfx-aim");
      el.addEventListener("click", aimClick, true);
    }
  });
  logEv("aim", { item:itemId, targets:panelTargets() });
}
function mountTaunt(opts){
  if(typeof document === "undefined" || !opts || !opts.rootEl) return;
  if(!panelState){
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "gdfx-taunt-btn hidden";
    btn.setAttribute("aria-label", "打开嘲讽道具面板");
    btn.textContent = "😜 嘲讽";
    var panel = document.createElement("div");
    panel.className = "gdfx-taunt-panel hidden";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "嘲讽道具");
    panel.innerHTML = '<div class="gdfx-taunt-head"><b>😜 嘲讽道具</b>'
      + '<button type="button" class="gdfx-taunt-close" aria-label="关闭">✕</button></div>'
      + '<div class="gdfx-taunt-modes">'
      + '<button type="button" data-gdfx-mode="one">🎯 指定一人</button>'
      + '<button type="button" data-gdfx-mode="all">💥 扔全部</button></div>'
      + '<div class="gdfx-taunt-grid">'
      + TAUNTS.map(function(t){
          return '<button type="button" class="gdfx-taunt-item" data-gdfx-item="'
            + t.id + '" aria-label="扔' + t.name + '"><span class="ic">'
            + t.icon + '</span><span class="nm">' + t.name
            + '</span><span class="free">免费</span></button>';
        }).join("")
      + '</div><div class="gdfx-taunt-tip"></div>';
    document.body.appendChild(btn);
    document.body.appendChild(panel);
    panelState = { rootEl:opts.rootEl, getState:opts.getState,
      onThrow:opts.onThrow, btn:btn, panel:panel, mode:"one",
      aiming:null, banner:null, cooldownUntil:0 };
    btn.addEventListener("click", function(){
      panel.classList.toggle("hidden");
      refreshPanel();
    });
    panel.querySelector(".gdfx-taunt-close").addEventListener("click",
      function(){ panel.classList.add("hidden"); });
    Array.prototype.forEach.call(panel.querySelectorAll("[data-gdfx-mode]"),
      function(b){
        b.addEventListener("click", function(){
          panelState.mode = b.getAttribute("data-gdfx-mode");
          cancelAim();
          refreshPanel();
        });
      });
    Array.prototype.forEach.call(panel.querySelectorAll("[data-gdfx-item]"),
      function(b){
        b.addEventListener("click", function(){
          var itemId = b.getAttribute("data-gdfx-item");
          var targets = panelTargets();
          if(!targets.length) return;
          if(panelState.mode === "all"){
            panel.classList.add("hidden");
            doThrow(itemId, targets);
          } else {
            startAim(itemId);
          }
        });
      });
    document.addEventListener("keydown", function(e){
      if(e.key === "Escape"){ cancelAim(); panel.classList.add("hidden"); }
    });
    setInterval(refreshPanel, 600);
  }
  panelState.rootEl = opts.rootEl;
  panelState.getState = opts.getState;
  panelState.onThrow = opts.onThrow;
  refreshPanel();
}

root.ParkGdFx = {
  playCombo: playCombo,
  throwTaunt: throwTaunt,
  mountTaunt: mountTaunt,
  bigScreen: bigScreen,
  comboKind: comboKind,
  comboFx: comboFx,
  targetsFor: targetsFor,
  tauntById: tauntById,
  TAUNTS: TAUNTS,
  AFTER_MS: AFTER_MS,
  _events: events,
  _refreshPanel: refreshPanel
};
})(typeof window !== "undefined" ? window : globalThis);
