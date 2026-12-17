/* ================= 同桌共享牌局引擎：麻将 + 狼人杀 =================
   真人同桌同一局，空位电脑补。房主权威 + 种子 + 动作日志重演：
   每端用同一种子建引擎，房主广播每个已生效动作，各端 apply() 重演，
   状态必然一致。AI 动作由房主 aiAction() 计算后同样广播（AI 决策可用
   Math.random，因为广播的是动作本身）。发牌/洗牌/发身份只用种子 RNG。
   手牌与身份各端本地推导，UI 只显示自己的手牌/身份，不展示他人手牌
   与身份（狼人杀终局才揭晓；狼同伴、预言家查验、女巫今晚被刀者只在
   对应玩家自己的 UI 显示）。

   接口（核心层按此调用）：
     ParkTable.mahjong(ctx) / ParkTable.werewolf(ctx) -> engine
     ctx = { seed, seats:[{name,human,id}], mySeat, cfg }
       麻将 seats 长度 4；狼人杀 6 或 9（cfg.ww===0 为 6 人简版，
       否则 9 人标准版；实际以 seats 长度为准）。
     engine = { apply(action)->bool, actor()->seat|-1, aiAction()->action|null,
                done()->null|{scores,title,lines}, progressText()->String,
                myScore()->Number, render(el, sendAction) }
   动作均 JSON 可序列化，并带 seat 字段标明行动者；apply 严格校验，
   非法动作返回 false 且不改状态。

   依赖游客版全局纯函数：mjName / mjHandCounts / mjWin / mjShanten /
   mjWaiting / mjBestDiscard / mjFan（牌 0..33，无百搭 34），esc / toast。

   规则简化（写清）：
   麻将——庄家座位 0，庄 14 张先打，其余 13 张；下家可吃、任何人可碰/
     明杠/胡，响应优先级 胡>碰/杠>吃，逐个询问（同一人可胡又可碰时在
     一次响应里选；一炮多响不做，先问到的胡牌者得）。自己回合可自摸、
     暗杠、加杠（不做抢杠胡）。杠后补摸一张；牌墙为空时不能杠。
     计分用 mjFan 番数：自摸每家付 番×10；点炮时点炮者付 番×20、
     其余两家各付 番×5（胡牌者得总和，零和）。杠不另行收分（只计番）。
     牌墙摸完流局：听牌 +30、一向听 +10、其余 0。
   狼人杀——6 人简版（2 狼/预言家/女巫/2 村民，屠城）或 9 人标准版
     （3 狼/预言家/女巫/猎人/3 村民，屠边：杀光神职或村民）。
     多狼时由座位序第一个存活狼人代表选刀。女巫解药/毒药各一次，
     同夜只能用一种，解药可救自己；猎人被刀/被投可开枪（或不开），
     被毒不能开枪，猎人身份在开枪阶段公开。发言/遗言为预设选项。
     投票不能投自己、不能弃票，平票无人出局。胜负同时达成时先判
     狼人全灭（好人胜）。计分：胜方每人 100、败方 20，终局存活再 +10。
*/
(function(){
"use strict";
window.ParkTable = window.ParkTable || {};

function mulberry32(seed){
  var a = (seed >>> 0) || 1;
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(arr, rng){
  var a = arr.slice();
  for(var i = a.length - 1; i > 0; i--){
    var j = Math.floor(rng() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
var escFn = (typeof esc === "function") ? esc : function(s){
  return String(s).replace(/[&<>"]/g, function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];
  });
};
function isInt(x){ return typeof x === "number" && isFinite(x) && Math.floor(x) === x; }
function pick(arr){ return arr[Math.floor(Math.random() * arr.length)]; }

var BTN = "display:inline-block;margin:2px;padding:6px 12px;border:1px solid #b08d57;" +
  "border-radius:8px;background:#fff8ec;color:#4a3520;font-size:14px;cursor:pointer";
var BTN_MAIN = BTN + ";background:#b08d57;color:#fff;font-weight:bold";
var BOX = "border:1px solid #e3d3b8;border-radius:10px;padding:8px 10px;margin:6px 0;background:#fffdf7";
var LOG = "max-height:150px;overflow-y:auto;font-size:13px;line-height:1.7;color:#5a4a33;" +
  "border:1px solid #e3d3b8;border-radius:10px;padding:6px 10px;background:#fffdf7";

/* ================= 麻将 ================= */
ParkTable.mahjong = function(ctx){
  var seats = ctx.seats, mySeat = ctx.mySeat;
  var rng = mulberry32(ctx.seed);
  var wall = [];
  for(var k = 0; k < 34; k++) for(var c = 0; c < 4; c++) wall.push(k);
  wall = shuffled(wall, rng);
  var hands = [[], [], [], []], melds = [[], [], [], []], rivers = [[], [], [], []];
  var i, s;
  for(s = 0; s < 4; s++){
    var n = (s === 0 ? 14 : 13);
    hands[s] = wall.splice(0, n).sort(function(a, b){ return a - b; });
  }
  var current = 0;              /* 当前应打牌的座位（discard 阶段） */
  var phase = "discard";        /* discard | respond | over */
  var pending = null;           /* {from, tile, queue:[{seat,opts}], idx} */
  var drawnKind = -1, kanWin = false, turnCount = 0;
  var result = null;
  var log = ["开局：庄家 " + seats[0].name + " 先打，牌墙剩 " + wall.length + " 张。"];
  var selIdx = -1;              /* UI 选中的手牌下标（闭包内选择状态） */

  function countsOf(seat){ return mjHandCounts(hands[seat]).counts; }
  function name(seat){ return seats[seat].name; }
  function removeTiles(seat, tiles){
    for(var t = 0; t < tiles.length; t++){
      var ix = hands[seat].indexOf(tiles[t]);
      if(ix < 0) return false;
      hands[seat].splice(ix, 1);
    }
    return true;
  }
  function hasTiles(seat, tiles){
    var counts = countsOf(seat), need = {};
    for(var t = 0; t < tiles.length; t++){
      need[tiles[t]] = (need[tiles[t]] || 0) + 1;
      if(counts[tiles[t]] < need[tiles[t]]) return false;
    }
    return true;
  }

  function chowOptions(seat, tile){
    var out = [];
    if(tile >= 27) return out;
    var counts = countsOf(seat);
    for(var start = tile - 2; start <= tile; start++){
      if(start < 0 || start % 9 > 6 || Math.floor(start / 9) !== Math.floor(tile / 9)) continue;
      var others = [start, start + 1, start + 2].filter(function(x){ return x !== tile; });
      if(counts[others[0]] > 0 && counts[others[1]] > 0) out.push(others);
    }
    return out;
  }
  function responseOptions(seat, tile, from){
    var counts = countsOf(seat);
    counts[tile]++;
    var hu = mjWin(counts, 0);
    counts[tile]--;
    return {
      hu: hu,
      pong: counts[tile] >= 2,
      kong: counts[tile] >= 3 && wall.length > 0,
      chow: (seat === (from + 1) % 4) ? chowOptions(seat, tile) : []
    };
  }
  function buildQueue(from, tile){
    var q = [];
    for(var d = 1; d < 4; d++){
      var seat = (from + d) % 4;
      var opts = responseOptions(seat, tile, from);
      if(!opts.hu && !opts.pong && !opts.kong && !opts.chow.length) continue;
      var tier = opts.hu ? 0 : (opts.pong || opts.kong) ? 1 : 2;
      q.push({ seat: seat, opts: opts, tier: tier, dist: d });
    }
    q.sort(function(a, b){ return a.tier - b.tier || a.dist - b.dist; });
    return q;
  }

  function drawFor(seat, afterKong){
    if(!wall.length){ finishDraw(); return; }
    var tile = wall.pop();
    hands[seat].push(tile);
    hands[seat].sort(function(a, b){ return a - b; });
    current = seat; phase = "discard"; pending = null;
    drawnKind = tile; kanWin = !!afterKong;
  }
  function nextDraw(from){
    if(!wall.length){ finishDraw(); return; }
    turnCount++;
    drawFor((from + 1) % 4, false);
  }
  function claimRiverTile(from){
    rivers[from].pop(); /* 被吃/碰/杠/胡的牌离开弃牌河 */
  }

  function finishHu(winner, loser, zimo){
    var counts = countsOf(winner);
    if(!zimo) counts[pending.tile]++;
    var fanInfo = mjFan(counts, melds[winner], 0, zimo, zimo && kanWin);
    var fan = fanInfo.fan, scores = [0, 0, 0, 0], lines = [], p;
    if(zimo){
      for(p = 0; p < 4; p++) if(p !== winner){ scores[p] = -fan * 10; scores[winner] += fan * 10; }
      lines.push(name(winner) + " 自摸胡牌（" + fan + " 番），每家付 " + (fan * 10) + " 分。");
    } else {
      scores[loser] = -fan * 20; scores[winner] += fan * 20;
      for(p = 0; p < 4; p++) if(p !== winner && p !== loser){
        scores[p] = -fan * 5; scores[winner] += fan * 5;
      }
      lines.push(name(winner) + " 胡了 " + name(loser) + " 打出的 " + mjName(pending.tile) +
        "（" + fan + " 番）：点炮者付 " + (fan * 20) + " 分，其余两家各付 " + (fan * 5) + " 分。");
    }
    lines.push("番型：" + fanInfo.list.join("、"));
    var winHand = hands[winner].slice();
    if(!zimo) winHand.push(pending.tile);
    winHand.sort(function(a, b){ return a - b; });
    lines.push(name(winner) + " 手牌：" + winHand.map(mjName).join(" ") +
      (melds[winner].length ? "；副露：" + melds[winner].map(function(m){
        return m.tiles.map(mjName).join("");
      }).join(" / ") : ""));
    for(p = 0; p < 4; p++) lines.push(name(p) + "：" + (scores[p] > 0 ? "+" : "") + scores[p] + " 分");
    phase = "over"; pending = null;
    result = { scores: scores, title: name(winner) + (zimo ? " 自摸胡牌" : " 胡牌"), lines: lines };
    log.push(result.title + "，" + fan + " 番。");
  }
  function finishDraw(){
    var scores = [0, 0, 0, 0], lines = ["牌墙摸完，流局。"];
    for(var p = 0; p < 4; p++){
      var sh = mjShanten(countsOf(p), melds[p].length);
      scores[p] = sh <= 0 ? 30 : (sh === 1 ? 10 : 0);
      lines.push(name(p) + "：" + (sh <= 0 ? "听牌" : sh + " 向听") + "，+" + scores[p] + " 分");
    }
    phase = "over"; pending = null;
    result = { scores: scores, title: "流局", lines: lines };
    log.push("牌墙摸完，流局。");
  }

  function actor(){
    if(phase === "over") return -1;
    if(phase === "respond") return pending.queue[pending.idx].seat;
    return current;
  }

  function apply(action){
    if(phase === "over" || !action || typeof action !== "object") return false;
    var act = actor();
    if(action.seat !== undefined && action.seat !== act) return false;

    if(phase === "discard"){
      if(action.type === "discard"){
        if(!isInt(action.tile) || action.tile < 0 || action.tile > 33) return false;
        if(hands[current].indexOf(action.tile) < 0) return false;
        var from = current, tile = action.tile;
        removeTiles(from, [tile]);
        rivers[from].push(tile);
        drawnKind = -1; kanWin = false;
        log.push(name(from) + " 打出 " + mjName(tile) + "。");
        var q = buildQueue(from, tile);
        if(q.length){ phase = "respond"; pending = { from: from, tile: tile, queue: q, idx: 0 }; }
        else nextDraw(from);
        return true;
      }
      if(action.type === "zimo"){
        if(hands[current].length % 3 !== 2) return false;
        if(!mjWin(countsOf(current), 0)) return false;
        log.push(name(current) + " 自摸！");
        finishHu(current, -1, true);
        return true;
      }
      if(action.type === "kong"){
        if(!isInt(action.tile) || action.tile < 0 || action.tile > 33) return false;
        if(!wall.length) return false;
        var counts = countsOf(current);
        if(action.mode === "concealed"){
          if(counts[action.tile] < 4) return false;
          removeTiles(current, [action.tile, action.tile, action.tile, action.tile]);
          melds[current].push({ type: "kan", tiles: [action.tile, action.tile, action.tile, action.tile], open: false });
          log.push(name(current) + " 暗杠 " + mjName(action.tile) + "，补摸一张。");
        } else if(action.mode === "added"){
          var pon = null;
          for(i = 0; i < melds[current].length; i++)
            if(melds[current][i].type === "pon" && melds[current][i].tiles[0] === action.tile) pon = melds[current][i];
          if(!pon || counts[action.tile] < 1) return false;
          removeTiles(current, [action.tile]);
          pon.type = "kan"; pon.tiles.push(action.tile);
          log.push(name(current) + " 加杠 " + mjName(action.tile) + "，补摸一张。");
        } else return false;
        drawFor(current, true);
        return true;
      }
      return false;
    }

    if(phase === "respond"){
      if(action.type !== "respond") return false;
      var entry = pending.queue[pending.idx], seat = entry.seat, opts = entry.opts;
      var tile2 = pending.tile, from2 = pending.from;
      if(action.choice === "pass"){
        pending.idx++;
        if(pending.idx >= pending.queue.length){ var f = from2; pending = null; nextDraw(f); }
        return true;
      }
      if(action.choice === "hu"){
        if(!opts.hu) return false;
        log.push(name(seat) + " 胡牌！");
        finishHu(seat, from2, false);
        return true;
      }
      if(action.choice === "pong"){
        if(!opts.pong || !hasTiles(seat, [tile2, tile2])) return false;
        removeTiles(seat, [tile2, tile2]);
        melds[seat].push({ type: "pon", tiles: [tile2, tile2, tile2], open: true });
        claimRiverTile(from2);
        log.push(name(seat) + " 碰 " + mjName(tile2) + "。");
        current = seat; phase = "discard"; pending = null; drawnKind = -1; kanWin = false;
        return true;
      }
      if(action.choice === "kong"){
        if(!opts.kong || !hasTiles(seat, [tile2, tile2, tile2])) return false;
        removeTiles(seat, [tile2, tile2, tile2]);
        melds[seat].push({ type: "kan", tiles: [tile2, tile2, tile2, tile2], open: true });
        claimRiverTile(from2);
        log.push(name(seat) + " 明杠 " + mjName(tile2) + "，补摸一张。");
        drawFor(seat, true);
        return true;
      }
      if(action.choice === "chow"){
        if(!Array.isArray(action.tiles) || action.tiles.length !== 2) return false;
        var want = action.tiles.slice().sort(function(a, b){ return a - b; });
        var ok = opts.chow.some(function(o){
          var oo = o.slice().sort(function(a, b){ return a - b; });
          return oo[0] === want[0] && oo[1] === want[1];
        });
        if(!ok || !hasTiles(seat, want)) return false;
        removeTiles(seat, want);
        var seq = want.concat([tile2]).sort(function(a, b){ return a - b; });
        melds[seat].push({ type: "chow", tiles: seq, open: true });
        claimRiverTile(from2);
        log.push(name(seat) + " 吃 " + mjName(tile2) + "（" + seq.map(mjName).join("") + "）。");
        current = seat; phase = "discard"; pending = null; drawnKind = -1; kanWin = false;
        return true;
      }
      return false;
    }
    return false;
  }

  function aiAction(){
    var act = actor();
    if(act < 0) return null;
    if(phase === "respond"){
      var entry = pending.queue[pending.idx], opts = entry.opts, seat = act;
      if(opts.hu) return { type: "respond", seat: seat, choice: "hu" };
      if(opts.kong) return { type: "respond", seat: seat, choice: "kong" };
      if(opts.pong){
        var before = mjShanten(countsOf(seat), melds[seat].length);
        var c = countsOf(seat); c[pending.tile] -= 2;
        var after = mjShanten(c, melds[seat].length + 1);
        if(after <= before || Math.random() < 0.75)
          return { type: "respond", seat: seat, choice: "pong" };
      }
      if(opts.chow.length){
        var before2 = mjShanten(countsOf(seat), melds[seat].length);
        for(var o = 0; o < opts.chow.length; o++){
          var c2 = countsOf(seat);
          c2[opts.chow[o][0]]--; c2[opts.chow[o][1]]--;
          if(mjShanten(c2, melds[seat].length + 1) < before2)
            return { type: "respond", seat: seat, choice: "chow", tiles: opts.chow[o].slice() };
        }
      }
      return { type: "respond", seat: seat, choice: "pass" };
    }
    /* discard 阶段 */
    var counts = countsOf(act);
    if(hands[act].length % 3 === 2 && mjWin(counts, 0))
      return { type: "zimo", seat: act };
    if(wall.length && Math.random() < 0.8){
      for(var kk = 0; kk < 34; kk++)
        if(counts[kk] === 4) return { type: "kong", seat: act, mode: "concealed", tile: kk };
      for(var m = 0; m < melds[act].length; m++)
        if(melds[act][m].type === "pon" && counts[melds[act][m].tiles[0]] >= 1)
          return { type: "kong", seat: act, mode: "added", tile: melds[act][m].tiles[0] };
    }
    var safe = {};
    rivers.forEach(function(r){ r.forEach(function(t){ safe[t] = true; }); });
    var discard = mjBestDiscard(countsOf(act), melds[act].length, 0, safe);
    if(discard < 0 || hands[act].indexOf(discard) < 0) discard = hands[act][0];
    return { type: "discard", seat: act, tile: discard };
  }

  function tileHtml(k, extra){
    var color = k >= 27 ? "#333" : (k < 9 ? "#b03a2e" : (k < 18 ? "#1e8449" : "#2471a3"));
    return '<span style="display:inline-block;min-width:30px;text-align:center;margin:1px;' +
      'padding:3px 2px;border:1px solid #cbb27f;border-radius:5px;' +
      'background:#fff;color:' + color + ';font-size:13px;font-weight:bold;' + (extra || "") + '">' +
      escFn(mjName(k)) + "</span>";
  }
  function meldHtml(seat){
    if(!melds[seat].length) return '<span style="color:#999">无副露</span>';
    return melds[seat].map(function(m){
      var label = m.type === "chow" ? "吃" : m.type === "pon" ? "碰" : (m.open ? "杠" : "暗杠");
      return '<span style="margin-right:6px">' + label + " " +
        m.tiles.map(function(t){ return tileHtml(t); }).join("") + "</span>";
    }).join("");
  }

  function render(el, sendAction){
    var act = actor(), html = "";
    html += '<div style="font-weight:bold;font-size:16px;margin:4px 0">🀄 麻将同桌' +
      ' <span style="font-weight:normal;font-size:13px;color:#7a6a4f">牌墙剩 ' + wall.length + " 张</span></div>";
    if(phase === "over"){
      html += '<div style="' + BOX + '"><b>' + escFn(result.title) + "</b><br>" +
        result.lines.map(escFn).join("<br>") + "</div>";
    } else if(act === mySeat){
      html += '<div style="color:#b03a2e;font-weight:bold;margin:4px 0">' +
        (phase === "respond"
          ? name(pending.from) + " 打出了 " + mjName(pending.tile) + "，轮到你响应！"
          : "轮到你打牌") + "</div>";
    } else {
      html += '<div style="color:#7a6a4f;margin:4px 0">等待 ' + escFn(name(act)) +
        (seats[act].human ? " 行动…" : "（电脑）行动…") + "</div>";
    }
    for(s = 0; s < 4; s++){
      var tags = [];
      if(s === 0) tags.push("庄");
      if(s === mySeat) tags.push("我");
      tags.push(seats[s].human ? "真人" : "电脑");
      if(s === act && phase !== "over") tags.push("行动中");
      html += '<div style="' + BOX + (s === act && phase !== "over" ? ";border-color:#b03a2e" : "") + '">' +
        "<b>" + escFn(name(s)) + "</b> <span style='color:#7a6a4f;font-size:12px'>" +
        tags.join(" · ") + " · 手牌 " + hands[s].length + " 张</span><br>" +
        "副露：" + meldHtml(s) + "<br>弃牌：" +
        (rivers[s].length ? rivers[s].map(function(t){ return tileHtml(t); }).join("") :
          '<span style="color:#999">无</span>') + "</div>";
    }
    if(mySeat >= 0 && mySeat < 4){
      var myCounts = countsOf(mySeat);
      html += '<div style="' + BOX + '"><b>我的手牌</b>';
      if(hands[mySeat].length % 3 === 1){
        var waiting = (typeof mjWaiting === "function") ? mjWaiting(myCounts, 0) : [];
        if(waiting.length)
          html += ' <span style="color:#b03a2e;font-weight:bold">听牌：' +
            waiting.map(mjName).join("、") + "</span>";
        else
          html += ' <span style="color:#7a6a4f">' +
            mjShanten(myCounts, melds[mySeat].length) + " 向听</span>";
      }
      html += "<br>";
      var drawnShown = false;
      hands[mySeat].forEach(function(t, ix){
        var isDrawn = (phase === "discard" && current === mySeat && t === drawnKind && !drawnShown);
        if(isDrawn) drawnShown = true;
        html += '<button data-mj-tile="' + ix + '" style="margin:1px;padding:5px 3px;min-width:38px;' +
          "border:2px solid " + (ix === selIdx ? "#b03a2e" : "#cbb27f") + ";border-radius:6px;background:" +
          (ix === selIdx ? "#fdecea" : isDrawn ? "#eaf4ff" : "#fff") +
          ';font-size:14px;font-weight:bold;cursor:pointer">' + escFn(mjName(t)) + "</button>";
      });
      html += "</div>";
      /* 操作区 */
      if(phase === "discard" && act === mySeat){
        html += "<div>";
        if(hands[mySeat].length % 3 === 2 && mjWin(myCounts, 0))
          html += '<button data-mj-act="zimo" style="' + BTN_MAIN + '">自摸胡！</button>';
        if(wall.length){
          for(k = 0; k < 34; k++)
            if(myCounts[k] === 4)
              html += '<button data-mj-act="kong-concealed" data-tile="' + k + '" style="' + BTN +
                '">暗杠 ' + escFn(mjName(k)) + "</button>";
          melds[mySeat].forEach(function(m){
            if(m.type === "pon" && myCounts[m.tiles[0]] >= 1)
              html += '<button data-mj-act="kong-added" data-tile="' + m.tiles[0] + '" style="' + BTN +
                '">加杠 ' + escFn(mjName(m.tiles[0])) + "</button>";
          });
        }
        if(selIdx >= 0 && selIdx < hands[mySeat].length)
          html += '<button data-mj-act="discard" style="' + BTN_MAIN + '">打出 ' +
            escFn(mjName(hands[mySeat][selIdx])) + "</button>";
        else
          html += '<span style="color:#7a6a4f;font-size:13px">点一张手牌选中，再点「打出」（或再点一次直接打出）</span>';
        html += "</div>";
      }
      if(phase === "respond" && act === mySeat){
        var opts = pending.queue[pending.idx].opts;
        html += "<div>";
        if(opts.hu) html += '<button data-mj-act="resp-hu" style="' + BTN_MAIN + '">胡！</button>';
        if(opts.pong) html += '<button data-mj-act="resp-pong" style="' + BTN + '">碰</button>';
        if(opts.kong) html += '<button data-mj-act="resp-kong" style="' + BTN + '">杠</button>';
        opts.chow.forEach(function(o, oi){
          var seq = o.concat([pending.tile]).sort(function(a, b){ return a - b; });
          html += '<button data-mj-act="resp-chow" data-oi="' + oi + '" style="' + BTN + '">吃 ' +
            seq.map(mjName).join("") + "</button>";
        });
        html += '<button data-mj-act="resp-pass" style="' + BTN + '">过</button></div>';
      }
    }
    html += '<div style="' + LOG + ';margin-top:6px">' +
      log.slice(-10).map(escFn).join("<br>") + "</div>";
    el.innerHTML = html;
    if(!el.querySelectorAll) return;
    var tileBtns = el.querySelectorAll("[data-mj-tile]");
    Array.prototype.forEach.call(tileBtns, function(btn){
      btn.addEventListener("click", function(){
        var ix = parseInt(btn.getAttribute("data-mj-tile"), 10);
        if(phase === "discard" && actor() === mySeat && ix === selIdx){
          selIdx = -1;
          sendAction({ type: "discard", seat: mySeat, tile: hands[mySeat][ix] });
        } else {
          selIdx = ix;
          render(el, sendAction);
        }
      });
    });
    var actBtns = el.querySelectorAll("[data-mj-act]");
    Array.prototype.forEach.call(actBtns, function(btn){
      btn.addEventListener("click", function(){
        var a = btn.getAttribute("data-mj-act");
        if(a === "discard" && selIdx >= 0){
          var t = hands[mySeat][selIdx]; selIdx = -1;
          sendAction({ type: "discard", seat: mySeat, tile: t });
        } else if(a === "zimo") sendAction({ type: "zimo", seat: mySeat });
        else if(a === "kong-concealed")
          sendAction({ type: "kong", seat: mySeat, mode: "concealed", tile: parseInt(btn.getAttribute("data-tile"), 10) });
        else if(a === "kong-added")
          sendAction({ type: "kong", seat: mySeat, mode: "added", tile: parseInt(btn.getAttribute("data-tile"), 10) });
        else if(a === "resp-hu") sendAction({ type: "respond", seat: mySeat, choice: "hu" });
        else if(a === "resp-pong") sendAction({ type: "respond", seat: mySeat, choice: "pong" });
        else if(a === "resp-kong") sendAction({ type: "respond", seat: mySeat, choice: "kong" });
        else if(a === "resp-pass") sendAction({ type: "respond", seat: mySeat, choice: "pass" });
        else if(a === "resp-chow"){
          var oi = parseInt(btn.getAttribute("data-oi"), 10);
          var o = pending.queue[pending.idx].opts.chow[oi];
          sendAction({ type: "respond", seat: mySeat, choice: "chow", tiles: o.slice() });
        }
      });
    });
  }

  return {
    apply: apply,
    actor: actor,
    aiAction: aiAction,
    done: function(){
      return result ? { scores: result.scores.slice(), title: result.title, lines: result.lines.slice() } : null;
    },
    progressText: function(){
      if(phase === "over") return "麻将 · " + result.title;
      return "麻将 · 牌墙剩 " + wall.length + " 张 · 轮到 " + name(actor());
    },
    myScore: function(){
      if(mySeat < 0 || mySeat > 3) return 0;
      if(result) return result.scores[mySeat];
      var sh = mjShanten(countsOf(mySeat), melds[mySeat].length);
      return Math.max(0, 40 - sh * 10) + melds[mySeat].length * 5;
    },
    render: render
  };
};

/* ================= 狼人杀 ================= */
var WW_ROLE = {
  wolf:     { name: "狼人",   icon: "🐺", camp: "wolf", desc: "夜里和同伴一起选一个人刀掉，白天伪装成好人。" },
  seer:     { name: "预言家", icon: "🔮", camp: "good", desc: "每晚可查验一名玩家是好人还是狼人。" },
  witch:    { name: "女巫",   icon: "🧪", camp: "good", desc: "有一瓶解药（救今晚被刀者）和一瓶毒药（毒一人），各用一次。" },
  hunter:   { name: "猎人",   icon: "🏹", camp: "good", desc: "被刀或被投票出局时可开枪带走一人，被毒死不能开枪。" },
  villager: { name: "村民",   icon: "🧑‍🌾", camp: "good", desc: "靠发言和投票找出狼人。" }
};

ParkTable.werewolf = function(ctx){
  var seats = ctx.seats, mySeat = ctx.mySeat, cfg = ctx.cfg || {};
  var n = seats.length;
  var standard = (n === 9) || (n !== 6 && cfg.ww !== 0);
  var rolePool = standard
    ? ["wolf", "wolf", "wolf", "seer", "witch", "hunter", "villager", "villager", "villager"]
    : ["wolf", "wolf", "seer", "witch", "villager", "villager"];
  n = rolePool.length;
  var roles = shuffled(rolePool, mulberry32(ctx.seed));
  var alive = [], i;
  for(i = 0; i < n; i++) alive.push(true);
  var day = 1;
  var phase = "wolf"; /* wolf|seer|witch|hunter|speech|vote|lastwords|over */
  var wolfTarget = -1, poisonTarget = -1, savedTonight = false;
  var antidoteUsed = false, poisonUsed = false;
  var seerChecks = [];            /* {day,target,isWolf}，只在预言家 UI 显示 */
  var witchKnown = null;          /* {day,target}，只在女巫 UI 显示 */
  var queue = [], qIdx = 0;       /* speech / vote 顺序 */
  var votes = {};                 /* seat -> target（本轮） */
  var suspectCount = {}, claims = []; /* 本日发言推导：{seat,kind,target} */
  var hunterSeat = -1, hunterReturn = "speech"; /* speech|night */
  var lastwordsSeat = -1, lastwordsHunter = false;
  var result = null;
  var log = ["第 1 夜，天黑请闭眼。" + (standard
    ? "本局 9 人标准版：3 狼、预言家、女巫、猎人、3 村民，屠边（杀光神职或村民狼胜）。"
    : "本局 6 人简版：2 狼、预言家、女巫、2 村民，屠城（杀光所有好人狼胜）。")];

  function name(seat){ return seats[seat].name; }
  function roleOf(kind){
    for(var s2 = 0; s2 < n; s2++) if(roles[s2] === kind) return s2;
    return -1;
  }
  function aliveSeats(){
    var out = [];
    for(var s2 = 0; s2 < n; s2++) if(alive[s2]) out.push(s2);
    return out;
  }
  function firstAliveWolf(){
    for(var s2 = 0; s2 < n; s2++) if(alive[s2] && roles[s2] === "wolf") return s2;
    return -1;
  }

  function checkWin(){
    var wolves = 0, gods = 0, villagers = 0, goods = 0;
    for(var s2 = 0; s2 < n; s2++){
      if(!alive[s2]) continue;
      if(roles[s2] === "wolf") wolves++;
      else {
        goods++;
        if(roles[s2] === "villager") villagers++; else gods++;
      }
    }
    var wolfWin = null;
    if(wolves === 0) wolfWin = false;
    else if(standard ? (gods === 0 || villagers === 0) : goods === 0) wolfWin = true;
    if(wolfWin === null) return false;
    phase = "over";
    var scores = [], lines = [];
    lines.push(wolfWin ? "狼人阵营获胜！" : "好人阵营获胜！");
    for(var s3 = 0; s3 < n; s3++){
      var win = (roles[s3] === "wolf") === wolfWin;
      scores[s3] = (win ? 100 : 20) + (alive[s3] ? 10 : 0);
      lines.push(name(s3) + "：" + WW_ROLE[roles[s3]].name +
        (alive[s3] ? "（存活）" : "（出局）") + "，" + scores[s3] + " 分");
    }
    result = { scores: scores, title: wolfWin ? "🐺 狼人获胜" : "🌞 好人获胜", lines: lines };
    log.push(result.title + "，身份揭晓。");
    return true;
  }

  function startNight(){
    day++;
    wolfTarget = -1; poisonTarget = -1; savedTonight = false;
    phase = "wolf";
    log.push("第 " + day + " 夜，天黑请闭眼。");
  }
  function startSpeech(){
    queue = aliveSeats(); qIdx = 0;
    suspectCount = {}; claims = [];
    phase = "speech";
    log.push("第 " + day + " 天白天，依次发言。");
  }
  function startVote(){
    queue = aliveSeats(); qIdx = 0; votes = {};
    phase = "vote";
    log.push("发言结束，开始投票（不能投自己，不能弃票，平票无人出局）。");
  }
  function afterDeaths(next){
    if(checkWin()) return;
    if(next === "speech") startSpeech();
    else startNight();
  }
  function resolveNight(){
    var deaths = []; /* {seat, cause} */
    if(wolfTarget >= 0 && !savedTonight)
      deaths.push({ seat: wolfTarget, cause: poisonTarget === wolfTarget ? "poison" : "wolf" });
    if(poisonTarget >= 0 && poisonTarget !== wolfTarget)
      deaths.push({ seat: poisonTarget, cause: "poison" });
    deaths.forEach(function(d){ alive[d.seat] = false; });
    if(!deaths.length) log.push("天亮了，昨夜是平安夜，无人倒下。");
    else log.push("天亮了，昨夜倒下的是：" +
      deaths.map(function(d){ return name(d.seat); }).join("、") + "。");
    var hunterDeath = null;
    deaths.forEach(function(d){
      if(roles[d.seat] === "hunter" && d.cause !== "poison") hunterDeath = d;
    });
    if(hunterDeath){
      hunterSeat = hunterDeath.seat; hunterReturn = "speech";
      phase = "hunter";
      log.push(name(hunterSeat) + " 是猎人，可以开枪带走一人（也可以不开枪）。");
    } else afterDeaths("speech");
  }
  function afterWitchOrSkip(){
    resolveNight();
  }
  function toSeerOrWitch(){
    var seer = roleOf("seer");
    if(seer >= 0 && alive[seer]){ phase = "seer"; return; }
    toWitchOrResolve();
  }
  function toWitchOrResolve(){
    var witch = roleOf("witch");
    if(witch >= 0 && alive[witch]){
      phase = "witch";
      witchKnown = { day: day, target: wolfTarget };
      return;
    }
    afterWitchOrSkip();
  }

  function actor(){
    if(phase === "over") return -1;
    if(phase === "wolf") return firstAliveWolf();
    if(phase === "seer") return roleOf("seer");
    if(phase === "witch") return roleOf("witch");
    if(phase === "hunter") return hunterSeat;
    if(phase === "lastwords") return lastwordsSeat;
    if(phase === "speech" || phase === "vote")
      return qIdx < queue.length ? queue[qIdx] : -1;
    return -1;
  }

  var SPEECH_KINDS = ["good", "suspect", "trust", "follow", "claimSeer", "claimSeerGood"];
  var LASTWORDS_KINDS = ["good", "suspect", "trust", "claimSeer", "claimSeerGood", "silent"];
  function speechText(kind, target, isLast){
    switch(kind){
      case "good": return isLast ? "我是好人，你们投错了。" : "我是好人，先听听大家的。";
      case "suspect": return "我觉得" + name(target) + "有点可疑。";
      case "trust": return "我暂时相信" + name(target) + "。";
      case "follow": return "信息不多，我先跟大家的票。";
      case "claimSeer": return "我是预言家，我查了" + name(target) + "，是狼人！";
      case "claimSeerGood": return "我是预言家，我查了" + name(target) + "，是好人（金水）。";
      case "silent": return "没什么好说的，祝好人获胜。";
    }
    return "";
  }
  function validSpeech(action, act, kinds){
    if(kinds.indexOf(action.kind) < 0) return false;
    if(action.kind === "suspect" || action.kind === "trust" ||
       action.kind === "claimSeer" || action.kind === "claimSeerGood"){
      if(!isInt(action.target) || action.target < 0 || action.target >= n) return false;
      if(action.target === act || !alive[action.target]) return false;
    }
    return true;
  }
  function recordSpeech(act, action){
    if(action.kind === "suspect")
      suspectCount[action.target] = (suspectCount[action.target] || 0) + 1;
    if(action.kind === "claimSeer"){
      suspectCount[action.target] = (suspectCount[action.target] || 0) + 3;
      claims.push({ seat: act, kind: action.kind, target: action.target });
    }
    if(action.kind === "claimSeerGood")
      claims.push({ seat: act, kind: action.kind, target: action.target });
  }

  function apply(action){
    if(phase === "over" || !action || typeof action !== "object") return false;
    var act = actor();
    if(act < 0) return false;
    if(action.seat !== undefined && action.seat !== act) return false;
    var t = action.target;

    if(phase === "wolf"){
      if(action.type !== "wolf") return false;
      if(!isInt(t) || t < 0 || t >= n || !alive[t] || roles[t] === "wolf") return false;
      wolfTarget = t;
      toSeerOrWitch();
      return true;
    }
    if(phase === "seer"){
      if(action.type !== "seer") return false;
      if(!isInt(t) || t < 0 || t >= n || !alive[t] || t === act) return false;
      var checked = {};
      seerChecks.forEach(function(c){ checked[c.target] = true; });
      var hasUnchecked = aliveSeats().some(function(s2){ return s2 !== act && !checked[s2]; });
      if(hasUnchecked && checked[t]) return false;
      seerChecks.push({ day: day, target: t, isWolf: roles[t] === "wolf" });
      toWitchOrResolve();
      return true;
    }
    if(phase === "witch"){
      if(action.type !== "witch") return false;
      if(action.choice === "save"){
        if(antidoteUsed || wolfTarget < 0) return false;
        antidoteUsed = true; savedTonight = true;
      } else if(action.choice === "poison"){
        if(poisonUsed) return false;
        if(!isInt(t) || t < 0 || t >= n || !alive[t] || t === act) return false;
        poisonUsed = true; poisonTarget = t;
      } else if(action.choice === "pass"){
        /* 不用药 */
      } else return false;
      afterWitchOrSkip();
      return true;
    }
    if(phase === "hunter"){
      if(action.type !== "shoot") return false;
      if(t !== -1 && (!isInt(t) || t < 0 || t >= n || !alive[t] || t === act)) return false;
      if(t >= 0){
        alive[t] = false;
        log.push(name(act) + " 开枪带走了 " + name(t) + "。");
      } else log.push(name(act) + " 没有开枪。");
      var ret = hunterReturn; hunterSeat = -1;
      afterDeaths(ret);
      return true;
    }
    if(phase === "speech"){
      if(action.type !== "speech" || !validSpeech(action, act, SPEECH_KINDS)) return false;
      log.push(name(act) + " 发言：「" + speechText(action.kind, action.target, false) + "」");
      recordSpeech(act, action);
      qIdx++;
      if(qIdx >= queue.length) startVote();
      return true;
    }
    if(phase === "vote"){
      if(action.type !== "vote") return false;
      if(!isInt(t) || t < 0 || t >= n || !alive[t] || t === act) return false;
      votes[act] = t;
      log.push(name(act) + " 投给了 " + name(t) + "。");
      qIdx++;
      if(qIdx < queue.length) return true;
      var tally = {}, best = -1, bestCount = 0, tie = false;
      Object.keys(votes).forEach(function(voter){
        var target = votes[voter];
        tally[target] = (tally[target] || 0) + 1;
      });
      Object.keys(tally).forEach(function(target){
        if(tally[target] > bestCount){ bestCount = tally[target]; best = +target; tie = false; }
        else if(tally[target] === bestCount) tie = true;
      });
      if(tie || best < 0){
        log.push("投票平票，无人出局。");
        afterDeaths("night");
      } else {
        alive[best] = false;
        log.push(name(best) + " 被投票出局（" + bestCount + " 票），请留遗言。");
        lastwordsSeat = best;
        lastwordsHunter = roles[best] === "hunter";
        phase = "lastwords";
      }
      return true;
    }
    if(phase === "lastwords"){
      if(action.type !== "lastwords" || !validSpeech(action, act, LASTWORDS_KINDS)) return false;
      log.push(name(act) + " 遗言：「" + speechText(action.kind, action.target, true) + "」");
      recordSpeech(act, action);
      lastwordsSeat = -1;
      if(lastwordsHunter){
        lastwordsHunter = false;
        hunterSeat = act; hunterReturn = "night";
        phase = "hunter";
        log.push(name(act) + " 是猎人，可以开枪带走一人（也可以不开枪）。");
      } else afterDeaths("night");
      return true;
    }
    return false;
  }

  function mostSuspected(exclude){
    var best = -1, bestCount = 0;
    aliveSeats().forEach(function(s2){
      if(exclude.indexOf(s2) >= 0) return;
      var c = suspectCount[s2] || 0;
      if(c > bestCount){ bestCount = c; best = s2; }
    });
    return { seat: best, count: bestCount };
  }

  function aiAction(){
    var act = actor();
    if(act < 0) return null;
    var others = aliveSeats().filter(function(s2){ return s2 !== act; });
    if(phase === "wolf"){
      var claimedSeer = claims.filter(function(c){
        return c.kind === "claimSeer" && alive[c.seat] && roles[c.seat] !== "wolf";
      })[0];
      var pool = others.filter(function(s2){ return roles[s2] !== "wolf"; });
      var target = claimedSeer ? claimedSeer.seat : pick(pool);
      return { type: "wolf", seat: act, target: target };
    }
    if(phase === "seer"){
      var checked = {};
      seerChecks.forEach(function(c){ checked[c.target] = true; });
      var pool2 = others.filter(function(s2){ return !checked[s2]; });
      return { type: "seer", seat: act, target: pick(pool2.length ? pool2 : others) };
    }
    if(phase === "witch"){
      if(!antidoteUsed && wolfTarget >= 0 && (day === 1 || wolfTarget === act))
        return { type: "witch", seat: act, choice: "save" };
      if(!poisonUsed && day >= 2){
        var sus = mostSuspected([act]);
        if(sus.seat >= 0 && sus.count >= 2 && Math.random() < 0.6)
          return { type: "witch", seat: act, choice: "poison", target: sus.seat };
      }
      return { type: "witch", seat: act, choice: "pass" };
    }
    if(phase === "hunter"){
      var sus2 = mostSuspected([act]);
      var target2 = sus2.seat >= 0 ? sus2.seat : pick(others);
      return { type: "shoot", seat: act, target: target2 };
    }
    if(phase === "speech"){
      if(roles[act] === "seer"){
        var found = seerChecks.filter(function(c){ return c.isWolf && alive[c.target]; })[0];
        if(found) return { type: "speech", seat: act, kind: "claimSeer", target: found.target };
        var gold = seerChecks.filter(function(c){
          return !c.isWolf && alive[c.target] && (suspectCount[c.target] || 0) > 0;
        })[0];
        if(gold) return { type: "speech", seat: act, kind: "claimSeerGood", target: gold.target };
        return { type: "speech", seat: act, kind: "good" };
      }
      if(roles[act] === "wolf"){
        var goods = others.filter(function(s2){ return roles[s2] !== "wolf"; });
        if(Math.random() < 0.15)
          return { type: "speech", seat: act, kind: "claimSeer", target: pick(goods) };
        if(Math.random() < 0.6)
          return { type: "speech", seat: act, kind: "suspect", target: pick(goods) };
        return { type: "speech", seat: act, kind: "good" };
      }
      if(Math.random() < 0.5)
        return { type: "speech", seat: act, kind: "suspect", target: pick(others) };
      if(Math.random() < 0.5)
        return { type: "speech", seat: act, kind: "trust", target: pick(others) };
      return { type: "speech", seat: act, kind: "good" };
    }
    if(phase === "vote"){
      var claim = claims.filter(function(c){
        return c.kind === "claimSeer" && alive[c.seat] && alive[c.target];
      })[0];
      if(claim){
        if(roles[act] === "wolf" && claim.seat !== act && roles[claim.seat] !== "wolf")
          return { type: "vote", seat: act, target: claim.seat };
        if(roles[act] !== "wolf" && claim.target !== act)
          return { type: "vote", seat: act, target: claim.target };
      }
      var exclude = [act];
      if(roles[act] === "wolf")
        aliveSeats().forEach(function(s2){ if(roles[s2] === "wolf") exclude.push(s2); });
      var goldSeats = claims.filter(function(c){ return c.kind === "claimSeerGood"; })
        .map(function(c){ return c.target; });
      var sus3 = mostSuspected(exclude.concat(goldSeats));
      if(sus3.seat >= 0 && Math.random() < 0.85)
        return { type: "vote", seat: act, target: sus3.seat };
      var pool3 = others.filter(function(s2){
        return roles[act] !== "wolf" || roles[s2] !== "wolf";
      });
      return { type: "vote", seat: act, target: pick(pool3.length ? pool3 : others) };
    }
    if(phase === "lastwords"){
      if(roles[act] === "seer"){
        var found2 = seerChecks.filter(function(c){ return c.isWolf && alive[c.target]; })[0];
        if(found2) return { type: "lastwords", seat: act, kind: "claimSeer", target: found2.target };
      }
      var sus4 = mostSuspected([act]);
      if(sus4.seat >= 0 && roles[sus4.seat] !== undefined && Math.random() < 0.7)
        return { type: "lastwords", seat: act, kind: "suspect", target: sus4.seat };
      return { type: "lastwords", seat: act, kind: "good" };
    }
    return null;
  }

  var PHASE_LABEL = {
    wolf: "夜晚", seer: "夜晚", witch: "夜晚", hunter: "猎人开枪",
    speech: "发言", vote: "投票", lastwords: "遗言", over: "终局"
  };

  function render(el, sendAction){
    var act = actor(), html = "";
    var isNight = phase === "wolf" || phase === "seer" || phase === "witch";
    html += '<div style="font-weight:bold;font-size:16px;margin:4px 0">' +
      (isNight ? "🌙" : "☀️") + " 狼人杀同桌（" + n + " 人" + (standard ? "标准版" : "简版") + "）" +
      ' <span style="font-weight:normal;font-size:13px;color:#7a6a4f">第 ' + day + " 天 · " +
      PHASE_LABEL[phase] + "</span></div>";

    if(phase === "over"){
      html += '<div style="' + BOX + '"><b>' + escFn(result.title) + "</b><br>" +
        result.lines.map(escFn).join("<br>") + "</div>";
    }

    /* 我的身份卡（只显示自己） */
    if(mySeat >= 0 && mySeat < n){
      var myRole = WW_ROLE[roles[mySeat]];
      html += '<div style="' + BOX + '">我的身份：<b>' + myRole.icon + " " + myRole.name + "</b>" +
        (alive[mySeat] ? "" : ' <span style="color:#b03a2e">（已出局）</span>') +
        '<br><span style="color:#7a6a4f;font-size:13px">' + escFn(myRole.desc) + "</span>";
      if(roles[mySeat] === "wolf"){
        var mates = [];
        for(i = 0; i < n; i++)
          if(i !== mySeat && roles[i] === "wolf")
            mates.push(name(i) + (alive[i] ? "" : "（已出局）"));
        html += "<br>🐺 狼同伴：" + escFn(mates.join("、") || "无");
        if(isNight && act !== mySeat && phase === "wolf")
          html += '<br><span style="color:#7a6a4f;font-size:13px">今晚由座位序第一个存活狼人 ' +
            escFn(name(act)) + " 代表选刀。</span>";
      }
      if(roles[mySeat] === "seer" && seerChecks.length){
        html += "<br>🔮 我的查验：" + seerChecks.map(function(c){
          return "第" + c.day + "夜 " + name(c.target) + " 是" + (c.isWolf ? "狼人🐺" : "好人");
        }).map(escFn).join("；");
      }
      if(roles[mySeat] === "witch"){
        html += "<br>🧪 解药" + (antidoteUsed ? "已用" : "还在") + " · 毒药" +
          (poisonUsed ? "已用" : "还在");
        if(witchKnown && witchKnown.day === day && phase === "witch")
          html += "<br>今晚被刀的是：<b>" +
            escFn(witchKnown.target >= 0 ? name(witchKnown.target) : "无人") + "</b>";
      }
      html += "</div>";
    }

    /* 玩家列表（公开信息） */
    html += '<div style="' + BOX + '">';
    for(i = 0; i < n; i++){
      var tags = [];
      if(i === mySeat) tags.push("我");
      tags.push(seats[i].human ? "真人" : "电脑");
      if(i === act && phase !== "over" && !isNight) tags.push("行动中");
      html += '<span style="display:inline-block;margin:2px;padding:4px 8px;border-radius:8px;' +
        "border:1px solid " + (alive[i] ? "#b08d57" : "#ccc") + ";background:" +
        (alive[i] ? "#fff8ec" : "#eee") + ";color:" + (alive[i] ? "#4a3520" : "#999") + '">' +
        (alive[i] ? "🙂 " : "💀 ") + escFn(name(i)) +
        ' <span style="font-size:11px">' + tags.join("·") +
        (phase === "over" ? "·" + WW_ROLE[roles[i]].name : "") + "</span></span>";
    }
    html += "</div>";

    /* 行动区 */
    if(phase !== "over"){
      if(act === mySeat){
        var prompt = "", buttons = "";
        var targets = aliveSeats().filter(function(s2){ return s2 !== mySeat; });
        function targetBtns(type, extra){
          return targets.map(function(s2){
            return '<button data-ww-type="' + type + '" data-target="' + s2 + '"' +
              (extra || "") + ' style="' + BTN + '">' + escFn(name(s2)) + "</button>";
          }).join("");
        }
        if(phase === "wolf"){
          prompt = "🐺 你代表狼人选今晚刀谁（同伴：" +
            aliveSeats().filter(function(s2){ return s2 !== mySeat && roles[s2] === "wolf"; })
              .map(name).join("、") + "）：";
          buttons = aliveSeats().filter(function(s2){ return roles[s2] !== "wolf"; })
            .map(function(s2){
              return '<button data-ww-type="wolf" data-target="' + s2 + '" style="' + BTN_MAIN +
                '">刀 ' + escFn(name(s2)) + "</button>";
            }).join("");
        } else if(phase === "seer"){
          prompt = "🔮 选一名玩家查验（好人还是狼人）：";
          var checkedSet = {};
          seerChecks.forEach(function(c){ checkedSet[c.target] = true; });
          var hasUnchecked = targets.some(function(s2){ return !checkedSet[s2]; });
          buttons = targets.map(function(s2){
            var dis = hasUnchecked && checkedSet[s2];
            return '<button data-ww-type="seer" data-target="' + s2 + '" style="' + BTN +
              (dis ? ";opacity:.4" : "") + '"' + (dis ? " disabled" : "") + ">验 " +
              escFn(name(s2)) + (checkedSet[s2] ? "（已验）" : "") + "</button>";
          }).join("");
        } else if(phase === "witch"){
          prompt = "🧪 今晚被刀的是 " + (wolfTarget >= 0 ? name(wolfTarget) : "无人") +
            "，你要用药吗？（解药/毒药各一次，同夜只能用一种）";
          if(!antidoteUsed && wolfTarget >= 0)
            buttons += '<button data-ww-type="witch-save" style="' + BTN_MAIN + '">用解药救 ' +
              escFn(name(wolfTarget)) + "</button>";
          if(!poisonUsed)
            buttons += "<br>用毒药毒：" + targets.map(function(s2){
              return '<button data-ww-type="witch-poison" data-target="' + s2 + '" style="' + BTN +
                '">毒 ' + escFn(name(s2)) + "</button>";
            }).join("");
          buttons += '<br><button data-ww-type="witch-pass" style="' + BTN + '">不用药</button>';
        } else if(phase === "hunter"){
          prompt = "🏹 你是猎人，可以开枪带走一人，也可以不开枪：";
          buttons = targetBtns("shoot") +
            '<button data-ww-type="shoot" data-target="-1" style="' + BTN + '">不开枪</button>';
        } else if(phase === "speech" || phase === "lastwords"){
          var isLast = phase === "lastwords";
          prompt = isLast ? "💬 你被投票出局，留一句遗言：" : "💬 轮到你发言，选一句：";
          buttons =
            '<button data-ww-type="say" data-kind="good" style="' + BTN + '">' +
              escFn(speechText("good", -1, isLast)) + "</button>" +
            (isLast
              ? '<button data-ww-type="say" data-kind="silent" style="' + BTN + '">' +
                escFn(speechText("silent", -1, true)) + "</button>"
              : '<button data-ww-type="say" data-kind="follow" style="' + BTN + '">' +
                escFn(speechText("follow", -1, false)) + "</button>");
          [["suspect", "觉得可疑"], ["trust", "暂时相信"],
           ["claimSeer", "跳预言家指认是狼"], ["claimSeerGood", "跳预言家发金水"]]
            .forEach(function(pair){
              buttons += "<br>" + pair[1] + "：" + targets.map(function(s2){
                return '<button data-ww-type="say" data-kind="' + pair[0] +
                  '" data-target="' + s2 + '" style="' + BTN + '">' + escFn(name(s2)) + "</button>";
              }).join("");
            });
        } else if(phase === "vote"){
          prompt = "🗳️ 投票选一名玩家出局（不能投自己）：";
          buttons = targetBtns("vote");
        }
        html += '<div style="' + BOX + ';border-color:#b03a2e"><b>' + escFn(prompt) +
          "</b><br>" + buttons + "</div>";
      } else {
        html += '<div style="color:#7a6a4f;margin:4px 0">' +
          (isNight ? "🌙 夜晚进行中，等待行动…" :
            "等待 " + escFn(name(act)) + (seats[act].human ? " 行动…" : "（电脑）行动…")) +
          "</div>";
      }
    }

    html += '<div style="' + LOG + ';margin-top:6px">' +
      log.slice(-30).map(escFn).join("<br>") + "</div>";
    el.innerHTML = html;
    if(!el.querySelectorAll) return;
    var btns = el.querySelectorAll("[data-ww-type]");
    Array.prototype.forEach.call(btns, function(btn){
      btn.addEventListener("click", function(){
        var type = btn.getAttribute("data-ww-type");
        var target = btn.hasAttribute("data-target")
          ? parseInt(btn.getAttribute("data-target"), 10) : undefined;
        if(type === "wolf") sendAction({ type: "wolf", seat: mySeat, target: target });
        else if(type === "seer") sendAction({ type: "seer", seat: mySeat, target: target });
        else if(type === "witch-save") sendAction({ type: "witch", seat: mySeat, choice: "save" });
        else if(type === "witch-poison")
          sendAction({ type: "witch", seat: mySeat, choice: "poison", target: target });
        else if(type === "witch-pass") sendAction({ type: "witch", seat: mySeat, choice: "pass" });
        else if(type === "shoot") sendAction({ type: "shoot", seat: mySeat, target: target });
        else if(type === "vote") sendAction({ type: "vote", seat: mySeat, target: target });
        else if(type === "say"){
          var a = { type: phase === "lastwords" ? "lastwords" : "speech",
                    seat: mySeat, kind: btn.getAttribute("data-kind") };
          if(target !== undefined) a.target = target;
          sendAction(a);
        }
      });
    });
  }

  return {
    apply: apply,
    actor: actor,
    aiAction: aiAction,
    done: function(){
      return result ? { scores: result.scores.slice(), title: result.title, lines: result.lines.slice() } : null;
    },
    progressText: function(){
      if(phase === "over") return "狼人杀 · " + result.title;
      return "狼人杀 · 第 " + day + " 天 · " + PHASE_LABEL[phase] +
        " · 存活 " + aliveSeats().length + "/" + n;
    },
    myScore: function(){
      if(mySeat < 0 || mySeat >= n) return 0;
      if(result) return result.scores[mySeat];
      return alive[mySeat] ? 50 : 20;
    },
    render: render
  };
};

})();
