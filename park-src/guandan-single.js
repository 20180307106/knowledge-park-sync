  /* ---------- 进贡 / 还贡 / 抗贡 + 每局排行榜（单人版，构建时注入） ----------
     规则与联机同桌版一致：首局无贡；单下末游贡头游、双下末游贡头游
     三游贡二游，贡最大牌（逢人配不上贡），还不超过 10 的牌（逢人配
     不能还、不能退回贡牌），末游先出；进贡方合计双大王抗贡免贡，
     头游先出。 */
  function gdTributeCard(seatIdx){
    var best = null;
    hands[seatIdx].forEach(function(c){
      if(gdIsWild(c, level)) return;
      if(!best || gdValue(c, level) > gdValue(best, level)) best = c;
    });
    return best;
  }
  function gdReturnCands(seatIdx, excludeId){
    var pool = hands[seatIdx].filter(function(c){
      return c.id !== excludeId && !gdIsWild(c, level);
    });
    var small = pool.filter(function(c){ return !c.j && c.r <= 10; });
    return small.length ? small : pool;
  }
  function gdAiReturn(seatIdx, excludeId){
    var cands = gdReturnCands(seatIdx, excludeId).slice();
    cands.sort(function(a, b){ return gdValue(a, level) - gdValue(b, level); });
    return cands[0] || null;
  }
  function gdTributePreview(order){
    if(!order) return "";
    if(teamOf(order[0]) === teamOf(order[1]))
      return "下一局双下进贡：" + seats[order[3]].name + "（末游）向 "
        + seats[order[0]].name + "（头游）进贡、" + seats[order[2]].name
        + "（三游）向 " + seats[order[1]].name + "（二游）进贡；进贡方合计"
        + "握有双大王则抗贡免贡，由头游先出，否则末游先出。";
    return "下一局进贡：" + seats[order[3]].name + "（末游）向 "
      + seats[order[0]].name + "（头游）进贡最大牌（逢人配不上贡），头游"
      + "还一张不超过 10 的牌；末游握有双大王则抗贡免贡、由头游先出，"
      + "否则末游先出。";
  }
  function gdBoardRows(order){
    var medals = ["", "🥇", "🥈", "🥉", "🐢"];
    return order.map(function(seatIdx, i){
      return '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;'
        + 'padding:6px 8px;border-radius:10px;'
        + (i === 0 ? "background:var(--surface-muted,#f6f1e7);font-weight:800;" : "")
        + '"><span style="min-width:64px;">' + medals[i + 1] + " "
        + PLACE_NAME[i + 1] + '</span><span style="flex:1;min-width:80px;'
        + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'
        + esc(seats[seatIdx].name) + (seatIdx === 0 && !mp ? "（我）" : "")
        + '</span><span style="opacity:.75;">'
        + (teamOf(seatIdx) === 0 ? "一队" : "二队") + "</span></div>";
    }).join("");
  }
  function gdBoardHTML(order, gain, winTeam){
    return '<div style="text-align:left;margin:10px 0;">'
      + '<div style="font-weight:800;font-size:17px;margin-bottom:6px;">'
      + "🏁 第 " + roundNo + " 局排行榜</div>" + gdBoardRows(order)
      + '<div style="margin-top:6px;">胜队升 <b>' + gain + "</b> 级 · 两队级数 <b>"
      + gdRankLabel(teamLevels[0]) + " : " + gdRankLabel(teamLevels[1])
      + "</b></div></div>";
  }
  function gdBoardText(order, gain, winTeam){
    return "本局排行榜：" + order.map(function(seatIdx, i){
      return PLACE_NAME[i + 1] + " " + seats[seatIdx].name
        + "（" + (teamOf(seatIdx) === 0 ? "一队" : "二队") + "）";
    }).join(" · ") + "，胜队升 " + gain + " 级，两队级数 "
      + gdRankLabel(teamLevels[0]) + " : " + gdRankLabel(teamLevels[1]) + "。";
  }
  function gdTributeFlow(doneCb){
    if(mp || !prevOrder){
      current = leaderSeat;
      pushLog(log, esc(seats[current].name) + " 先出。");
      doneCb();
      return;
    }
    var head = prevOrder[0], second = prevOrder[1],
        third = prevOrder[2], last = prevOrder[3];
    var dbl = teamOf(head) === teamOf(second);
    var pairs = dbl
      ? [{ from: last, to: head }, { from: third, to: second }]
      : [{ from: last, to: head }];
    var bigJokers = 0;
    pairs.forEach(function(pr){
      hands[pr.from].forEach(function(c){ if(c.j === 2) bigJokers++; });
    });
    var lines = [];
    function panelHTML(extra){
      return tableHTML()
        + '<div class="result" style="text-align:left;">'
        + '<h3 style="margin:8px 0;font-size:20px;">🎁 进贡 / 还贡</h3>'
        + (lines.length ? "<p>" + lines.join("<br>") + "</p>" : "")
        + extra + "</div>" + logHTML(log) + rulesHTML();
    }
    if(bigJokers >= 2){
      leaderSeat = head; current = head;
      lines.push("🛡️ <b>" + pairs.map(function(pr){
          return esc(seats[pr.from].name); }).join("、")
        + "</b> 合计握有双大王，抗贡免贡！由头游 <b>"
        + esc(seats[head].name) + "</b> 先出。");
      pushLog(log, lines[0]);
      panel.innerHTML = panelHTML(
        '<div class="row-btns"><button class="btn" id="gdTribGo">开始出牌</button></div>');
      $("#gdTribGo").onclick = function(){ doneCb(); };
      return;
    }
    var step = 0;
    function finishFlow(){
      leaderSeat = last; current = last;
      pushLog(log, "进贡还贡完成，<b>" + esc(seats[last].name) + "</b>（末游）先出。");
      doneCb();
    }
    function doReturn(pr, giveCard){
      var actor = pr.to;
      current = actor;
      function applyReturn(back){
        hands[actor] = hands[actor].filter(function(c){ return c.id !== back.id; });
        hands[pr.from] = gdSortHand(hands[pr.from].concat([back]), level);
        var line = "↩️ 还贡：<b>" + esc(seats[actor].name) + "</b> → <b>"
          + esc(seats[pr.from].name) + "</b> " + cardHTML(back, true);
        lines.push(line); pushLog(log, line);
        step++;
        if(step >= pairs.length) finishFlow(); else doTribute(pairs[step]);
      }
      if(actor === 0){
        var candIds = {};
        gdReturnCands(0, giveCard.id).forEach(function(c){ candIds[c.id] = 1; });
        panel.innerHTML = panelHTML(
          "<p>轮到你还贡：点一张不超过 10 的牌还给 <b>"
          + esc(seats[pr.from].name) + "</b>（逢人配不能还，也不能把刚收到"
          + "的贡牌退回；没有不超过 10 的牌时可还任意非逢人配）。</p>"
          + '<div class="gd-hand" id="gdTribHand"></div>');
        var box = $("#gdTribHand");
        hands[0].forEach(function(c){
          var b = document.createElement("button");
          b.className = "pcard" + ((c.s === 1 || c.s === 3 || c.j === 2) ? " red" : "")
            + (gdIsWild(c, level) ? " wild" : "");
          b.innerHTML = cardInner(c);
          b.setAttribute("aria-label", cardName(c));
          if(candIds[c.id]){
            b.onclick = function(){ applyReturn(c); };
          } else {
            b.disabled = true; b.style.opacity = ".35";
          }
          box.appendChild(b);
        });
      } else {
        panel.innerHTML = panelHTML("<p>等待 <b>" + esc(seats[actor].name)
          + "</b>（电脑）还贡…</p>");
        later(function(){ applyReturn(gdAiReturn(actor, giveCard.id)); }, 800);
      }
    }
    function doTribute(pr){
      var actor = pr.from;
      current = actor;
      var give = gdTributeCard(actor);
      function applyTribute(){
        hands[actor] = hands[actor].filter(function(c){ return c.id !== give.id; });
        hands[pr.to] = gdSortHand(hands[pr.to].concat([give]), level);
        var line = "🎁 进贡：<b>" + esc(seats[actor].name) + "</b> → <b>"
          + esc(seats[pr.to].name) + "</b> " + cardHTML(give, true);
        lines.push(line); pushLog(log, line);
        doReturn(pr, give);
      }
      if(actor === 0){
        panel.innerHTML = panelHTML(
          "<p>轮到你进贡：系统已选好你手中最大的牌 " + cardHTML(give, true)
          + "（逢人配不上贡），交给 <b>" + esc(seats[pr.to].name) + "</b>。</p>"
          + '<div class="row-btns"><button class="btn" id="gdTribBtn">进贡这张牌</button></div>');
        $("#gdTribBtn").onclick = applyTribute;
      } else {
        panel.innerHTML = panelHTML("<p>等待 <b>" + esc(seats[actor].name)
          + "</b>（电脑）进贡…</p>");
        later(applyTribute, 800);
      }
    }
    doTribute(pairs[0]);
  }
  /* ---------- 知识答题掼蛋（单人/同屏） ----------
     每单局每人最多答 3 道，游戏中随机时机出题：每局为每人预排
     3 个「自己的第几个回合」触发点（第 2–5 / 8–13 / 15–21 回合
     各随机一个），答满 3 道后本局正常出牌不再答题。答题 30 秒
     倒计时：答对直接进入出牌，不再点确认；答错或超时显示正确
     答案约 1.5 秒后自动【不要】轮到下一位；领出答错/超时轮到
     下家领出。电脑同样最多 3 道、约 70% 答对，思考时间在倒计时
     内，界面显示倒计时、答题进度与结果。 */
  function gdQuizResetRound(){
    quizCount = [0, 0, 0, 0];
    quizTurnNo = [0, 0, 0, 0];
    quizSchedule = [0, 1, 2, 3].map(function(){
      return [2 + Math.floor(Math.random() * 4),
              8 + Math.floor(Math.random() * 6),
              15 + Math.floor(Math.random() * 7)];
    });
  }
  /* 回合开始时判定是否随机触发答题；触发返回 true（已进入答题） */
  function gdQuizMaybeTrigger(){
    quizTurnNo[current]++;
    if(quizCount[current] < 3
        && quizSchedule[current].indexOf(quizTurnNo[current]) >= 0){
      quizCount[current]++;
      gdQuizTurn();
      return true;
    }
    return false;
  }
  function gdQuizForcedPass(seatIdx, timeout){
    var target = (lastPlay && lastPlay.seat !== seatIdx) ? lastPlay.combo : null;
    quizAnswered = false;
    if(target){ applyPass(seatIdx); return; }
    lastActions[seatIdx] = { kind: "pass" };
    pushLog(log, "<b>" + esc(seats[seatIdx].name) + "</b> 领出"
      + (timeout ? "答题超时" : "答错") + "，自动不要，轮到下家领出");
    lastPlay = null; passes = 0;
    current = nextActive(seatIdx);
    advance();
  }
  function gdQuizTurn(){
    var seatIdx = current;
    var q = makeChoiceQuestion(drawFreshItems("guandan-quiz", 1)[0]) /* 牌局全部选择题 */;
    var settled = false, tickId = null;
    var deadline = Date.now() + 30000;
    function panelHTML(extra, hideQuestion){
      return tableHTML()
        + '<div class="result" style="text-align:left;">'
        + '<h3 style="margin:8px 0;font-size:20px;">📚 知识答题 · '
        + esc(seats[seatIdx].name) + (seats[seatIdx].human ? "" : "（电脑）")
        + " 随机出题（本局第 " + quizCount[seatIdx] + "/3 道）</h3>"
        + "<p>每局每人最多答 3 道，答满后正常玩。30 秒内答题：答对直接出牌，答错或超时自动【不要】轮到下一位"
        + (lastPlay && lastPlay.seat !== seatIdx ? "" : "（领出答错/超时轮到下家领出）")
        + "。</p>"
        + '<div style="display:flex;align-items:center;gap:8px;margin:8px 0;">'
        + '<span style="font-weight:800;white-space:nowrap;">⏱ '
        + '<span id="gdQuizClock">30</span> 秒</span>'
        + '<span style="flex:1;height:8px;border-radius:99px;'
        + 'background:var(--surface-muted,#eee);overflow:hidden;">'
        + '<span id="gdQuizBar" style="display:block;height:100%;width:100%;'
        + 'background:var(--sage,#5f7d5a);"></span></span></div>'
        + (hideQuestion ? "" : '<p class="q-text">' + esc(q.prompt) + "</p>")
        + extra + "</div>"
        + logHTML(log) + rulesHTML();
    }
    function stopClock(){ if(tickId){ clearInterval(tickId); tickId = null; } }
    function startClock(){
      stopClock();
      tickId = setInterval(function(){
        if(settled || over || current !== seatIdx){ stopClock(); return; }
        var remain = Math.max(0, deadline - Date.now());
        var secs = Math.ceil(remain / 1000);
        var clockEl = $("#gdQuizClock"), barEl = $("#gdQuizBar");
        if(clockEl){
          clockEl.textContent = secs;
          clockEl.style.color = secs <= 5 ? "#c0392b" : "";
        }
        if(barEl){
          barEl.style.width = (remain / 300) + "%";
          barEl.style.background = secs <= 5 ? "#c0392b" : "var(--sage,#5f7d5a)";
        }
        if(remain <= 0) finish(false, null, true);
      }, 200);
    }
    function finish(correct, chosen, timeout){
      if(settled) return;
      settled = true; stopClock();
      if(correct){
        pushLog(log, "✅ <b>" + esc(seats[seatIdx].name)
          + "</b> 答对了，直接出牌。（本局已答 " + quizCount[seatIdx] + "/3"
          + (quizCount[seatIdx] >= 3 ? "，答满✓本局不再答题" : "") + "）");
        quizAnswered = true;
        advance();
        return;
      }
      /* 隐私：电脑答错/超时不显示题目与答案，只显示结果状态 */
      panel.innerHTML = panelHTML("<p>" + (!seats[seatIdx].human
        ? "❌ <b>" + esc(seats[seatIdx].name) + "</b>（电脑）"
          + (timeout ? "答题超时" : "答错了")
          + "，自动【不要】，轮到下一位。"
        : timeout
          ? "⏰ 答题超时（正确答案「" + esc(q.answer) + "」），自动【不要】，轮到下一位。"
          : "❌ 答错了（选了「" + esc(chosen) + "」，正确答案「"
            + esc(q.answer) + "」），自动【不要】，轮到下一位。") + "</p>",
        !seats[seatIdx].human);
      later(function(){
        if(over || current !== seatIdx) return;
        gdQuizForcedPass(seatIdx, timeout);
      }, 1500);
    }
    if(seats[seatIdx].human){
      if(mp && humanCount(seats) > 1) viewer = seatIdx;
      panel.innerHTML = panelHTML('<div class="opts" id="gdQuizOpts"></div>');
      var box = $("#gdQuizOpts");
      q.options.forEach(function(opt){
        var b = document.createElement("button");
        b.className = "opt";
        b.textContent = "ABCD"[q.options.indexOf(opt)] + ". " + opt;
        b.onclick = function(){ finish(opt === q.answer, opt, false); };
        box.appendChild(b);
      });
      startClock();
    } else {
      /* 隐私：电脑答题只显示正在答题+倒计时，不显示题目与选项 */
      panel.innerHTML = panelHTML("<p><b>" + esc(seats[seatIdx].name)
        + "</b>（电脑）正在答题…（约七成答对，题目只有答题者本人能看到）</p>", true);
      startClock();
      later(function(){
        if(settled || over || current !== seatIdx) return;
        var correct = Math.random() < 0.7;
        var chosen = correct ? q.answer
          : q.options.filter(function(o){ return o !== q.answer; })[0];
        finish(correct, chosen, false);
      }, 1400 + Math.random() * 2200);
    }
  }
  /* ---------- 均衡洗牌发牌（单人/同屏） ----------
     每局重新随机洗牌；四家强度极差过大、或上一局最弱者又明显垫底，
     自动重洗直到好坏参半（最多 60 次取最均衡一副）。 */
  function gdHandStrength(hand){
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
    if(hand.filter(function(c){ return c.j === 2; }).length === 2) score += 6;
    if(hand.filter(function(c){ return c.j === 1; }).length === 2) score += 4;
    return score;
  }
  function gdBalancedHands(deck){
    var best = null, bestRange = Infinity;
    for(var attempt = 0; attempt < 60; attempt++){
      deck = shuffle(deck);
      var cand = [0,1,2,3].map(function(i){ return deck.slice(i*27, i*27+27); });
      var strengths = cand.map(gdHandStrength);
      var mean = strengths.reduce(function(a, b){ return a + b; }, 0) / 4;
      var range = Math.max.apply(null, strengths) - Math.min.apply(null, strengths);
      if(range < bestRange){ bestRange = range; best = cand; }
      var weakest = strengths.indexOf(Math.min.apply(null, strengths));
      if(range <= 32
          && Math.min.apply(null, strengths) >= mean - 20
          && Math.max.apply(null, strengths) <= mean + 20
          && !(weakest === prevWeakest && strengths[weakest] < mean - 8)){
        best = cand; break;
      }
    }
    var finalStrengths = best.map(gdHandStrength);
    prevWeakest = finalStrengths.indexOf(Math.min.apply(null, finalStrengths));
    return best.map(function(h){ return gdSortHand(h, level); });
  }
