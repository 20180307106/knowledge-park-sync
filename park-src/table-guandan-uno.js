/* ================= 联机同桌牌局引擎：掼蛋 + UNO =================
   真人同桌同一局，空位电脑补。架构：房主权威 + 种子 + 动作日志重演。
   每端用同一种子建引擎，发牌/洗牌/洗弃牌堆只走种子 RNG（mulberry32），
   房主广播每个已生效动作，各端 apply() 重演，状态必然一致。
   AI 动作由房主 aiAction() 算好后同样广播（AI 内部可用 Math.random，
   因为广播的是动作本身）。手牌各端本地推导，UI 只显示自己手牌，
   他人只显示张数。
   依赖全局纯函数（游客版已有，本文件在其后加载）：
     GD_SUITS / gdRankLabel / gdIsWild / gdInterpret / gdBeats /
     gdAIChoose / gdSortHand / esc / toast
   接口：ParkTable.guandan(ctx) / ParkTable.uno(ctx) -> engine
     ctx = { seed, seats:[{name,human,id}]x4, mySeat, cfg }
     engine = { apply, actor, aiAction, done, progressText, myScore, render }
   动作均为 JSON 可序列化对象，且带 seat 字段标明行动座位：
     掼蛋 {t:'play',seat,ids:[牌id...]} / {t:'pass',seat}
          {t:'next',seat:房主座位} 排行榜后下一局
          {t:'tribute',seat,id} 进贡（id 须为手中最大非逢人配）
          {t:'return',seat,id} 还贡（id 须为不超过 10 的非逢人配，
          无此牌才可还最小牌；不能把刚收到的贡牌原样退回）
          {t:'quiz',seat,choice} 知识答题版：规则按单局锁定——轻松版
          每单局每人最多答 3 道、随机时机触发，旧版每回合答题（部署
          前已开局的房间本局打完旧规则，下一局由房主在 {t:'next',
          quizRule} 中广播切换；未知字段旧客户端忽略不崩）。答题 30 秒
          倒计时房主权威计时，答对直接出牌，答错/超时自动不要轮转
     UNO  {t:'play',seat,id,color?,uno?} / {t:'draw',seat} / {t:'pass',seat}
*/
(function(root){
"use strict";
root.ParkTable = root.ParkTable || {};

/* ---------- 通用小工具 ---------- */
function mulberry32(seed){
  var a = seed >>> 0;
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffleWith(rng, arr){
  for(var i = arr.length - 1; i > 0; i--){
    var j = Math.floor(rng() * (i + 1));
    var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  return arr;
}
function escFn(s){
  if(typeof esc === "function") return esc(s);
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function toastFn(msg){ if(typeof toast === "function") toast(msg); }
function normCtx(ctx){
  ctx = ctx || {};
  var seats = [];
  for(var i = 0; i < 4; i++){
    var s = (ctx.seats && ctx.seats[i]) || {};
    seats.push({
      name: String(s.name || ("座位" + (i + 1))),
      human: !!s.human,
      id: s.id == null ? null : s.id
    });
  }
  var mySeat = (typeof ctx.mySeat === "number" && ctx.mySeat >= 0 && ctx.mySeat < 4)
    ? Math.floor(ctx.mySeat) : 0;
  return { seed: (ctx.seed >>> 0) || 1, seats: seats, mySeat: mySeat, cfg: ctx.cfg || {} };
}
var BOX = "background:var(--surface,#fff);border:1px solid var(--border,#ddd);"
  + "border-radius:14px;padding:10px 12px;";
var BTN = "cursor:pointer;border-radius:999px;padding:8px 18px;font-size:15px;"
  + "border:1px solid var(--border,#ccc);background:var(--surface,#fff);"
  + "color:var(--text,#222);";
var BTN_MAIN = BTN + "background:var(--sage,#5f7d5a);color:var(--on-sage,#fff);"
  + "border-color:transparent;font-weight:700;";
function seatTag(seat, mySeat, teamGame){
  if(seat === mySeat) return "我";
  if(teamGame) return (seat % 2 === mySeat % 2) ? "队友" : "对手";
  var rel = (seat - mySeat + 4) % 4;
  return rel === 1 ? "下家" : rel === 2 ? "对家" : "上家";
}

/* 手牌强度评估（均衡发牌用）：大牌/王/级牌/逢人配 + 炸弹潜力 */
root.ParkTable.guandanStrength = function(hand, level){
  var score = 0, counts = {};
  hand.forEach(function(c){
    if(c.j === 2) score += 14;
    else if(c.j === 1) score += 11;
    else if(c.r === level) score += 9 + (c.s === 1 ? 2 : 0);
    else score += ({14:7,13:5.5,12:4,11:3,10:2,9:1.2,8:.8,7:.5,6:.3,
      5:.2,4:.1,3:.05,2:0})[c.r] || 0;
    if(!c.j) counts[c.r] = (counts[c.r] || 0) + 1;
  });
  Object.keys(counts).forEach(function(r){
    var n = counts[r];
    if(n >= 4) score += (n - 3) * 7;
    else if(n === 3) score += 2;
    else if(n === 2) score += .8;
  });
  var big = hand.filter(function(c){ return c.j === 2; }).length;
  var small = hand.filter(function(c){ return c.j === 1; }).length;
  if(big === 2) score += 6;
  if(small === 2) score += 4;
  return score;
};

/* ================= 掼蛋 =================
   4 座位两队（0&2 / 1&3），两副牌 108 张每人 27 张，级牌从 2 开始
   （cfg.startLevel 可改起始级数，cfg.maxRounds 可限制局数，0=打到过 A）。
   领出任意牌型，跟牌同型更大或炸弹管，不要则过；一圈都不要后最后
   出牌者领出，若其已出完则队友接风。双下或三人出完定名次。
   升级：头游队友二游升 3、三游升 2、末游升 1。在 A 局由打 A 的队伍
   获胜升级即总冠军终局。每局得分：名次 800/500/250/100 + 胜队升级
   奖励 gain*50 + 炸弹每次 40，累计到 scores。
   每单局结束先进入排行榜阶段（头游/二游/三游/末游、升级结果、下一局
   进贡关系预告），房主点「下一局」发 {t:'next'} 后发牌并进入进贡阶段：
   首局无贡；单下末游向头游进贡最大牌（逢人配不上贡），头游还一张
   不超过 10 的牌，末游先出；双下末游贡头游、三游贡二游，各自还贡，
   末游先出；进贡方合计握有双大王则抗贡免贡（双下两人合计判断），
   头游先出。贡牌/还牌为公开信息，动作经房主广播各端重演。 */
root.ParkTable.guandan = function(rawCtx){
  var ctx = normCtx(rawCtx);
  var seats = ctx.seats, mySeat = ctx.mySeat;
  var rng = mulberry32(ctx.seed);
  var startLevel = Math.min(14, Math.max(2, ctx.cfg.startLevel || 2));
  var maxRounds = Math.max(0, ctx.cfg.maxRounds || 0);
  var PLACE_PTS = [0, 800, 500, 250, 100];
  var PLACE_NAME = ["", "头游", "二游", "三游", "末游"];

  var teamLevels = [startLevel, startLevel], levelTeam = 0, level = startLevel;
  var roundNo = 0, leaderSeat = 0;
  var hands = [[], [], [], []], finished = [], lastPlay = null;
  var lastActions = [null, null, null, null];
  var current = 0, passes = 0, playsThisRound = 0;
  var roundBombs = [0, 0, 0, 0], scores = [0, 0, 0, 0];
  var over = false, championTeam = -1, lastRound = null;
  var hostSeat = (typeof ctx.cfg.hostSeat === "number"
      && ctx.cfg.hostSeat >= 0 && ctx.cfg.hostSeat < 4)
    ? Math.floor(ctx.cfg.hostSeat)
    : Math.max(0, seats.findIndex(function(x){ return x.human; }));
  /* 阶段机：play 出牌 / board 本局排行榜（等房主下一局）/ tribute 进贡还贡 */
  var phase = "play", prevOrder = null;
  /* 知识答题掼蛋：cfg.quiz=1 时每单局每人最多答 3 道，随机时机触发
     （30 秒倒计时，房主权威计时、超时广播 choice=-1）；题目
     cfg.questions 由房间层按种子+知识包生成，各端一致，答题动作
     广播重演。触发排期在每局发牌时由种子 RNG 为每人预排 3 个
     「自己的第几个回合」触发点（第 2–5 / 8–13 / 15–21 回合各随机
     一个，分布在前中后段、不挤开局也不拖局末），各端推导一致、
     断线重演可恢复；答满 3 道后本局回合直接正常出牌。 */
  var quizMode = !!(ctx.cfg.quiz && Array.isArray(ctx.cfg.questions)
    && ctx.cfg.questions.length);
  var quizIdx = 0, quizPending = false, quizLast = null;
  var quizStats = [0, 1, 2, 3].map(function(){ return { right: 0, wrong: 0 }; });
  /* 规则版本按单局锁定：cfg.quizRule='light3' 轻松版（每人最多 3 道
     随机出题）；缺省/'every' 为旧版每回合答题——部署前已开局的房间
     cfg 无此字段，刷新重连重演旧日志仍按旧规则打完本局，下一局由
     房主在 next 动作里广播 quizRule 切换（全员新版才切轻松版）。 */
  var quizRule = ctx.cfg.quizRule === "light3" ? "light3" : "every";
  var quizCount = [0, 0, 0, 0];   /* 本局每人已答道数（轻松版上限 3） */
  var quizTurnNo = [0, 0, 0, 0];  /* 本局每人已轮到的回合数 */
  var quizSchedule = [[], [], [], []];
  function quizQuestion(){
    return quizMode ? ctx.cfg.questions[quizIdx % ctx.cfg.questions.length] : null;
  }
  function resetQuizRound(){
    quizCount = [0, 0, 0, 0];
    quizTurnNo = [0, 0, 0, 0];
    if(!quizMode || quizRule !== "light3"){
      quizSchedule = [[], [], [], []]; return; }
    quizSchedule = [0, 1, 2, 3].map(function(){
      return [2 + Math.floor(rng() * 4),
              8 + Math.floor(rng() * 6),
              15 + Math.floor(rng() * 7)];
    });
  }
  function beginTurn(){
    quizPending = false;
    if(!quizMode || phase !== "play" || over) return;
    if(finished.indexOf(current) >= 0) return;
    quizTurnNo[current]++;
    if(quizRule === "every"){
      quizCount[current]++;
      quizPending = true;
    } else if(quizCount[current] < 3
        && quizSchedule[current].indexOf(quizTurnNo[current]) >= 0){
      quizCount[current]++;
      quizPending = true;
    }
  }
  var tributePairs = [], tributeStep = 0, tributeLog = [], tributeAnti = false;
  var prevWeakest = -1, dealTries = 1; /* 均衡发牌：防同一玩家连续烂牌 */
  var selected = {}, hintNote = "";
  var celebratedRound = -1;
  var lastEl = null, lastSend = null;

  function teamOf(s){ return s % 2; }
  function activeSeats(){
    return [0, 1, 2, 3].filter(function(s){ return finished.indexOf(s) < 0; });
  }
  function nextActive(from){
    for(var k = 1; k <= 4; k++){
      var s = (from + k) % 4;
      if(finished.indexOf(s) < 0) return s;
    }
    return from;
  }
  function placements(){
    if(finished.length === 3) return finished.concat(activeSeats());
    if(finished.length === 2 && teamOf(finished[0]) === teamOf(finished[1])){
      var rest = activeSeats().sort(function(a, b){
        return hands[a].length - hands[b].length || a - b;
      });
      return finished.concat(rest);
    }
    return null;
  }
  function targetCombo(){
    return (lastPlay && lastPlay.seat !== current) ? lastPlay.combo : null;
  }
  /* gdPick 不在可用全局里，用 gdInterpret+gdBeats 自行实现同样的取法：
     跟牌取刚好能管上的最弱解释，领出取最强解释 */
  function pickCombo(cards, target){
    var opts = gdInterpret(cards, level);
    if(!opts.length) return null;
    if(target){
      var win = opts.filter(function(o){ return gdBeats(o, target); });
      if(!win.length) return null;
      win.sort(function(x, y){
        return ((x.bomb ? 1 : 0) - (y.bomb ? 1 : 0))
          || (x.bomb - y.bomb) || (x.main - y.main);
      });
      return win[0];
    }
    opts.sort(function(x, y){
      return ((y.bomb ? 1 : 0) - (x.bomb ? 1 : 0))
        || (y.bomb - x.bomb) || (y.main - x.main);
    });
    return opts[0];
  }
  function cardName(c){
    var suits = (typeof GD_SUITS !== "undefined") ? GD_SUITS
      : ["♠", "♥", "♣", "♦"];
    if(c.j) return c.j === 2 ? "大王" : "小王";
    return suits[c.s] + gdRankLabel(c.r) + (gdIsWild(c, level) ? "（逢人配）" : "");
  }
  function cardValue(c){
    if(c.j === 2) return 17;
    if(c.j === 1) return 16;
    if(c.r === level) return 15;
    return c.r;
  }
  /* 进贡牌：手中最大的一张，逢人配不上贡 */
  function tributeCardOf(seat){
    var best = null;
    hands[seat].forEach(function(c){
      if(gdIsWild(c, level)) return;
      if(!best || cardValue(c) > cardValue(best)) best = c;
    });
    return best;
  }
  /* 还贡候选：不超过 10 的非逢人配（不含刚收到的贡牌）；没有则全部非逢人配 */
  function returnCandidates(seat, excludeId){
    var pool = hands[seat].filter(function(c){
      return c.id !== excludeId && !gdIsWild(c, level);
    });
    var small = pool.filter(function(c){ return !c.j && c.r <= 10; });
    return small.length ? small : pool;
  }
  function aiReturnCard(seat, excludeId){
    var cands = returnCandidates(seat, excludeId).slice();
    cands.sort(function(a, b){ return cardValue(a) - cardValue(b); });
    return cands[0] || null;
  }
  function tributePreview(order){
    if(!order) return "";
    var dbl = teamOf(order[0]) === teamOf(order[1]);
    if(dbl) return "下一局双下进贡：" + seats[order[3]].name + "（末游）向 "
      + seats[order[0]].name + "（头游）进贡、" + seats[order[2]].name
      + "（三游）向 " + seats[order[1]].name + "（二游）进贡；进贡方合计"
      + "握有双大王则抗贡免贡，由头游先出，否则末游先出。";
    return "下一局进贡：" + seats[order[3]].name + "（末游）向 "
      + seats[order[0]].name + "（头游）进贡最大牌（逢人配不上贡），头游"
      + "还一张不超过 10 的牌；末游握有双大王则抗贡免贡、由头游先出，"
      + "否则末游先出。";
  }
  function setupTribute(){
    tributeLog = []; tributeAnti = false; tributePairs = []; tributeStep = 0;
    if(!prevOrder){ phase = "play"; current = leaderSeat; beginTurn(); return; }
    var head = prevOrder[0], second = prevOrder[1],
        third = prevOrder[2], last = prevOrder[3];
    var dbl = teamOf(head) === teamOf(second);
    var givers = dbl ? [last, third] : [last];
    var bigJokers = 0;
    givers.forEach(function(seat){
      hands[seat].forEach(function(c){ if(c.j === 2) bigJokers++; });
    });
    if(bigJokers >= 2){
      tributeAnti = true;
      tributeLog.push({ anti: true, givers: givers.slice(), head: head });
      phase = "play"; current = head; leaderSeat = head;
      beginTurn();
      return;
    }
    tributePairs = dbl
      ? [{ from: last, to: head, stage: "tribute", giveId: null },
         { from: third, to: second, stage: "tribute", giveId: null }]
      : [{ from: last, to: head, stage: "tribute", giveId: null }];
    phase = "tribute";
    current = tributePairs[0].from;
  }
  function deal(){
    roundNo++;
    level = teamLevels[levelTeam];
    var deck = [], id = 0, d, s, r;
    for(d = 0; d < 2; d++){
      for(s = 0; s < 4; s++)
        for(r = 2; r <= 14; r++) deck.push({ id: id++, r: r, s: s, j: 0 });
      deck.push({ id: id++, r: 0, s: 0, j: 1 });
      deck.push({ id: id++, r: 0, s: 0, j: 2 });
    }
    /* 均衡洗牌：每局重新随机洗牌（种子 RNG 续流，各端确定性一致）；
       四家强度极差过大、或上一局最弱的玩家这局又明显垫底，就重洗，
       直到好坏参半（最多 60 次取最均衡的一副） */
    var bestHands = null, bestRange = Infinity;
    dealTries = 0;
    for(var attempt = 0; attempt < 60; attempt++){
      dealTries++;
      shuffleWith(rng, deck);
      var cand = [0, 1, 2, 3].map(function(i){
        return deck.slice(i * 27, i * 27 + 27);
      });
      var strengths = cand.map(function(h){
        return root.ParkTable.guandanStrength(h, level);
      });
      var mean = strengths.reduce(function(a, b){ return a + b; }, 0) / 4;
      var range = Math.max.apply(null, strengths)
        - Math.min.apply(null, strengths);
      if(range < bestRange){ bestRange = range; bestHands = cand; }
      var weakest = strengths.indexOf(Math.min.apply(null, strengths));
      var balanced = range <= 32
        && Math.min.apply(null, strengths) >= mean - 20
        && Math.max.apply(null, strengths) <= mean + 20
        && !(weakest === prevWeakest && strengths[weakest] < mean - 8);
      if(balanced){ bestHands = cand; break; }
    }
    hands = bestHands.map(function(h){ return gdSortHand(h, level); });
    var finalStrengths = hands.map(function(h){
      return root.ParkTable.guandanStrength(h, level);
    });
    prevWeakest = finalStrengths.indexOf(Math.min.apply(null, finalStrengths));
    finished = []; lastPlay = null;
    lastActions = [null, null, null, null];
    passes = 0; playsThisRound = 0;
    roundBombs = [0, 0, 0, 0];
    selected = {}; hintNote = "";
    current = leaderSeat;
    quizPending = false;
    quizLast = null;
    resetQuizRound(); /* 下一单局答题计数重置、重新随机排期 */
  }
  function settleRound(){
    var order = placements();
    var place = {};
    order.forEach(function(s, i){ place[s] = i + 1; });
    var head = order[0], winTeam = teamOf(head);
    var partnerPlace = place[(head + 2) % 4];
    var gain = partnerPlace === 2 ? 3 : partnerPlace === 3 ? 2 : 1;
    var champion = (level === 14 && levelTeam === winTeam);
    teamLevels[winTeam] = Math.min(14, teamLevels[winTeam] + gain);
    order.forEach(function(s){
      scores[s] += PLACE_PTS[place[s]]
        + (teamOf(s) === winTeam ? gain * 50 : 0)
        + roundBombs[s] * 40;
    });
    lastRound = { order: order.slice(), place: place, gain: gain,
      winTeam: winTeam, champion: champion, roundNo: roundNo,
      levelBefore: level, levelsAfter: teamLevels.slice() };
    prevOrder = order.slice();
    if(champion || (maxRounds && roundNo >= maxRounds)){
      over = true; phase = "over";
      championTeam = champion ? winTeam
        : ((scores[0] + scores[2]) >= (scores[1] + scores[3]) ? 0 : 1);
      return;
    }
    levelTeam = winTeam;
    leaderSeat = head;
    phase = "board"; /* 本局排行榜，等房主点下一局（动作广播重演） */
    current = hostSeat;
  }
  function applyPlay(seat, cards, combo){
    var ids = {};
    cards.forEach(function(c){ ids[c.id] = 1; });
    hands[seat] = hands[seat].filter(function(c){ return !ids[c.id]; });
    lastPlay = { seat: seat, cards: cards.slice(), combo: combo };
    lastActions[seat] = { kind: "play", cards: cards.slice(), combo: combo };
    passes = 0; playsThisRound++;
    if(combo.bomb) roundBombs[seat]++;
    if(hands[seat].length === 0 && finished.indexOf(seat) < 0){
      finished.push(seat);
      lastActions[seat] = { kind: "done", place: finished.length };
    }
    /* 牌型三段式特效（纯表现层）：各端本地按同一出牌事件触发，
       已出完玩家免疫；重连重演时房间层抑制，不重复播放 */
    if(ctx.cfg.onPlayFx) ctx.cfg.onPlayFx(seat, combo, finished.slice());
    if(placements()){ settleRound(); return; }
    current = nextActive(seat);
    if(lastPlay && current === lastPlay.seat){ lastPlay = null; passes = 0; }
    beginTurn();
  }
  function applyPass(seat){
    lastActions[seat] = { kind: "pass" };
    passes++;
    var responders = activeSeats().filter(function(s){
      return !lastPlay || s !== lastPlay.seat;
    });
    if(!lastPlay || passes >= responders.length){
      var leader;
      if(lastPlay && finished.indexOf(lastPlay.seat) < 0) leader = lastPlay.seat;
      else if(lastPlay && finished.indexOf((lastPlay.seat + 2) % 4) < 0)
        leader = (lastPlay.seat + 2) % 4; /* 接风 */
      else leader = nextActive(seat);
      lastPlay = null; passes = 0; current = leader;
    } else {
      current = nextActive(seat);
      if(lastPlay && current === lastPlay.seat){ lastPlay = null; passes = 0; }
    }
    beginTurn();
  }
  /* 答错强制不要：跟牌走正常过牌；领出答错轮到下家领出（防死循环：
     每人轮流答题领出，总有人答对或电脑答对，不会卡死） */
  function quizForcedPass(seat){
    if(targetCombo()){ applyPass(seat); return; }
    lastActions[seat] = { kind: "pass" };
    lastPlay = null; passes = 0;
    current = nextActive(seat);
    beginTurn();
  }

  deal();
  beginTurn();

  var engine = {
    apply: function(action){
      if(over || !action || typeof action.t !== "string") return false;
      if(phase === "board"){
        if(action.t !== "next" || action.seat !== hostSeat) return false;
        /* 房主广播下一局规则版本；旧房主不带此字段则保持当前规则，
           旧客户端收到未知字段直接忽略，不崩局 */
        if(action.quizRule === "light3" || action.quizRule === "every")
          quizRule = action.quizRule;
        leaderSeat = prevOrder ? prevOrder[0] : leaderSeat;
        deal();
        setupTribute();
        return true;
      }
      if(phase === "tribute"){
        var pair = tributePairs[tributeStep];
        if(!pair) return false;
        if(pair.stage === "tribute"){
          if(action.t !== "tribute" || action.seat !== pair.from) return false;
          var give = tributeCardOf(pair.from);
          if(!give || action.id !== give.id) return false;
          hands[pair.from] = hands[pair.from].filter(function(c){
            return c.id !== give.id; });
          hands[pair.to] = gdSortHand(hands[pair.to].concat([give]), level);
          pair.giveId = give.id; pair.giveCard = give; pair.stage = "return";
          tributeLog.push({ from: pair.from, to: pair.to, card: give,
            kind: "tribute" });
          current = pair.to;
          return true;
        }
        if(action.t !== "return" || action.seat !== pair.to) return false;
        var back = null;
        returnCandidates(pair.to, pair.giveId).forEach(function(c){
          if(c.id === action.id) back = c;
        });
        if(!back) return false;
        hands[pair.to] = hands[pair.to].filter(function(c){
          return c.id !== back.id; });
        hands[pair.from] = gdSortHand(hands[pair.from].concat([back]), level);
        tributeLog.push({ from: pair.to, to: pair.from, card: back,
          kind: "return" });
        tributeStep++;
        if(tributeStep >= tributePairs.length){
          phase = "play";
          leaderSeat = prevOrder[3]; /* 末游先出 */
          current = leaderSeat;
          lastPlay = null; passes = 0;
          lastActions = [null, null, null, null];
          beginTurn();
        } else {
          current = tributePairs[tributeStep].from;
        }
        return true;
      }
      if(action.seat !== current) return false;
      if(quizMode && quizPending){
        if(action.t !== "quiz") return false;
        var q = quizQuestion();
        if(!q || !(action.choice === -1
            || (action.choice >= 0 && action.choice < q.options.length)))
          return false;
        var timeout = action.choice === -1;
        var correct = !timeout && action.choice === q.answerIdx;
        quizStats[current][correct ? "right" : "wrong"]++;
        quizLast = { seat: current, correct: correct, timeout: timeout,
          chosen: timeout ? null : q.options[action.choice],
          answer: q.options[q.answerIdx], prompt: q.prompt };
        quizIdx++;
        quizPending = false;
        if(!correct) quizForcedPass(current);
        return true;
      }
      if(action.t === "quiz") return false;
      if(action.t === "pass"){
        if(!targetCombo()) return false; /* 领出不能不要 */
        applyPass(current);
        return true;
      }
      if(action.t === "play"){
        if(!Array.isArray(action.ids) || !action.ids.length) return false;
        var byId = {}, seen = {}, cards = [], i, c;
        hands[current].forEach(function(card){ byId[card.id] = card; });
        for(i = 0; i < action.ids.length; i++){
          c = byId[action.ids[i]];
          if(!c || seen[c.id]) return false;
          seen[c.id] = 1; cards.push(c);
        }
        var combo = pickCombo(cards, targetCombo());
        if(!combo) return false;
        applyPlay(current, cards, combo);
        return true;
      }
      return false;
    },
    actor: function(){
      if(over) return -1;
      if(phase === "board") return hostSeat;
      return current;
    },
    /* 房间层据此启动 30 秒倒计时（房主权威）；idx 为题目序号，
       每答一题递增，作倒计时轮次标识，断线重演后不重复计时已答题 */
    quizInfo: function(){
      if(!quizMode || over || phase !== "play" || !quizPending) return null;
      return { seat: current, idx: quizIdx, human: !!seats[current].human,
               count: quizCount[current], counts: quizCount.slice() };
    },
    /* 本局答题进度（界面/验证用）：每人已答道数与触发排期 */
    /* 特效层状态（嘲讽目标过滤/已出完免疫用） */
    fxState: function(){
      return { finished: finished.slice(), phase: phase, over: over };
    },
    quizState: function(){
      return { rule: quizRule, counts: quizCount.slice(),
               turns: quizTurnNo.slice(),
               schedule: quizSchedule.map(function(x){ return x.slice(); }) };
    },
    aiAction: function(){
      if(over) return null;
      if(phase === "board") return { t: "next", seat: hostSeat };
      if(phase === "tribute"){
        var pair = tributePairs[tributeStep];
        if(!pair) return null;
        if(pair.stage === "tribute"){
          var give = tributeCardOf(pair.from);
          return give ? { t: "tribute", seat: pair.from, id: give.id } : null;
        }
        var back = aiReturnCard(pair.to, pair.giveId);
        return back ? { t: "return", seat: pair.to, id: back.id } : null;
      }
      if(quizMode && quizPending){
        var q = quizQuestion();
        /* 电脑模拟答题：约 70% 答对（房主算好广播，各端重演一致） */
        var choice = Math.random() < 0.7 ? q.answerIdx
          : (q.answerIdx + 1 + Math.floor(Math.random()
              * (q.options.length - 1))) % q.options.length;
        return { t: "quiz", seat: current, choice: choice };
      }
      var target = targetCombo();
      var next = nextActive(current);
      var choice = gdAIChoose(hands[current], level, target, {
        partnerWinning: !!(lastPlay && lastPlay.seat !== current
          && teamOf(lastPlay.seat) === teamOf(current)),
        oppLow: !!(lastPlay && hands[lastPlay.seat].length <= 3),
        nextOppOne: hands[next].length === 1 && teamOf(next) !== teamOf(current)
      });
      if(choice && choice.cards && choice.cards.length
          && (!target || gdBeats(choice.combo, target))){
        return { t: "play", seat: current,
          ids: choice.cards.map(function(c){ return c.id; }) };
      }
      if(target) return { t: "pass", seat: current };
      /* 领出时 AI 理应有牌可出，兜底出最小一张（手牌已降序） */
      var hand = hands[current];
      return { t: "play", seat: current, ids: [hand[hand.length - 1].id] };
    },
    done: function(){
      if(!over) return null;
      var names = [seats[championTeam].name, seats[championTeam + 2].name];
      var title = (lastRound && lastRound.champion)
        ? "🏆 " + names.join(" & ") + " 打过 A，总冠军！"
        : "🏆 " + names.join(" & ") + " 总分领先，拿下这一场！";
      var lines = [];
      if(lastRound){
        lines.push("最后一局排行榜：" + lastRound.order.map(function(s){
          return PLACE_NAME[lastRound.place[s]] + " " + seats[s].name
            + "（" + (teamOf(s) === 0 ? "一队" : "二队") + "）";
        }).join(" · ") + "，胜队升 " + lastRound.gain + " 级");
      }
      lines.push("共打 " + roundNo + " 局，两队级数 "
        + gdRankLabel(teamLevels[0]) + " : " + gdRankLabel(teamLevels[1]));
      lines.push([0, 1, 2, 3].map(function(s){
        return seats[s].name + " " + scores[s] + " 分";
      }).join(" · "));
      if(quizMode) lines.push("答题战绩：" + [0, 1, 2, 3].map(function(s){
        return seats[s].name + " 对 " + quizStats[s].right
          + " / 错 " + quizStats[s].wrong;
      }).join(" · "));
      return { scores: scores.slice(), title: title, lines: lines };
    },
    progressText: function(){
      if(over) return "总冠军已产生";
      if(phase === "board") return "第 " + roundNo + " 局结束 · 看排行榜";
      if(phase === "tribute") return "第 " + roundNo + " 局 · 进贡还贡中";
      if(quizMode && quizPending)
        return "第 " + roundNo + " 局 · " + seats[current].name
          + " 答题中" + (quizRule === "light3"
              ? "（第 " + quizCount[current] + "/3 道）" : "");
      var mine = finished.indexOf(mySeat);
      var head = mine >= 0
        ? "已出完（" + PLACE_NAME[mine + 1] + "）"
        : "还剩 " + hands[mySeat].length + " 张";
      return head + " · 打 " + gdRankLabel(level) + " · 第 " + roundNo + " 局";
    },
    myScore: function(){
      if(over || phase === "board") return scores[mySeat];
      return scores[mySeat]
        + Math.max(0, 27 - hands[mySeat].length) * 10
        + roundBombs[mySeat] * 40;
    },
    render: function(el, sendAction){
      lastEl = el; lastSend = sendAction;
      var myTurn = !over && phase === "play" && current === mySeat && !quizPending;
      var myQuiz = !over && phase === "play" && quizPending && current === mySeat;
      var target = phase === "play" ? targetCombo() : null;
      var tribPair = phase === "tribute" ? tributePairs[tributeStep] : null;
      var myTribute = !!(tribPair && tribPair.stage === "tribute"
        && tribPair.from === mySeat);
      var myReturn = !!(tribPair && tribPair.stage === "return"
        && tribPair.to === mySeat);
      var returnIds = {};
      if(myReturn) returnCandidates(mySeat, tribPair.giveId)
        .forEach(function(c){ returnIds[c.id] = 1; });
      /* 选牌状态保留在闭包里，重绘时只剔除已不在手里的牌 */
      var inHand = {};
      hands[mySeat].forEach(function(c){ inHand[c.id] = 1; });
      Object.keys(selected).forEach(function(id){
        if(!inHand[id]) delete selected[id];
      });
      var selCount = Object.keys(selected).length;

      function cardHTML(c, small, sel){
        var suits = (typeof GD_SUITS !== "undefined") ? GD_SUITS
          : ["♠", "♥", "♣", "♦"];
        var red = (c.s === 1 || c.s === 3 || c.j === 2);
        var wild = gdIsWild(c, level);
        var label = c.j ? (c.j === 2 ? "大王" : "小王")
          : suits[c.s] + gdRankLabel(c.r);
        var w = small ? 30 : 42, h = small ? 42 : 58;
        return '<span style="display:inline-flex;flex-direction:column;'
          + 'align-items:center;justify-content:center;width:' + w + 'px;'
          + 'height:' + h + 'px;margin:1px;border-radius:6px;vertical-align:top;'
          + 'background:' + (wild ? "#fff3cf" : "#fff") + ';'
          + 'border:1.5px solid ' + (sel ? "#d97706" : wild ? "#d9a441" : "#bbb") + ';'
          + (sel ? "transform:translateY(-8px);box-shadow:0 4px 8px rgba(0,0,0,.25);" : "")
          + 'color:' + (red ? "#c0392b" : "#222") + ';font-weight:700;'
          + 'font-size:' + (small ? 11 : 14) + 'px;line-height:1.15;">'
          + escFn(label)
          + (wild ? '<small style="font-size:9px;color:#b45309;">逢人配</small>' : "")
          + "</span>";
      }
      function seatBox(idx){
        var act = lastActions[idx], playHtml = "";
        if(act && act.kind === "play")
          playHtml = act.cards.map(function(c){ return cardHTML(c, true, false); }).join("");
        else if(act && act.kind === "pass")
          playHtml = '<span style="color:var(--muted,#888);">不要</span>';
        else if(act && act.kind === "done")
          playHtml = '<b>' + PLACE_NAME[act.place] + (act.place === 1 ? " 🏆" : "") + "</b>";
        var now = !over && current === idx;
        return '<div data-gd-seat="' + idx + '" style="flex:1;min-width:0;' + BOX
          + (now ? "outline:2px solid var(--sage,#5f7d5a);" : "") + '">'
          + '<div style="font-weight:700;white-space:nowrap;overflow:hidden;'
          + 'text-overflow:ellipsis;">' + escFn(seats[idx].name)
          + ' <small style="color:var(--muted,#888);">'
          + seatTag(idx, mySeat, true) + (seats[idx].human ? "" : " · 电脑")
          + "</small></div>"
          + '<div style="font-size:13px;color:var(--muted,#666);">还剩 <b>'
          + hands[idx].length + "</b> 张"
          + (finished.indexOf(idx) >= 0 && phase === "play" ? " · 已出完" : "")
          + (quizMode && quizRule === "light3"
              ? " · 答题 " + quizCount[idx] + "/3"
                + (quizCount[idx] >= 3 ? " 答满✓" : "") : "")
          + (now && phase === "play" ? " · 出牌中"
             : now && phase === "tribute" ? " · 进贡/还贡中" : "") + "</div>"
          + '<div style="min-height:44px;margin-top:4px;">' + playHtml + "</div></div>";
      }

      var html = '<div style="display:flex;gap:8px;flex-wrap:wrap;'
        + 'font-size:14px;margin-bottom:8px;">'
        + "<span>第 <b>" + roundNo + "</b> 局</span>"
        + "<span>打 <b>" + gdRankLabel(level) + "</b> · 红桃"
        + gdRankLabel(level) + "逢人配</span>"
        + "<span>两队级数 <b>" + gdRankLabel(teamLevels[0]) + " : "
        + gdRankLabel(teamLevels[1]) + "</b></span>"
        + "<span>我的累计 <b>" + scores[mySeat] + "</b> 分</span>"
        + (quizMode && quizRule === "light3"
            ? "<span>本局答题 <b>" + quizCount[mySeat] + "/3</b>"
              + (quizCount[mySeat] >= 3 ? " 答满✓正常玩"
                 : " · 还剩 " + (3 - quizCount[mySeat]) + " 道") + "</span>"
            : quizMode ? "<span>本局旧规则：每回合答题，下一局切换轻松版"
              + "（每人最多 3 道）</span>" : "")
        + '<span style="color:var(--muted,#888);">均衡洗牌发牌</span></div>';

      function boardHTML(){
        if(!lastRound) return "";
        var medals = ["", "🥇", "🥈", "🥉", "🐢"];
        var rows = lastRound.order.map(function(seat){
          var place = lastRound.place[seat];
          return '<div style="display:flex;gap:8px;align-items:center;'
            + 'flex-wrap:wrap;padding:6px 8px;border-radius:10px;'
            + (place === 1 ? "background:var(--surface-muted,#f6f1e7);font-weight:800;" : "")
            + '"><span style="min-width:64px;">' + medals[place] + " "
            + PLACE_NAME[place] + '</span><span style="flex:1;min-width:80px;'
            + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'
            + escFn(seats[seat].name) + (seat === mySeat ? "（我）" : "")
            + (seats[seat].human ? "" : " · 电脑") + "</span>"
            + '<span style="color:var(--muted,#666);">'
            + (teamOf(seat) === 0 ? "一队" : "二队") + "</span>"
            + "<span>累计 " + scores[seat] + " 分</span></div>";
        }).join("");
        return '<div style="' + BOX + 'margin-bottom:8px;">'
          + '<div style="font-weight:800;font-size:17px;margin-bottom:6px;">'
          + "🏁 第 " + lastRound.roundNo + " 局排行榜</div>" + rows
          + '<div style="margin-top:6px;">胜队升 <b>' + lastRound.gain
          + "</b> 级 · 两队级数 <b>" + gdRankLabel(teamLevels[0]) + " : "
          + gdRankLabel(teamLevels[1]) + "</b>"
          + (over ? "" : " · 下一局打 <b>"
              + gdRankLabel(teamLevels[levelTeam]) + "</b>") + "</div>"
          + (over ? "" : '<div style="margin-top:4px;color:var(--muted,#666);">'
              + escFn(tributePreview(lastRound.order)) + "</div>")
          + "</div>";
      }
      function tributeLogHTML(){
        if(!tributeLog.length) return "";
        var lines = tributeLog.map(function(e){
          if(e.anti) return "🛡️ <b>" + e.givers.map(function(seat){
              return escFn(seats[seat].name); }).join("、")
            + "</b> 合计握有双大王，抗贡免贡！由头游 <b>"
            + escFn(seats[e.head].name) + "</b> 先出。";
          return (e.kind === "tribute" ? "🎁 进贡：" : "↩️ 还贡：")
            + "<b>" + escFn(seats[e.from].name) + "</b> → <b>"
            + escFn(seats[e.to].name) + "</b> "
            + cardHTML(e.card, true, false);
        }).join("");
        return '<div style="' + BOX + 'margin-bottom:8px;'
          + 'background:var(--surface-muted,#f6f1e7);">'
          + '<div style="font-weight:800;margin-bottom:4px;">进贡 / 还贡</div>'
          + lines + "</div>";
      }
      if(phase === "board" || over) html += boardHTML();
      if((phase === "board" || over) && lastRound
          && celebratedRound !== lastRound.roundNo){
        celebratedRound = lastRound.roundNo;
        var myPlace = lastRound.place[mySeat];
        if(myPlace && typeof ParkCelebrate === "function")
          setTimeout(function(){ ParkCelebrate(myPlace); }, 60);
      }
      html += tributeLogHTML();
      if(quizMode && quizLast && phase === "play"){
        /* 隐私：只有答题者本人能看到自己选的答案与正确答案，
           其他人只看到结果状态 */
        var ownResult = quizLast.seat === mySeat;
        html += '<div style="' + BOX + 'margin-bottom:8px;'
          + (quizLast.correct ? "" : "background:#fdecec;") + '">'
          + (quizLast.correct ? "✅ " : "❌ ")
          + "<b>" + escFn(seats[quizLast.seat].name) + "</b>"
          + (seats[quizLast.seat].human ? "" : "（电脑）")
          + (quizLast.correct ? " 答对了，直接出牌！"
              : !ownResult
                ? (quizLast.timeout ? " 答题超时" : " 答错了")
                  + "，自动【不要】，轮到下一位。"
                : quizLast.timeout
                  ? " 答题超时（正确答案「" + escFn(quizLast.answer)
                    + "」），自动【不要】，轮到下一位。"
                  : " 答错了（选了「" + escFn(quizLast.chosen)
                    + "」，正确答案「" + escFn(quizLast.answer)
                    + "」），自动【不要】，轮到下一位。")
          + (quizRule === "light3"
              ? "（本局已答 " + quizCount[quizLast.seat] + "/3"
                + (quizCount[quizLast.seat] >= 3 ? "，答满✓本局不再答题" : "")
                + "）" : "")
          + "</div>";
      }
      if(quizMode && quizPending && phase === "play"){
        /* 隐私：只有答题者本人看到题目与选项；其他人只看到
           「XX 正在答题…」+ 倒计时。题目由种子本地推导，
           广播动作只含选项序号/结果，不含题目文本。 */
        var clockHtml = '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">'
          + '<span style="font-weight:800;white-space:nowrap;">⏱ '
          + '<span data-gd-quiz-clock>30</span> 秒</span>'
          + '<span style="flex:1;height:8px;border-radius:99px;'
          + 'background:var(--surface-muted,#eee);overflow:hidden;">'
          + '<span data-gd-quiz-bar style="display:block;height:100%;width:100%;'
          + 'background:var(--sage,#5f7d5a);"></span></span></div>';
        if(myQuiz){
          var qq = quizQuestion();
          html += '<div style="' + BOX + 'margin-bottom:8px;">'
            + '<div style="font-weight:800;margin-bottom:4px;">📚 知识答题 · '
            + (quizRule === "light3"
                ? "随机出题轮到你（本局第 " + quizCount[mySeat] + "/3 道）："
                  + "答对直接出牌，答错或超时自动【不要】轮到下一位；"
                  + "每局最多答 3 道，答满后正常玩"
                : "轮到你答题（本局旧规则）：答对直接出牌，答错或超时"
                  + "自动【不要】轮到下一位；下一局切换轻松版，每人最多 3 道")
            + "</div>"
            + clockHtml
            + '<div style="margin-bottom:8px;">' + escFn(qq.prompt) + "</div>"
            + '<div style="display:flex;flex-direction:column;gap:6px;">'
            + qq.options.map(function(opt, i){
                return '<button type="button" data-gd-quiz="' + i + '" '
                  + 'style="' + BTN + 'text-align:left;white-space:normal;'
                  + 'word-break:break-word;">'
                  + "ABCD"[i] + ". " + escFn(opt) + "</button>";
              }).join("")
            + "</div>"
            + '<div style="margin-top:6px;color:var(--muted,#666);">'
            + "30 秒内选一个答案，答对直接进入出牌；超时自动【不要】。</div>"
            + "</div>";
        } else {
          html += '<div style="' + BOX + 'margin-bottom:8px;">'
            + '<div style="font-weight:800;margin-bottom:4px;">📚 知识答题'
            + (quizRule === "light3"
                ? " · " + escFn(seats[current].name) + " 本局第 "
                  + quizCount[current] + "/3 道" : "") + "</div>"
            + clockHtml
            + '<div style="color:var(--muted,#666);">'
            + escFn(seats[current].name)
            + (seats[current].human ? "" : "（电脑）")
            + " 正在答题…（题目只有答题者本人能看到）</div>"
            + "</div>";
        }
      }

      html += '<div style="display:flex;gap:8px;margin-bottom:8px;">'
        + seatBox((mySeat + 1) % 4) + seatBox((mySeat + 2) % 4)
        + seatBox((mySeat + 3) % 4) + "</div>";

      var center;
      if(over){
        var d = engine.done();
        center = '<div style="text-align:center;"><div style="font-size:20px;'
          + 'font-weight:800;">' + escFn(d.title) + "</div>"
          + d.lines.map(function(l){
              return '<div style="margin-top:4px;">' + escFn(l) + "</div>";
            }).join("") + "</div>";
      } else if(phase === "board"){
        center = '<div style="text-align:center;color:var(--muted,#666);">'
          + (mySeat === hostSeat
              ? "你是房主，点下面「下一局」带全员进入进贡流程。"
              : "等房主点「下一局」，然后按名次进贡还贡。") + "</div>";
      } else if(phase === "tribute" && tribPair){
        center = '<div style="text-align:center;">'
          + (tribPair.stage === "tribute"
              ? "🎁 <b>" + escFn(seats[tribPair.from].name) + "</b> 向 <b>"
                + escFn(seats[tribPair.to].name) + "</b> 进贡手中最大的牌"
                + "（逢人配不上贡）"
              : "↩️ <b>" + escFn(seats[tribPair.to].name) + "</b> 还贡给 <b>"
                + escFn(seats[tribPair.from].name)
                + "</b> 一张不超过 10 的牌")
          + "</div>";
      } else if(lastPlay){
        center = '<div style="text-align:center;"><div>'
          + escFn(seats[lastPlay.seat].name) + " 出了 <b>"
          + escFn(lastPlay.combo.label) + "</b></div><div>"
          + lastPlay.cards.map(function(c){ return cardHTML(c, false, false); }).join("")
          + "</div></div>";
      } else {
        center = '<div style="text-align:center;color:var(--muted,#666);">'
          + escFn(seats[current].name) + " 领出，想出什么牌型都可以</div>";
      }
      html += '<div style="' + BOX + 'margin-bottom:8px;">' + center + "</div>";

      /* 我的手牌（只显示自己的；他人只在座位框显示张数） */
      html += '<div data-gd-seat="' + mySeat + '" style="font-weight:700;'
        + 'margin-bottom:4px;padding:6px 10px;border-radius:12px;'
        + 'background:var(--surface,#fff);border:1px solid var(--border,#ddd);">'
        + escFn(seats[mySeat].name) + "（我）· 还剩 " + hands[mySeat].length
        + " 张 · " + seatTag((mySeat + 2) % 4, mySeat, true) + "是 "
        + escFn(seats[(mySeat + 2) % 4].name) + "</div>";
      html += '<div style="line-height:0;padding-top:10px;">'
        + hands[mySeat].map(function(c){
            var inner = cardHTML(c, false, !!selected[c.id]);
            if(myReturn && returnIds[c.id]){
              return '<button type="button" data-gd-return="' + c.id + '" '
                + 'style="border:0;background:none;padding:0;cursor:pointer;">'
                + inner + "</button>";
            }
            if(myTurn){
              return '<button type="button" data-gd-card="' + c.id + '" '
                + 'aria-pressed="' + (selected[c.id] ? "true" : "false") + '" '
                + 'style="border:0;background:none;padding:0;cursor:pointer;">'
                + inner + "</button>";
            }
            return inner;
          }).join("") + "</div>";

      if(over){
        html += '<div style="text-align:center;margin-top:10px;'
          + 'color:var(--muted,#666);">牌局结束，等房主结算。</div>';
      } else if(phase === "board"){
        html += mySeat === hostSeat
          ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">'
            + '<button type="button" data-gd-act="next" style="' + BTN_MAIN
            + '">下一局（进贡后开打）</button></div>'
          : '<div style="margin-top:10px;color:var(--muted,#666);">'
            + "等房主点「下一局」…</div>";
      } else if(myTribute){
        var giveCard = tributeCardOf(mySeat);
        html += '<div style="margin-top:10px;font-weight:700;">轮到你进贡：'
          + "系统已选好你手中最大的牌 " + cardHTML(giveCard, true, false)
          + "（逢人配不上贡），交给 <b>" + escFn(seats[tribPair.to].name)
          + "</b>。</div>"
          + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">'
          + '<button type="button" data-gd-act="tribute" style="' + BTN_MAIN
          + '">进贡这张牌</button></div>';
      } else if(myReturn){
        html += '<div style="margin-top:10px;font-weight:700;">轮到你还贡：'
          + "点一张不超过 10 的牌还给 <b>"
          + escFn(seats[tribPair.from].name) + "</b>"
          + "（逢人配不能还，也不能把刚收到的贡牌退回；"
          + "没有不超过 10 的牌时可还任意非逢人配）。</div>";
      } else if(phase === "tribute"){
        html += '<div style="margin-top:10px;color:var(--muted,#666);">等待 '
          + escFn(seats[current].name)
          + (seats[current].human ? " 进贡/还贡…" : "（电脑）进贡/还贡…")
          + "</div>";
      } else if(myTurn){
        html += '<div style="margin-top:8px;font-weight:700;">轮到你'
          + (target ? "跟牌：要管上「" + escFn(target.label) + "」，或者不要"
                    : "领出：选好牌点出牌") + "</div>"
          + (hintNote ? '<div style="color:#b45309;margin-top:2px;">'
              + escFn(hintNote) + "</div>" : "")
          + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">'
          + '<button type="button" data-gd-act="play" style="' + BTN_MAIN + '">'
          + "出牌" + (selCount ? "（" + selCount + " 张）" : "") + "</button>"
          + '<button type="button" data-gd-act="pass" style="' + BTN + '"'
          + (target ? "" : " disabled") + ">不要</button>"
          + '<button type="button" data-gd-act="hint" style="' + BTN + '">提示</button>'
          + '<button type="button" data-gd-act="clear" style="' + BTN + '">重选</button>'
          + "</div>";
      } else if(finished.indexOf(mySeat) >= 0){
        html += '<div style="margin-top:10px;color:var(--muted,#666);">你已出完（'
          + PLACE_NAME[finished.indexOf(mySeat) + 1]
          + "），等其他人打完这一局。当前 " + escFn(seats[current].name)
          + " 出牌中…</div>";
      } else {
        html += '<div style="margin-top:10px;color:var(--muted,#666);">等待 '
          + escFn(seats[current].name)
          + (seats[current].human ? " 出牌…" : "（电脑）出牌…") + "</div>";
      }

      html += '<details style="margin-top:12px;color:var(--muted,#666);'
        + 'font-size:13px;"><summary style="cursor:pointer;font-weight:700;">'
        + "掼蛋规则（含进贡）</summary>四人两队，每人 27 张，红桃级牌是逢人配。"
        + "头游队友二游升 3 级、三游升 2 级、末游升 1 级，打过 A 夺冠。"
        + "首局无贡；之后每局先按上局名次进贡：单下末游向头游进贡最大牌"
        + "（逢人配不上贡），头游还一张不超过 10 的牌，末游先出；双下末游"
        + "贡头游、三游贡二游，各自还贡，末游先出；进贡方合计握有双大王"
        + "（双下两人合计）则抗贡免贡，头游先出。还贡不能还逢人配，也不能"
        + "把刚收到的贡牌原样退回。每局结束先看排行榜，房主点下一局。"
        + (quizMode
            ? (quizRule === "light3"
                ? "本局是<b>知识答题掼蛋（轻松版）</b>：每单局每人最多答 3 道题，"
                  + "游戏中随机时机出题（30 秒倒计时），答对直接出牌，答错或"
                  + "超时自动【不要】并轮到下一位，领出者答错/超时轮到下家"
                  + "领出；答满 3 道后这一局不再答题，正常出牌。电脑同样最多"
                  + " 3 道、约七成答对。"
                : "本局是<b>知识答题掼蛋（旧规则）</b>：这一局按开局时的规则"
                  + "每回合答题打完（30 秒倒计时，答对直接出牌，答错/超时"
                  + "自动【不要】）；下一局自动切换轻松版——每人最多答 3 道、"
                  + "随机出题、答满正常玩。没刷新页面的玩家请在局间刷新一次"
                  + "（房间码不变，用同一昵称重进即可回到牌桌）。")
            : "")
        + "</details>";

      el.innerHTML = html;
      /* 右侧嘲讽道具面板（自己头游观战也可扔；已出完免疫） */
      if(root.ParkGdFx && mySeat >= 0 && el.querySelector){
        root.ParkGdFx.mountTaunt({
          rootEl: el,
          getState: function(){
            return { mySeat: mySeat, finished: finished.slice(),
                     active: !over && phase === "play" };
          },
          onThrow: function(item, targets){
            if(ctx.cfg.onTaunt) ctx.cfg.onTaunt(item, targets);
          }
        });
      }
      if(!el.querySelectorAll) return;
      function rerender(){ if(lastEl) engine.render(lastEl, lastSend); }
      Array.prototype.forEach.call(el.querySelectorAll("[data-gd-quiz]"),
        function(btn){
          btn.addEventListener("click", function(){
            sendAction({ t: "quiz", seat: mySeat,
              choice: +btn.getAttribute("data-gd-quiz") });
          });
        });
      Array.prototype.forEach.call(el.querySelectorAll("[data-gd-return]"),
        function(btn){
          btn.addEventListener("click", function(){
            sendAction({ t: "return", seat: mySeat,
              id: +btn.getAttribute("data-gd-return") });
          });
        });
      Array.prototype.forEach.call(el.querySelectorAll("[data-gd-card]"),
        function(btn){
          btn.addEventListener("click", function(){
            var id = +btn.getAttribute("data-gd-card");
            if(selected[id]) delete selected[id]; else selected[id] = 1;
            hintNote = "";
            rerender();
          });
        });
      Array.prototype.forEach.call(el.querySelectorAll("[data-gd-act]"),
        function(btn){
          btn.addEventListener("click", function(){
            var act = btn.getAttribute("data-gd-act");
            if(act === "next"){ sendAction({ t: "next", seat: mySeat }); return; }
            if(act === "tribute"){
              var give = tributeCardOf(mySeat);
              if(give) sendAction({ t: "tribute", seat: mySeat, id: give.id });
              return;
            }
            if(act === "clear"){ selected = {}; hintNote = ""; rerender(); return; }
            if(act === "pass"){
              selected = {}; hintNote = "";
              sendAction({ t: "pass", seat: mySeat });
              return;
            }
            if(act === "hint"){
              var next = nextActive(mySeat);
              var choice = gdAIChoose(hands[mySeat], level, target, {
                partnerWinning: !!(lastPlay && lastPlay.seat !== mySeat
                  && teamOf(lastPlay.seat) === teamOf(mySeat)),
                oppLow: !!(lastPlay && hands[lastPlay.seat].length <= 3),
                nextOppOne: hands[next].length === 1
                  && teamOf(next) !== teamOf(mySeat)
              });
              if(!choice){
                toastFn(target ? "没有能管上的牌，这一圈可以不要"
                               : "暂时没有提示，自由领出吧");
                return;
              }
              selected = {};
              choice.cards.forEach(function(c){ selected[c.id] = 1; });
              hintNote = "提示：" + choice.combo.label + "，已帮你选好，点出牌即可";
              rerender();
              return;
            }
            if(act === "play"){
              var cards = hands[mySeat].filter(function(c){ return selected[c.id]; });
              if(!cards.length){ toastFn("先点选要出的牌，拿不准就点「提示」"); return; }
              var combo = pickCombo(cards, target);
              if(!combo){
                var any = gdInterpret(cards, level);
                toastFn(any.length
                  ? "管不上：对方是「" + target.label + "」，要同型更大，或用炸弹"
                  : "这手牌凑不成牌型：单张、对子、三张、三带二、顺子、三连对、钢板、炸弹都可以");
                return;
              }
              hintNote = "";
              sendAction({ t: "play", seat: mySeat,
                ids: cards.map(function(c){ return c.id; }) });
            }
          });
        });
    }
  };
  return engine;
};

/* ================= UNO =================
   4 座位，108 张标准牌（四色 0x1、1-9x2、跳过/反转/+2 各 x2，
   万能 x4、+4 x4），每人 7 张。起始座位由种子 RNG 抽定。
   首牌简化：翻到万能/+4 就塞回牌堆底重翻；翻到跳过/反转/+2 只当
   普通色牌（不触发效果），当前颜色为其颜色，之后可按同色/同符号跟。
   轮流出同色/同数/同符号牌，或万能牌选色；跳过跳一人、反转换方向、
   +2/+4 下家摸牌并跳过。没牌可出（或主动）摸 1 张：摸到可出可立即
   出（只限刚摸的那张）或过；摸到不可出自动轮到下家。
   喊 UNO 简化：出牌后剩 1 张时，动作须带 uno:true（UI 在手牌 2 张时
   显示「喊 UNO」开关按钮，先点亮再出牌）；没带标记自动罚摸 2 张并在
   桌面事件里提示。有人出完立即终局（最后一张的功能效果不再触发），
   计分：出完者得其他三家剩余手牌点数总和（数字=面值、功能=20、
   万能/+4=50），其余三家各扣自己剩余点数（可为负），总和为 0。
   牌堆摸完时把弃牌堆（除顶牌）用种子 RNG 续流洗回，保证重演一致。 */
var UNO_COLORS = [
  { name: "红", bg: "#d64545", fg: "#fff" },
  { name: "黄", bg: "#e8b93c", fg: "#4a3500" },
  { name: "绿", bg: "#3d9970", fg: "#fff" },
  { name: "蓝", bg: "#3a7bd5", fg: "#fff" }
];
function unoCardLabel(c){
  if(c.kind === "num") return String(c.n);
  if(c.kind === "skip") return "⊘";
  if(c.kind === "rev") return "⇄";
  if(c.kind === "draw2") return "+2";
  if(c.kind === "wild") return "万能";
  return "+4";
}
function unoCardName(c){
  var base = c.kind === "num" ? String(c.n)
    : c.kind === "skip" ? "跳过"
    : c.kind === "rev" ? "反转"
    : c.kind === "draw2" ? "+2"
    : c.kind === "wild" ? "万能牌" : "+4";
  return (c.color >= 0 ? UNO_COLORS[c.color].name + "色" : "") + base;
}
function unoCardValue(c){
  if(c.kind === "num") return c.n;
  if(c.kind === "wild" || c.kind === "wild4") return 50;
  return 20;
}

root.ParkTable.uno = function(rawCtx){
  var ctx = normCtx(rawCtx);
  var seats = ctx.seats, mySeat = ctx.mySeat;
  var rng = mulberry32(ctx.seed);

  var deck = [], id = 0, color, n, k;
  for(color = 0; color < 4; color++){
    deck.push({ id: id++, color: color, kind: "num", n: 0 });
    for(n = 1; n <= 9; n++){
      deck.push({ id: id++, color: color, kind: "num", n: n });
      deck.push({ id: id++, color: color, kind: "num", n: n });
    }
    ["skip", "rev", "draw2"].forEach(function(kind){
      deck.push({ id: id++, color: color, kind: kind, n: -1 });
      deck.push({ id: id++, color: color, kind: kind, n: -1 });
    });
  }
  for(k = 0; k < 4; k++) deck.push({ id: id++, color: -1, kind: "wild", n: -1 });
  for(k = 0; k < 4; k++) deck.push({ id: id++, color: -1, kind: "wild4", n: -1 });
  shuffleWith(rng, deck);

  var hands = [0, 1, 2, 3].map(function(){ return deck.splice(0, 7); });
  var drawPile = deck;
  var top = drawPile.pop();
  while(top.kind === "wild" || top.kind === "wild4"){
    drawPile.unshift(top); /* 万能首牌塞回牌堆底重翻 */
    top = drawPile.pop();
  }
  var discard = [top];
  var currentColor = top.color;
  var dir = 1;
  var current = Math.floor(rng() * 4);
  var phase = "play"; /* play | drew（摸到可出，等出或过） */
  var drawnId = null;
  var over = false, winner = -1, finalScores = null;
  var events = ["首牌是" + unoCardName(top) + "，" + seats[current].name + " 先出"];
  var pendingWildId = null, unoArmed = false;
  var lastEl = null, lastSend = null;

  function step(from, n){ return ((from + dir * n) % 4 + 4) % 4; }
  function canPlay(c){
    if(c.kind === "wild" || c.kind === "wild4") return true;
    if(c.color === currentColor) return true;
    if(c.kind === "num" && top.kind === "num" && c.n === top.n) return true;
    if(c.kind !== "num" && c.kind === top.kind) return true;
    return false;
  }
  function handValue(hand){
    return hand.reduce(function(sum, c){ return sum + unoCardValue(c); }, 0);
  }
  function pushEvent(msg){
    events.push(msg);
    if(events.length > 6) events = events.slice(events.length - 6);
  }
  function drawCards(seat, count){
    var got = [];
    for(var i = 0; i < count; i++){
      if(!drawPile.length && discard.length > 1){
        var keepTop = discard[discard.length - 1];
        drawPile = shuffleWith(rng, discard.slice(0, discard.length - 1));
        discard = [keepTop];
        pushEvent("牌堆摸完了，弃牌堆洗匀继续");
      }
      if(!drawPile.length) break;
      var c = drawPile.pop();
      hands[seat].push(c);
      got.push(c);
    }
    return got;
  }
  function finish(winSeat){
    over = true; winner = winSeat;
    var total = 0;
    finalScores = [0, 1, 2, 3].map(function(s){
      if(s === winSeat) return 0;
      var v = handValue(hands[s]);
      total += v;
      return -v;
    });
    finalScores[winSeat] = total;
  }
  function applyPlay(seat, card, action){
    hands[seat] = hands[seat].filter(function(c){ return c.id !== card.id; });
    discard.push(card);
    top = card;
    currentColor = (card.kind === "wild" || card.kind === "wild4")
      ? action.color : card.color;
    phase = "play"; drawnId = null;
    var msg = seats[seat].name + " 打出" + unoCardName(card);
    if(card.kind === "wild" || card.kind === "wild4")
      msg += "，选了" + UNO_COLORS[currentColor].name + "色";
    if(hands[seat].length === 0){
      pushEvent(msg + "，出完啦！");
      finish(seat);
      return;
    }
    if(hands[seat].length === 1){
      if(action.uno){
        msg += "，喊了 UNO！只剩 1 张";
      } else {
        drawCards(seat, 2);
        msg += "，只剩 1 张却没喊 UNO，罚摸 2 张";
      }
    }
    if(card.kind === "skip"){
      msg += "，" + seats[step(seat, 1)].name + " 被跳过";
      current = step(seat, 2);
    } else if(card.kind === "rev"){
      dir = -dir;
      msg += "，方向反转";
      current = step(seat, 1);
    } else if(card.kind === "draw2" || card.kind === "wild4"){
      var victim = step(seat, 1);
      var cnt = card.kind === "draw2" ? 2 : 4;
      drawCards(victim, cnt);
      msg += "，" + seats[victim].name + " 摸 " + cnt + " 张并跳过";
      current = step(seat, 2);
    } else {
      current = step(seat, 1);
    }
    pushEvent(msg);
  }
  function bestColor(hand){
    var counts = [0, 0, 0, 0];
    hand.forEach(function(c){ if(c.color >= 0) counts[c.color]++; });
    var best = 0;
    for(var i = 1; i < 4; i++) if(counts[i] > counts[best]) best = i;
    return best;
  }

  var engine = {
    apply: function(action){
      if(over || !action || typeof action.t !== "string") return false;
      if(action.seat !== current) return false;
      if(action.t === "play"){
        var card = null;
        hands[current].forEach(function(c){ if(c.id === action.id) card = c; });
        if(!card) return false;
        if(phase === "drew" && action.id !== drawnId) return false;
        if(!canPlay(card)) return false;
        if((card.kind === "wild" || card.kind === "wild4")
            && !(action.color >= 0 && action.color <= 3)) return false;
        applyPlay(current, card, action);
        return true;
      }
      if(action.t === "draw"){
        if(phase !== "play") return false;
        var got = drawCards(current, 1);
        if(!got.length){
          pushEvent(seats[current].name + " 没牌可摸，过");
          current = step(current, 1);
          return true;
        }
        if(canPlay(got[0])){
          phase = "drew"; drawnId = got[0].id;
          pushEvent(seats[current].name + " 摸了 1 张，正在考虑出不出");
        } else {
          pushEvent(seats[current].name + " 摸了 1 张，出不了，过");
          current = step(current, 1);
        }
        return true;
      }
      if(action.t === "pass"){
        if(phase !== "drew") return false;
        pushEvent(seats[current].name + " 摸牌后选择过");
        phase = "play"; drawnId = null;
        current = step(current, 1);
        return true;
      }
      return false;
    },
    actor: function(){ return over ? -1 : current; },
    aiAction: function(){
      if(over) return null;
      var hand = hands[current];
      function playAction(card){
        var rest = hand.filter(function(c){ return c.id !== card.id; });
        var act = { t: "play", seat: current, id: card.id };
        if(card.kind === "wild" || card.kind === "wild4")
          act.color = bestColor(rest);
        if(rest.length === 1) act.uno = true; /* 电脑记得喊 UNO */
        return act;
      }
      if(phase === "drew"){
        var drawn = null;
        hand.forEach(function(c){ if(c.id === drawnId) drawn = c; });
        return drawn ? playAction(drawn) : { t: "pass", seat: current };
      }
      var playable = hand.filter(canPlay);
      if(!playable.length) return { t: "draw", seat: current };
      /* 贪心：功能牌优先（+2 > 跳过 > 反转 > +4），数字牌出大的，
         万能留着；同分随机 */
      function priority(c){
        if(c.kind === "draw2") return 30;
        if(c.kind === "skip") return 28;
        if(c.kind === "rev") return 26;
        if(c.kind === "wild4") return 24;
        if(c.kind === "wild") return 10;
        return c.n;
      }
      var bestScore = -1, best = [];
      playable.forEach(function(c){
        var p = priority(c);
        if(p > bestScore){ bestScore = p; best = [c]; }
        else if(p === bestScore) best.push(c);
      });
      return playAction(best[Math.floor(Math.random() * best.length)]);
    },
    done: function(){
      if(!over) return null;
      var lines = [0, 1, 2, 3].map(function(s){
        if(s === winner)
          return seats[s].name + " 出完，得 " + finalScores[s] + " 分";
        return seats[s].name + " 剩 " + hands[s].length + " 张（"
          + handValue(hands[s]) + " 点），扣 " + (-finalScores[s]) + " 分";
      });
      return { scores: finalScores.slice(),
        title: "🏆 " + seats[winner].name + " 出完啦！", lines: lines };
    },
    progressText: function(){
      if(over) return "已结束 · " + seats[winner].name + " 获胜";
      return "还剩 " + hands[mySeat].length + " 张 · "
        + UNO_COLORS[currentColor].name + "色 · "
        + (dir > 0 ? "顺时针" : "逆时针");
    },
    myScore: function(){
      if(over) return finalScores[mySeat];
      return Math.max(0, 300 - handValue(hands[mySeat]) * 2);
    },
    render: function(el, sendAction){
      lastEl = el; lastSend = sendAction;
      var myTurn = !over && current === mySeat;
      if(!myTurn){ pendingWildId = null; unoArmed = false; }
      if(hands[mySeat].length !== 2) unoArmed = false;

      function cardHTML(c, opts){
        opts = opts || {};
        var w = opts.small ? 34 : 48, h = opts.small ? 48 : 68;
        var isWild = c.kind === "wild" || c.kind === "wild4";
        var bg = isWild
          ? "conic-gradient(#d64545 0 25%,#e8b93c 0 50%,#3d9970 0 75%,#3a7bd5 0)"
          : UNO_COLORS[c.color].bg;
        var fg = isWild ? "#fff" : UNO_COLORS[c.color].fg;
        var sub = c.kind === "skip" ? "跳过" : c.kind === "rev" ? "反转"
          : c.kind === "draw2" ? "摸2" : "";
        return '<span style="display:inline-flex;flex-direction:column;'
          + 'align-items:center;justify-content:center;width:' + w + 'px;'
          + 'height:' + h + 'px;margin:2px;border-radius:8px;vertical-align:top;'
          + 'background:' + bg + ';color:' + fg + ';'
          + 'border:2px solid ' + (opts.highlight ? "#d97706" : "rgba(0,0,0,.25)") + ';'
          + (opts.dim ? "opacity:.35;filter:grayscale(.6);" : "")
          + (opts.highlight ? "transform:translateY(-6px);box-shadow:0 4px 8px rgba(0,0,0,.3);" : "")
          + 'font-weight:800;font-size:' + (opts.small ? 13 : 18) + 'px;'
          + 'line-height:1.15;text-shadow:0 1px 2px rgba(0,0,0,.35);">'
          + escFn(unoCardLabel(c))
          + (sub ? '<small style="font-size:10px;">' + sub + "</small>" : "")
          + "</span>";
      }
      function seatBox(idx){
        var now = !over && current === idx;
        return '<div style="flex:1;min-width:0;' + BOX
          + (now ? "outline:2px solid var(--sage,#5f7d5a);" : "") + '">'
          + '<div style="font-weight:700;white-space:nowrap;overflow:hidden;'
          + 'text-overflow:ellipsis;">' + escFn(seats[idx].name)
          + ' <small style="color:var(--muted,#888);">'
          + seatTag(idx, mySeat, false) + (seats[idx].human ? "" : " · 电脑")
          + "</small></div>"
          + '<div style="font-size:13px;color:var(--muted,#666);">还剩 <b>'
          + hands[idx].length + "</b> 张"
          + (hands[idx].length === 1
              ? ' <b style="color:#c0392b;">UNO!</b>' : "")
          + (now ? " · 出牌中" : "") + "</div></div>";
      }

      var html = '<div style="display:flex;gap:8px;flex-wrap:wrap;'
        + 'font-size:14px;margin-bottom:8px;align-items:center;">'
        + "<span>方向 <b>" + (dir > 0 ? "顺时针 ↻" : "逆时针 ↺") + "</b></span>"
        + '<span>当前颜色 <b style="display:inline-block;width:14px;height:14px;'
        + 'border-radius:4px;vertical-align:-2px;background:'
        + UNO_COLORS[currentColor].bg + ';"></b> '
        + UNO_COLORS[currentColor].name + "色</span>"
        + "<span>牌堆剩 <b>" + drawPile.length + "</b> 张</span></div>";

      html += '<div style="display:flex;gap:8px;margin-bottom:8px;">'
        + seatBox((mySeat + 1) % 4) + seatBox((mySeat + 2) % 4)
        + seatBox((mySeat + 3) % 4) + "</div>";

      var center;
      if(over){
        var d = engine.done();
        center = '<div style="text-align:center;"><div style="font-size:20px;'
          + 'font-weight:800;">' + escFn(d.title) + "</div>"
          + d.lines.map(function(l){
              return '<div style="margin-top:4px;">' + escFn(l) + "</div>";
            }).join("") + "</div>";
      } else {
        center = '<div style="display:flex;gap:16px;align-items:center;'
          + 'justify-content:center;">'
          + '<div style="text-align:center;"><div style="font-size:12px;'
          + 'color:var(--muted,#888);">牌堆</div>'
          + '<span style="display:inline-flex;align-items:center;'
          + 'justify-content:center;width:48px;height:68px;border-radius:8px;'
          + 'background:#333;color:#fff;font-weight:800;">UNO</span></div>'
          + '<div style="text-align:center;"><div style="font-size:12px;'
          + 'color:var(--muted,#888);">桌面顶牌 · '
          + UNO_COLORS[currentColor].name + "色</div>"
          + cardHTML(top, {}) + "</div></div>";
      }
      html += '<div style="' + BOX + 'margin-bottom:8px;">' + center
        + '<div style="margin-top:8px;font-size:13px;'
        + 'color:var(--muted,#666);">'
        + events.slice(-3).map(function(e){
            return "<div>" + escFn(e) + "</div>";
          }).join("") + "</div></div>";

      html += '<div style="font-weight:700;margin-bottom:4px;">'
        + escFn(seats[mySeat].name) + "（我）· 还剩 " + hands[mySeat].length
        + " 张</div>";
      html += '<div style="line-height:0;padding-top:8px;">'
        + hands[mySeat].map(function(c){
            var playable = myTurn && canPlay(c)
              && (phase === "play" || c.id === drawnId);
            var inner = cardHTML(c, {
              dim: myTurn && !playable,
              highlight: pendingWildId === c.id
                || (myTurn && phase === "drew" && c.id === drawnId)
            });
            if(playable){
              return '<button type="button" data-uno-card="' + c.id + '" '
                + 'style="border:0;background:none;padding:0;cursor:pointer;">'
                + inner + "</button>";
            }
            return inner;
          }).join("") + "</div>";

      if(over){
        html += '<div style="text-align:center;margin-top:10px;'
          + 'color:var(--muted,#666);">牌局结束，等房主结算。</div>';
      } else if(myTurn && pendingWildId != null){
        html += '<div style="margin-top:10px;font-weight:700;">选一个颜色：</div>'
          + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">'
          + UNO_COLORS.map(function(col, i){
              return '<button type="button" data-uno-color="' + i + '" '
                + 'style="' + BTN + "background:" + col.bg + ";color:" + col.fg
                + ';border-color:transparent;font-weight:800;">'
                + col.name + "色</button>";
            }).join("")
          + '<button type="button" data-uno-act="cancel" style="' + BTN
          + '">取消</button></div>';
      } else if(myTurn){
        var drawnCard = null;
        if(phase === "drew"){
          hands[mySeat].forEach(function(c){
            if(c.id === drawnId) drawnCard = c;
          });
        }
        html += '<div style="margin-top:8px;font-weight:700;">轮到你：'
          + (phase === "drew"
              ? "摸到了" + unoCardName(drawnCard) + "，可以立即出，或过"
              : "点一张能出的牌，或摸牌")
          + "</div>";
        if(hands[mySeat].length === 2){
          html += '<div style="margin-top:4px;color:#c0392b;">出牌后只剩 1 张，'
            + "记得先点亮「喊 UNO」再出牌，没喊会被罚摸 2 张！</div>";
        }
        html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">';
        if(hands[mySeat].length === 2){
          html += '<button type="button" data-uno-act="uno" style="' + BTN
            + (unoArmed
                ? "background:#c0392b;color:#fff;border-color:transparent;font-weight:800;"
                : "border-color:#c0392b;color:#c0392b;font-weight:800;")
            + '">' + (unoArmed ? "已喊 UNO! ✓" : "喊 UNO!") + "</button>";
        }
        if(phase === "play"){
          html += '<button type="button" data-uno-act="draw" style="'
            + BTN_MAIN + '">摸牌</button>';
        } else {
          html += '<button type="button" data-uno-act="pass" style="'
            + BTN + '">不出，过</button>';
        }
        html += "</div>";
      } else {
        html += '<div style="margin-top:10px;color:var(--muted,#666);">等待 '
          + escFn(seats[current].name)
          + (seats[current].human ? " 出牌…" : "（电脑）出牌…") + "</div>";
      }

      el.innerHTML = html;
      if(!el.querySelectorAll) return;
      function rerender(){ if(lastEl) engine.render(lastEl, lastSend); }
      function sendPlay(id, color){
        var act = { t: "play", seat: mySeat, id: id };
        if(color != null) act.color = color;
        if(unoArmed) act.uno = true;
        pendingWildId = null; unoArmed = false;
        sendAction(act);
      }
      Array.prototype.forEach.call(el.querySelectorAll("[data-uno-card]"),
        function(btn){
          btn.addEventListener("click", function(){
            var cid = +btn.getAttribute("data-uno-card");
            var card = null;
            hands[mySeat].forEach(function(c){ if(c.id === cid) card = c; });
            if(!card) return;
            if(card.kind === "wild" || card.kind === "wild4"){
              pendingWildId = cid;
              rerender();
            } else {
              sendPlay(cid, null);
            }
          });
        });
      Array.prototype.forEach.call(el.querySelectorAll("[data-uno-color]"),
        function(btn){
          btn.addEventListener("click", function(){
            if(pendingWildId != null)
              sendPlay(pendingWildId, +btn.getAttribute("data-uno-color"));
          });
        });
      Array.prototype.forEach.call(el.querySelectorAll("[data-uno-act]"),
        function(btn){
          btn.addEventListener("click", function(){
            var act = btn.getAttribute("data-uno-act");
            if(act === "uno"){ unoArmed = !unoArmed; rerender(); }
            else if(act === "cancel"){ pendingWildId = null; rerender(); }
            else if(act === "draw") sendAction({ t: "draw", seat: mySeat });
            else if(act === "pass") sendAction({ t: "pass", seat: mySeat });
          });
        });
    }
  };
  return engine;
};

})(typeof window !== "undefined" ? window : globalThis);
