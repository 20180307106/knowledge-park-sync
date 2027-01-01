/* ================= 猜猜我是谁（独立派对游戏，不使用知识包） =================
   每位玩家头顶一张自己看不见、其他人能看见的动物牌（24 种候选、不重复）。
   轮到自己二选一：提是非问题（系统按真实属性回答并记日志）或直接猜。
   猜对完成计分，猜错扣 15 分且本轮结束；每人最多 15 个回合，超限揭晓。
   联机走同桌协议：房主权威 + 种子发牌 + 动作日志重演，断线可恢复；
   自己身份绝不渲染进 DOM（候选板含全部动物名属正常玩法信息）。
   电脑决策只用自己的问答记录 + 能看见的他人身份，不读自己头顶牌。 */
(function(root){
"use strict";
root.ParkTable = root.ParkTable || {};

/* 属性：mammal哺乳 bird鸟 insect昆虫 fly会飞 wings有翅膀 swim会游泳
   water主要生活在水里 legs4四条腿 legs2两条腿 noLegs没腿 horns有角/鹿角
   tail有尾巴 big体型大 small体型小 carn食肉 herb食草 omni杂食 land陆地生活
   beak有喙 longEars长耳朵 stripes条纹 spots斑点 shell有壳 hibernate冬眠
   bw黑白配色 mane鬃毛 pouch育儿袋 */
var ANIMALS = [
  { id:"rabbit",  name:"兔子",   emoji:"🐰", a:{mammal:1,legs4:1,tail:1,small:1,herb:1,land:1,longEars:1} },
  { id:"hippo",   name:"河马",   emoji:"🦛", a:{mammal:1,swim:1,water:1,legs4:1,tail:1,big:1,herb:1} },
  { id:"koala",   name:"考拉",   emoji:"🐨", a:{mammal:1,legs4:1,small:1,herb:1,land:1,pouch:1} },
  { id:"snail",   name:"蜗牛",   emoji:"🐌", a:{noLegs:1,small:1,herb:1,land:1,shell:1} },
  { id:"lion",    name:"狮子",   emoji:"🦁", a:{mammal:1,legs4:1,tail:1,big:1,carn:1,land:1,mane:1} },
  { id:"ladybug", name:"瓢虫",   emoji:"🐞", a:{insect:1,fly:1,wings:1,small:1,carn:1,land:1,spots:1,shell:1} },
  { id:"spider",  name:"蜘蛛",   emoji:"🕷️", a:{small:1,carn:1,land:1} },
  { id:"deer",    name:"驯鹿",   emoji:"🦌", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,horns:1} },
  { id:"croc",    name:"鳄鱼",   emoji:"🐊", a:{swim:1,water:1,legs4:1,tail:1,big:1,carn:1} },
  { id:"rhino",   name:"犀牛",   emoji:"🦏", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,horns:1,noseHorn:1} },
  { id:"mouse",   name:"老鼠",   emoji:"🐭", a:{mammal:1,legs4:1,tail:1,small:1,omni:1,land:1} },
  { id:"zebra",   name:"斑马",   emoji:"🦓", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,stripes:1,bw:1,mane:1} },
  { id:"bee",     name:"蜜蜂",   emoji:"🐝", a:{insect:1,fly:1,wings:1,small:1,herb:1,land:1,stripes:1} },
  { id:"ostrich", name:"鸵鸟",   emoji:"🐦", a:{bird:1,legs2:1,tail:1,big:1,omni:1,land:1,beak:1,wings:1} },
  { id:"peacock", name:"孔雀",   emoji:"🦚", a:{bird:1,fly:1,wings:1,legs2:1,tail:1,omni:1,land:1,beak:1} },
  { id:"chicken", name:"鸡",     emoji:"🐔", a:{bird:1,wings:1,legs2:1,tail:1,small:1,omni:1,land:1,beak:1} },
  { id:"owl",     name:"猫头鹰", emoji:"🦉", a:{bird:1,fly:1,wings:1,legs2:1,tail:1,small:1,carn:1,land:1,beak:1} },
  { id:"gorilla", name:"大猩猩", emoji:"🦍", a:{mammal:1,legs2:1,big:1,herb:1,land:1} },
  { id:"seahorse",name:"海马",   emoji:"🐴", a:{swim:1,water:1,noLegs:1,tail:1,small:1,carn:1} },
  { id:"pig",     name:"猪",     emoji:"🐷", a:{mammal:1,legs4:1,tail:1,omni:1,land:1} },
  { id:"bear",    name:"熊",     emoji:"🐻", a:{mammal:1,legs4:1,tail:1,big:1,omni:1,land:1,hibernate:1} },
  { id:"jelly",   name:"水母",   emoji:"🪼", a:{swim:1,water:1,noLegs:1,small:1,carn:1} },
  { id:"cow",     name:"奶牛",   emoji:"🐄", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,horns:1,spots:1,bw:1} },
  { id:"panda",   name:"大熊猫", emoji:"🐼", a:{mammal:1,legs4:1,tail:1,big:1,herb:1,land:1,bw:1} }
];
var QUESTIONS = [
  { key:"mammal", text:"我是哺乳动物吗？" },
  { key:"bird", text:"我是鸟类吗？" },
  { key:"insect", text:"我是昆虫吗？" },
  { key:"fly", text:"我会飞吗？" },
  { key:"wings", text:"我有翅膀吗？" },
  { key:"swim", text:"我会游泳吗？" },
  { key:"water", text:"我主要生活在水里吗？" },
  { key:"land", text:"我主要在陆地上生活吗？" },
  { key:"legs4", text:"我有四条腿吗？" },
  { key:"legs2", text:"我有两条腿吗？" },
  { key:"noLegs", text:"我没有腿吗？" },
  { key:"horns", text:"我头上有角或鹿角吗？" },
  { key:"noseHorn", text:"我的角长在鼻子上吗？" },
  { key:"tail", text:"我有尾巴吗？" },
  { key:"big", text:"我的体型很大吗？" },
  { key:"small", text:"我的体型很小吗？" },
  { key:"carn", text:"我是肉食动物吗？" },
  { key:"herb", text:"我是草食动物吗？" },
  { key:"omni", text:"我是杂食动物吗？" },
  { key:"beak", text:"我有喙（尖嘴）吗？" },
  { key:"longEars", text:"我有长长的耳朵吗？" },
  { key:"stripes", text:"我身上有条纹吗？" },
  { key:"spots", text:"我身上有斑点吗？" },
  { key:"shell", text:"我有壳吗？" },
  { key:"hibernate", text:"我会冬眠吗？" },
  { key:"bw", text:"我是黑白配色的吗？" },
  { key:"mane", text:"我有鬃毛吗？" },
  { key:"pouch", text:"我有育儿袋吗？" }
];
function animalById(id){ for(var i=0;i<ANIMALS.length;i++) if(ANIMALS[i].id===id) return ANIMALS[i]; return null; }
function questionByKey(k){ for(var i=0;i<QUESTIONS.length;i++) if(QUESTIONS[i].key===k) return QUESTIONS[i]; return null; }
function mulberry32(seed){
  var a = seed >>> 0;
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function escFn(s){
  if(typeof esc === "function") return esc(s);
  return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;")
    .replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function sound(kind){
  try{
    if(localStorage.getItem("park-celebrate-muted") === "1") return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return;
    var ctx = sound._ctx || (sound._ctx = new AC());
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    var f = kind === "good" ? [660,880,990] : kind === "bad" ? [220,180] : [520];
    o.type = "sine";
    f.forEach(function(fr,i){ o.frequency.setValueAtTime(fr, ctx.currentTime + i*0.09); });
    g.gain.setValueAtTime(0.08, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + f.length*0.09 + 0.05);
    o.start(); o.stop(ctx.currentTime + f.length*0.09 + 0.08);
  }catch(e){}
}
var MAX_TURNS = 15;

function createEngine(ctx){
  ctx = ctx || {};
  var seats = (ctx.seats || []).map(function(s,i){
    return { name:String(s.name || ("玩家"+(i+1))), human:!!s.human,
             id:s.id == null ? null : s.id };
  });
  var n = seats.length;
  var mySeat = (typeof ctx.mySeat === "number" && ctx.mySeat >= 0 && ctx.mySeat < n)
    ? Math.floor(ctx.mySeat) : -1;
  var cfg = ctx.cfg || {};
  var turnSec = [0,30,60,90].indexOf(cfg.whoSec|0) >= 0 ? (cfg.whoSec|0) : 60;
  var rng = mulberry32((ctx.seed >>> 0) || 1);
  var deck = ANIMALS.map(function(a){ return a.id; });
  for(var i = deck.length - 1; i > 0; i--){
    var j = Math.floor(rng() * (i + 1)), t = deck[i]; deck[i] = deck[j]; deck[j] = t;
  }
  var identity = deck.slice(0, n); /* seat -> animal id，不重复 */
  var st = seats.map(function(){ return {
    done:false, gaveUp:false, rank:0, questions:0, wrong:0, turns:0,
    asked:{}, qa:[], wrongGuesses:{}, score:0
  }; });
  var current = 0, finishedCount = 0, over = false, log = [];
  var deadline = 0, local = { crossed:{}, guessPick:null, notesOpen:false,
    zoom:false, handover:false, reactFx:null, boardMode:"cross" };
  /* crossed 按视角座位分别存（同屏每人一份笔记） */
  var crossedBy = seats.map(function(){ return {}; });
  function viewSeat(){ return cfg.sameScreen ? current : mySeat; }
  function armTimer(){ deadline = turnSec > 0 && !over ? Date.now() + turnSec*1000 : 0; }
  armTimer();
  function nextSeat(from){
    for(var k = 1; k <= n; k++){
      var s = (from + k) % n;
      if(!st[s].done) return s;
    }
    return -1;
  }
  function finishSeat(seat, correct){
    st[seat].done = true;
    st[seat].gaveUp = !correct;
    finishedCount++;
    if(correct){
      st[seat].rank = finishedCount;
      var rankBonus = [30,20,10,5,0,0][finishedCount-1] || 0;
      st[seat].score = Math.max(20, 120 - st[seat].questions*10
        - st[seat].wrong*15) + rankBonus;
    } else {
      st[seat].score = Math.max(0, 30 - st[seat].wrong*15);
    }
    if(finishedCount >= n){ over = true; current = -1; deadline = 0; }
    else { current = nextSeat(seat); armTimer(); }
    local.guessPick = null;
    if(cfg.sameScreen && !over && seats[current].human) local.handover = true;
  }
  function passTurn(seat){
    st[seat].turns++;
    if(st[seat].turns >= MAX_TURNS){
      log.push({ seat:seat, kind:"giveup",
        text:seats[seat].name + " 用完 " + MAX_TURNS + " 个回合，揭晓！" });
      finishSeat(seat, false);
      return;
    }
    current = nextSeat(seat);
    armTimer();
    local.guessPick = null;
    if(cfg.sameScreen && !over && seats[current].human) local.handover = true;
  }
  function apply(action){
    if(over || !action || action.seat !== current) return false;
    var seat = action.seat, s = st[seat];
    if(action.t === "ask"){
      var q = questionByKey(action.q);
      if(!q || s.asked[action.q]) return false;
      s.asked[action.q] = 1; s.questions++;
      var ans = !!animalById(identity[seat]).a[action.q];
      s.qa.push({ q:action.q, text:q.text, ans:ans });
      log.push({ seat:seat, kind:"ask",
        text:seats[seat].name + " 问：「" + q.text + "」→ " + (ans ? "是 ✅" : "不是 ❌") });
      sound(ans ? "good" : "bad");
      passTurn(seat);
      return true;
    }
    if(action.t === "guess"){
      var g = animalById(action.animal);
      if(!g || s.wrongGuesses[action.animal]) return false;
      if(action.animal === identity[seat]){
        log.push({ seat:seat, kind:"win",
          text:"🎉 " + seats[seat].name + " 猜对了，就是「" + g.name + "」！" });
        sound("good");
        finishSeat(seat, true);
      } else {
        s.wrong++; s.wrongGuesses[action.animal] = 1;
        log.push({ seat:seat, kind:"wrong",
          text:seats[seat].name + " 猜「" + g.name + "」……不对，扣 15 分。" });
        sound("bad");
        passTurn(seat);
      }
      return true;
    }
    if(action.t === "timeout"){
      log.push({ seat:seat, kind:"timeout",
        text:"⏰ " + seats[seat].name + " 超时，跳过这一回合。" });
      passTurn(seat);
      return true;
    }
    return false;
  }
  /* 电脑候选集：只用自己的问答 + 看得见的他人身份 + 猜错记录 */
  function candidates(seat){
    var s = st[seat];
    return ANIMALS.filter(function(a){
      if(s.wrongGuesses[a.id]) return false;
      for(var i = 0; i < n; i++)
        if(i !== seat && identity[i] === a.id) return false;
      return s.qa.every(function(r){ return !!a.a[r.q] === r.ans; });
    });
  }
  function aiAction(){
    if(over || current < 0) return null;
    var seat = current, s = st[seat], cands = candidates(seat);
    if(!cands.length) return { t:"ask", seat:seat, q:"mammal" };
    if(cands.length === 1 || (cands.length === 2 && s.questions >= 5)
        || s.turns >= MAX_TURNS - 1)
      return { t:"guess", seat:seat, animal:cands[0].id };
    var best = null, bestScore = -1;
    QUESTIONS.forEach(function(q){
      if(s.asked[q.key]) return;
      var yes = cands.filter(function(a){ return a.a[q.key]; }).length;
      if(yes === 0 || yes === cands.length) return;
      var score = Math.min(yes, cands.length - yes);
      if(score > bestScore){ bestScore = score; best = q; }
    });
    if(!best) return { t:"guess", seat:seat, animal:cands[0].id };
    return { t:"ask", seat:seat, q:best.key };
  }
  function done(){
    if(!over) return null;
    var order = seats.map(function(_,i){ return i; }).sort(function(a,b){
      return st[b].score - st[a].score || st[a].questions - st[b].questions;
    });
    var lines = order.map(function(seat,i){
      var a = animalById(identity[seat]);
      return "第 " + (i+1) + " 名 " + seats[seat].name + "：头顶是 "
        + a.emoji + "「" + a.name + "」· 提问 " + st[seat].questions
        + " 次 · 猜错 " + st[seat].wrong + " 次 · ★" + st[seat].score
        + (st[seat].gaveUp ? "（未猜出）" : "");
    });
    return { title:"🎭 猜猜我是谁 · 结算",
      scores:st.map(function(s){ return s.score; }), lines:lines };
  }
  /* ---------- 渲染 ---------- */
  var lastPanel = null, lastSend = null, tickTimer = null;
  function seatCard(seat){
    var vs = viewSeat(), a = animalById(identity[seat]), s = st[seat];
    var isMe = seat === vs, hide = isMe && !s.done && !over;
    var card = hide
      ? '<div class="who-forehead unknown" aria-label="你头顶的动物牌，未知">❓</div>'
        + '<div class="who-seat-animal">？？？</div>'
      : '<div class="who-forehead">' + a.emoji + '</div>'
        + '<div class="who-seat-animal">' + escFn(a.name) + '</div>';
    return '<div class="who-seat' + (seat === current && !over ? " now" : "")
      + (s.done ? " done" : "") + '" data-who-seat="' + seat + '">'
      + card
      + '<div class="who-seat-name">' + escFn(seats[seat].name)
      + (isMe ? "（我）" : "") + (seats[seat].human ? "" : " 🤖") + '</div>'
      + '<div class="who-seat-meta">'
      + (s.done ? (s.gaveUp ? "未猜出" : "已猜对 🏆") + " · ★" + s.score
                : "提问 " + s.questions + " · 猜错 " + s.wrong)
      + '</div></div>';
  }
  function render(el, sendAction){
    lastPanel = el; lastSend = sendAction;
    var vs = viewSeat();
    var myTurn = !over && current >= 0 && seats[current].human
      && (cfg.sameScreen || current === mySeat) && !local.handover;
    var remain = deadline ? Math.max(0, Math.ceil((deadline - Date.now())/1000)) : null;
    var crossed = crossedBy[vs >= 0 ? vs : 0] || {};
    var remainCount = ANIMALS.filter(function(a){ return !crossed[a.id]; }).length;
    var board = ANIMALS.map(function(a){
      var off = !!crossed[a.id];
      return '<button type="button" class="who-tile' + (off ? " off" : "")
        + (local.guessPick === a.id ? " pick" : "") + '" data-who-tile="' + a.id
        + '" aria-pressed="' + (off ? "true" : "false") + '">'
        + '<span class="who-tile-emoji">' + a.emoji + '</span>'
        + '<span>' + escFn(a.name) + '</span></button>';
    }).join("");
    var askBtns = QUESTIONS.filter(function(q){
      return vs >= 0 && !st[vs].asked[q.key];
    }).map(function(q){
      return '<button type="button" class="who-q" data-who-ask="' + q.key + '"'
        + (myTurn ? "" : " disabled") + '>' + escFn(q.text) + '</button>';
    }).join("");
    var myQa = vs >= 0 ? st[vs].qa.map(function(r){
      return '<div class="who-qa-row"><span>' + escFn(r.text) + '</span><b class="'
        + (r.ans ? "yes" : "no") + '">' + (r.ans ? "是 ✅" : "不是 ❌") + '</b></div>';
    }).join("") : "";
    var logHtml = log.slice(-8).map(function(l){
      return '<div class="who-log-row">' + escFn(l.text) + '</div>';
    }).join("");
    el.innerHTML =
      '<div class="who-wrap">'
      + '<div class="who-top"><span class="who-turn">'
      + (over ? "🏁 本局结束"
          : "🎭 " + escFn(seats[current].name) + " 正在"
            + (seats[current].human ? "提问 / 猜测" : "思考…"))
      + '</span>'
      + (remain != null && !over
          ? '<span class="who-clock' + (remain <= 10 ? " low" : "")
            + '" data-who-clock>' + remain + ' 秒</span>' : "")
      + '<span class="who-sub">独立派对游戏 · 不使用知识包</span></div>'
      + (local.reactFx ? '<div class="who-react-fx">' + escFn(local.reactFx) + '</div>' : "")
      + '<div class="who-seats">' + seats.map(function(_,i){ return seatCard(i); }).join("") + '</div>'
      + '<div class="who-board-head"><b>候选动物牌</b>'
      + '<span>剩余候选 ' + remainCount + ' / 24 · 点牌划掉/恢复（个人笔记）</span>'
      + '<span class="who-tools">'
      + '<button type="button" class="btn ghost sm" data-who-mode="cross" aria-pressed="'
      + (local.boardMode === "cross") + '">✏️ 划掉模式</button>'
      + '<button type="button" class="btn ghost sm" data-who-mode="guess" aria-pressed="'
      + (local.boardMode === "guess") + '">🎯 猜测模式</button>'
      + '<button type="button" class="btn ghost sm" data-who-notes>📝 笔记</button>'
      + '<button type="button" class="btn ghost sm" data-who-zoom>🔍 放大看牌</button>'
      + '</span></div>'
      + '<div class="who-board">' + board + '</div>'
      + (local.notesOpen
          ? '<div class="who-notes"><h4>📝 我的问答笔记</h4>'
            + (myQa || '<p class="hint">还没提过问题。</p>')
            + '<h4>牌桌动态</h4>' + (logHtml || '<p class="hint">暂无。</p>') + '</div>'
          : '<div class="who-log">' + logHtml + '</div>')
      + '<div class="who-actions">'
      + (over ? '<p class="hint">结算中…</p>'
        : myTurn
          ? '<div class="who-act-head">轮到你了：提一个是非问题，或直接猜你是谁</div>'
            + '<div class="who-qs">' + askBtns + '</div>'
            + '<div class="who-guess-row">'
            + '<span>' + (local.guessPick
                ? "已选「" + escFn(animalById(local.guessPick).name) + "」"
                : "切到🎯猜测模式点候选牌选中，再点猜测") + '</span>'
            + '<button type="button" class="btn rose" data-who-guess'
            + (local.guessPick ? "" : " disabled") + '>🎯 猜我就是它</button></div>'
            + '<p class="hint">猜对按提问数计分（问得越少分越高），猜错扣 15 分并轮到下一位；每人最多 ' + MAX_TURNS + ' 个回合。</p>'
          : '<p class="hint">' + (current >= 0
              ? "等 " + escFn(seats[current].name) + " 行动…你可以先划掉候选牌做笔记。"
              : "") + '</p>')
      + '<div class="who-reacts"><span>表情</span>'
      + ["😂","👏","🤔","🎉","😱"].map(function(e){
          return '<button type="button" class="who-react" data-who-react="'
            + e + '" aria-label="发送表情 ' + e + '">' + e + '</button>';
        }).join("") + '</div>'
      + '</div>'
      + (local.zoom
          ? '<div class="who-zoom-mask" data-who-zoom-close><div class="who-zoom">'
            + '<h3>候选动物牌（点任意处关闭）</h3><div class="who-board big">' + board
            + '</div></div></div>' : "")
      + (local.handover && !over
          ? '<div class="who-handover"><div class="who-handover-card">'
            + '<div class="who-handover-emoji">🎭</div>'
            + '<h3>请把设备传给 ' + escFn(seats[current].name) + '</h3>'
            + '<p>其他人请不要偷看哦——你的动物牌只有别人能看见。</p>'
            + '<button type="button" class="btn rose" data-who-ready>我是 '
            + escFn(seats[current].name) + '，开始</button></div></div>' : "")
      + '</div>';
    bind(el, sendAction);
    startTick(el, sendAction);
  }
  function bind(el, sendAction){
    el.querySelectorAll("[data-who-tile]").forEach(function(b){
      b.onclick = function(){
        var vs = viewSeat(); if(vs < 0) return;
        var id = b.dataset.whoTile;
        if(local.boardMode === "guess"){
          local.guessPick = local.guessPick === id ? null : id;
        } else {
          crossedBy[vs][id] = !crossedBy[vs][id];
          if(!crossedBy[vs][id]) delete crossedBy[vs][id];
          if(local.guessPick === id && crossedBy[vs][id]) local.guessPick = null;
        }
        render(el, sendAction);
      };
    });
    el.querySelectorAll("[data-who-ask]").forEach(function(b){
      b.onclick = function(){ sendAction({ t:"ask", seat:current, q:b.dataset.whoAsk }); };
    });
    var gb = el.querySelector("[data-who-guess]");
    if(gb) gb.onclick = function(){
      if(local.guessPick)
        sendAction({ t:"guess", seat:current, animal:local.guessPick });
    };
    el.querySelectorAll("[data-who-mode]").forEach(function(b){
      b.onclick = function(){ local.boardMode = b.dataset.whoMode; render(el, sendAction); };
    });
    var nb = el.querySelector("[data-who-notes]");
    if(nb) nb.onclick = function(){ local.notesOpen = !local.notesOpen; render(el, sendAction); };
    var zb = el.querySelector("[data-who-zoom]");
    if(zb) zb.onclick = function(){ local.zoom = true; render(el, sendAction); };
    var zm = el.querySelector("[data-who-zoom-close]");
    if(zm) zm.onclick = function(){ local.zoom = false; render(el, sendAction); };
    var rb = el.querySelector("[data-who-ready]");
    if(rb) rb.onclick = function(){
      local.handover = false; armTimer(); render(el, sendAction);
    };
    el.querySelectorAll("[data-who-react]").forEach(function(b){
      b.onclick = function(){
        var e = b.dataset.whoReact;
        showReact((viewSeat() >= 0 ? seats[viewSeat()].name : "观众") + " " + e);
        if(cfg.onReact) cfg.onReact(e);
      };
    });
  }
  function showReact(text){
    local.reactFx = text;
    if(lastPanel && lastSend) render(lastPanel, lastSend);
    setTimeout(function(){
      local.reactFx = null;
      if(lastPanel && lastSend && document.body.contains(lastPanel))
        render(lastPanel, lastSend);
    }, 1800);
  }
  function startTick(el, sendAction){
    if(tickTimer) clearInterval(tickTimer);
    if(over || !deadline) return;
    tickTimer = setInterval(function(){
      if(!document.body.contains(el)){ clearInterval(tickTimer); return; }
      var remain = Math.max(0, Math.ceil((deadline - Date.now())/1000));
      var clock = el.querySelector("[data-who-clock]");
      if(clock){
        clock.textContent = remain + " 秒";
        clock.classList.toggle("low", remain <= 10);
      }
      if(remain <= 0 && !over && current >= 0 && !local.handover){
        clearInterval(tickTimer);
        if(cfg.onTimeout) cfg.onTimeout(current);
      }
    }, 250);
  }
  if(cfg.sameScreen && seats[0].human) local.handover = true;
  return {
    apply: apply,
    actor: function(){ return over ? -1 : current; },
    aiAction: aiAction,
    done: done,
    progressText: function(){
      return "已猜对 " + st.filter(function(s){ return s.done && !s.gaveUp; }).length
        + "/" + n + " 人";
    },
    myScore: function(){ return mySeat >= 0 ? st[mySeat].score : 0; },
    render: render,
    showReact: showReact,
    /* 测试/调试用（不渲染到 UI） */
    _state: function(){
      return { identity:identity.slice(), current:current, over:over,
        st:st.map(function(s){ return { done:s.done, gaveUp:s.gaveUp,
          questions:s.questions, wrong:s.wrong, turns:s.turns, score:s.score,
          qa:s.qa.slice() }; }),
        candidates:function(seat){
          return candidates(seat).map(function(a){ return a.id; });
        } };
    }
  };
}
root.ParkTable.whoami = createEngine;
root.ParkWhoAmI = { ANIMALS:ANIMALS, QUESTIONS:QUESTIONS,
  animalById:animalById, create:createEngine };

/* ---------- 本地模式：单人（你+3电脑）/ 同屏（2-4真人轮流交接） ---------- */
function startLocal(mp){
  var panel = document.querySelector("#gamePanel");
  var seats, mySeat = 0, sameScreen = false;
  if(mp){
    sameScreen = true;
    seats = (window.state && state.players && state.players.length
      ? state.players : [{name:"玩家1"},{name:"玩家2"}])
      .map(function(p){ return { name:p.name, human:true, id:null }; });
  } else {
    var aiNames = ["兔子·跳跳","熊猫·圆圆","浣熊·阿浣"];
    seats = [{ name:(window.state && state.myName) || "我", human:true, id:null }]
      .concat(aiNames.map(function(nm){ return { name:nm + "（电脑）", human:false, id:null }; }));
  }
  var engine = createEngine({ seed:Math.floor(Math.random()*4294967295),
    seats:seats, mySeat:mySeat,
    cfg:{ sameScreen:sameScreen, whoSec:60,
      onTimeout:function(seat){ act({ t:"timeout", seat:seat }); } } });
  function act(action){
    if(!engine.apply(action)) return;
    engine.render(panel, act);
    var d = engine.done();
    if(d){
      if(typeof showResult === "function")
        showResult(panel, d.title, d.scores[mySeat] || 0, d.lines,
          function(){ startLocal(mp); });
      return;
    }
    maybeAI();
  }
  function maybeAI(){
    var actor = engine.actor();
    if(actor < 0 || seats[actor].human) return;
    setTimeout(function(){
      if(!document.body.contains(panel)) return;
      var a = engine.aiAction();
      if(a) act(a);
    }, 900);
  }
  engine.render(panel, act);
  maybeAI();
}
root.gameWhoAmI = function(){ startLocal(false); };
root.gameWhoAmIMP = function(){ startLocal(true); };
})(window);
