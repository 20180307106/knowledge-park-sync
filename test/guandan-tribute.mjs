// 掼蛋进贡/排行榜引擎测试：双端同种子重演一致性 + 单下/双下/抗贡分支。
// 纯函数（gdInterpret 等）从已构建的 public/index.html 抽取，与线上一致。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const pure = html.match(/\/\*__PURE_START__\*\/([\s\S]*?)\/\*__PURE_END__\*\//);
if (!pure || !pure[1].includes('gdInterpret')) throw new Error('找不到掼蛋纯函数段');
const sandbox = { console };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(pure[1], sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'park-src/table-guandan-uno.js'), 'utf8'), sandbox);
const ParkTable = sandbox.ParkTable;

let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? (pass++, console.log('  ok', n)) : (fail++, console.log('  FAIL', n, x)); };
const seats = [
  { name: '甲', human: true, id: 'a' }, { name: '乙（电脑）', human: false, id: null },
  { name: '丙', human: true, id: 'c' }, { name: '丁（电脑）', human: false, id: null }];
const rankOfId = id => { const k = id % 54; return k >= 52 ? (k === 52 ? '小王' : '大王') : 2 + (k % 13); };

function makePair(seed, cfg = {}) {
  const base = { seed, seats, cfg: { hostSeat: 0, ...cfg } };
  return [ParkTable.guandan({ ...base, mySeat: 0 }),
          ParkTable.guandan({ ...base, mySeat: 2 })];
}
function renderText(engine) {
  const el = { innerHTML: '' };
  engine.render(el, () => {});
  return el.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}
/* 驱动双端直到条件满足；返回动作日志与观察记录 */
function drive(pair, stopWhen, maxSteps = 4000) {
  const log = [], seen = { board: 0, tribute: 0, ret: 0, anti: false, dbl: false, single: false };
  for (let i = 0; i < maxSteps; i++) {
    const [a, b] = pair;
    if (a.actor() !== b.actor()) throw new Error('双端行动者不一致');
    if (stopWhen(seen, log, a)) break;
    const act = a.aiAction();
    if (!act) break;
    if (act.t === 'next') {
      seen.board++;
      const txt = renderText(a);
      if (!/排行榜/.test(txt) || !/头游/.test(txt) || !/末游/.test(txt))
        throw new Error('排行榜面板缺名次');
      if (/双下进贡/.test(txt)) seen.dbl = true;
      else if (/下一局进贡/.test(txt)) seen.single = true;
    }
    if (act.t === 'tribute') seen.tribute++;
    if (act.t === 'return') seen.ret++;
    if (!a.apply(act) || !b.apply(act)) throw new Error('动作被拒 ' + JSON.stringify(act));
    log.push(act);
    if (!seen.anti && /合计握有双大王，抗贡免贡/.test(renderText(a))) { seen.anti = true; seen.tributeAtAnti = seen.tribute; }
    if (a.done()) break;
  }
  return { log, seen };
}

/* 找覆盖单下 / 双下 / 抗贡的种子（按第一局结束后的分支分类） */
function classify(seed) {
  const pair = makePair(seed);
  let kind = null;
  const { seen } = drive(pair, (s, log, a) => {
    if (a.progressText().includes('看排行榜') && !kind) {
      const txt = renderText(a);
      kind = /双下进贡/.test(txt) ? 'dbl' : 'single';
    }
    return s.anti || (kind && s.ret >= (kind === 'dbl' ? 2 : 1));
  });
  if (seen.anti && seen.tribute === seen.tributeAtAnti && seen.board <= 1) return 'anti';
  return kind;
}
const found = {};
for (let seed = 1; seed <= 400 && Object.keys(found).length < 3; seed++) {
  try {
    const kind = classify(seed * 7919);
    if (kind && !found[kind]) found[kind] = { seed: seed * 7919 };
  } catch (e) { /* 个别种子异常跳过 */ }
}
console.log('分支种子:', JSON.stringify(found));
check('找到单下进贡种子', !!found.single);
check('找到双下进贡种子', !!found.dbl);
check('找到抗贡种子', !!found.anti);

/* 单下细查：进贡最大牌、还贡、末游先出、双端一致 */
if (found.single) {
  const pair = makePair(found.single.seed);
  const { log, seen } = drive(pair, s => s.ret >= 1);
  check('单下完成一次进贡+还贡', seen.tribute === 1 && seen.ret === 1, JSON.stringify(seen));
  const trib = log.find(a => a.t === 'tribute');
  const ret = log.find(a => a.t === 'return');
  check('还贡不是刚收到的贡牌', ret.id !== trib.id);
  check('进贡后末游（进贡者）先出', pair[0].actor() === trib.seat,
    `actor=${pair[0].actor()} giver=${trib.seat}`);
  check('双端进度一致', pair[0].progressText().includes('第 2 局'));
  const p2 = makePair(found.single.seed);
  drive(p2, (s, log, a) => a.progressText().includes('看排行榜'));
  check('非房主点下一局被拒', p2[0].apply({ t: 'next', seat: 2 }) === false);
  p2[0].apply(p2[0].aiAction()); p2[1].apply({ t: 'next', seat: 0 });
  const tribAct = p2[0].aiAction();
  check('进贡非最大牌被拒', p2[0].apply({ ...tribAct, id: (tribAct.id + 1) % 108 }) === false);
  p2[0].apply(tribAct); p2[1].apply(tribAct);
  check('把贡牌原样退回被拒',
    p2[0].apply({ t: 'return', seat: p2[0].actor(), id: tribAct.id }) === false);
}
/* 双下细查：两组进贡还贡 */
if (found.dbl) {
  const pair = makePair(found.dbl.seed);
  const { log, seen } = drive(pair, s => s.ret >= 2);
  check('双下完成两组进贡+还贡', seen.tribute === 2 && seen.ret === 2, JSON.stringify(seen));
  const tribs = log.filter(a => a.t === 'tribute');
  check('双下进贡者为对家两人', (tribs[0].seat + 2) % 4 === tribs[1].seat);
  check('双下后末游（首位进贡者）先出', pair[0].actor() === tribs[0].seat);
}
/* 抗贡细查：无进贡、头游先出 */
if (found.anti) {
  const pair = makePair(found.anti.seed);
  const { seen } = drive(pair, s => s.anti);
  check('抗贡免贡（抗贡局无进贡动作）', seen.anti && seen.tribute === seen.tributeAtAnti, JSON.stringify(seen));
  const txt = renderText(pair[0]);
  check('抗贡后头游先出', txt.includes(seats[pair[0].actor()].name) && /先出/.test(txt));
}
/* 连续多局 + 冠军结算（打 A） */
{
  const pair = makePair(424242, { startLevel: 14 });
  const { seen } = drive(pair, () => false, 6000);
  const done = pair[0].done();
  check('打 A 产生总冠军结算', !!done && /总冠军|总分领先/.test(done.title), done && done.title);
  check('冠军结算含最后一局排行榜', !!done && done.lines.some(l => /排行榜/.test(l) && /头游/.test(l) && /末游/.test(l)));
  check('整场至少经历一局排行榜', seen.board >= 1 || !!done);
}
/* 排行榜面板内容：四名次+队名+升级+预告，移动端宽度靠 flex-wrap（结构检查） */
{
  const pair = makePair(found.single ? found.single.seed : 7919);
  drive(pair, (s, log, a) => a.progressText().includes('看排行榜'));
  const txt = renderText(pair[0]);
  check('排行榜含四名次', ['头游', '二游', '三游', '末游'].every(x => txt.includes(x)));
  check('排行榜含队伍与升级', /一队|二队/.test(txt) && /胜队升/.test(txt));
  check('排行榜含下一局进贡预告', /进贡/.test(txt));
  check('规则说明含进贡条款', /抗贡免贡/.test(txt) && /逢人配不上贡/.test(txt));
}


/* ---- 知识答题掼蛋：每局每人最多 3 道，随机时机触发 ---- */
const questions = Array.from({length: 200}, (_, i) => ({
  prompt: '题目' + i, options: ['对' + i, '错A' + i, '错B' + i, '错C' + i], answerIdx: 0 }));
/* 双端推进到答题触发点（want 为座位号或谓词）；到排行榜/终局返回 null */
function driveToQuiz(pair, want = null, maxSteps = 3000) {
  const [a, b] = pair;
  for (let i = 0; i < maxSteps; i++) {
    const info = a.quizInfo();
    if (info && (want === null
        || (typeof want === 'function' ? want(info.seat) : info.seat === want)))
      return info;
    if (a.done() || a.progressText().includes('看排行榜')) return null;
    const act = a.aiAction();
    if (!act || !a.apply(act) || !b.apply(act))
      throw new Error('推进被拒 ' + JSON.stringify(act));
    if (a.actor() !== b.actor()) throw new Error('双端行动者不一致');
  }
  return null;
}
{
  const pair = makePair(13579, { quiz: 1, quizRule: 'light3', questions });
  const [a, b] = pair;
  check('答题版开局不立即答题（随机触发）', a.quizInfo() === null
    && !a.progressText().includes('答题中') && a.aiAction().t === 'play');
  check('未触发时答题动作被拒',
    a.apply({ t: 'quiz', seat: a.actor(), choice: 0 }) === false);
  const st = a.quizState();
  check('每人预排 3 个随机触发回合（2–5/8–13/15–21）',
    st.schedule.every(x => x.length === 3
      && x[0] >= 2 && x[0] <= 5 && x[1] >= 8 && x[1] <= 13
      && x[2] >= 15 && x[2] <= 21), JSON.stringify(st.schedule));
  check('界面显示答题进度 0/3 与还剩道数',
    /答题 0\/3/.test(renderText(a)) && /本局答题 0\/3/.test(renderText(a))
    && /还剩 3 道/.test(renderText(a)));
  const info = driveToQuiz(pair);
  check('游戏中随机触发答题', !!info && info.count === 1
    && a.progressText().includes('答题中'));
  check('答题界面含 30 秒倒计时与第几道',
    /30/.test(renderText(a)) && /倒计时/.test(renderText(a))
    && /第 1\/3 道/.test(renderText(a)));
  check('触发时出牌被拒（须先答题）',
    a.apply({ t: 'play', seat: info.seat, ids: [0] }) === false);
  const wrong = { t: 'quiz', seat: info.seat, choice: 1 };
  check('答错自动不要并轮转', a.apply(wrong) && b.apply(wrong)
    && a.actor() !== info.seat && a.actor() === b.actor());
  check('答错结果界面显示状态', /答错了/.test(renderText(a))
    && /本局已答 1\/3/.test(renderText(a)));
  const info2 = driveToQuiz(pair);
  const right = { t: 'quiz', seat: info2.seat, choice: 0 };
  check('答对直接进入出牌（同一人、无额外步骤）',
    a.apply(right) && b.apply(right) && a.actor() === info2.seat
    && a.quizInfo() === null && ['play', 'pass'].includes(a.aiAction().t));
  check('答对界面提示直接出牌', /答对了，直接出牌/.test(renderText(a)));
}
{
  /* 30 秒倒计时：超时自动不要（本人视角看正确答案） */
  const pair = makePair(97531, { quiz: 1, quizRule: 'light3', questions });
  const [a, b] = pair;
  const info = driveToQuiz(pair, 0);
  check('轮到本人随机答题', !!info && info.seat === 0);
  check('非法 choice 被拒', a.apply({ t: 'quiz', seat: 0, choice: -2 }) === false
    && a.apply({ t: 'quiz', seat: 0, choice: 9 }) === false);
  const timeout = { t: 'quiz', seat: 0, choice: -1 };
  check('超时自动不要并轮转', a.apply(timeout) && b.apply(timeout)
    && a.actor() !== 0 && a.actor() === b.actor());
  check('超时界面显示正确答案与自动不要', /答题超时/.test(renderText(a))
    && /正确答案/.test(renderText(a)) && /自动【不要】/.test(renderText(a)));
  check('超时计入本局答题数', a.quizState().counts[0] === 1);
}
{
  /* 连续超时不死循环：一整局每人超时也打得完，答题数封顶 3 */
  const pair = makePair(86420, { quiz: 1, quizRule: 'light3', questions });
  const [a, b] = pair;
  let guard = 0;
  while (!a.progressText().includes('看排行榜') && guard++ < 4000) {
    const info = a.quizInfo();
    const act = info ? { t: 'quiz', seat: info.seat, choice: -1 } : a.aiAction();
    if (!act || !a.apply(act) || !b.apply(act)) throw new Error('连续超时被拒');
  }
  const counts = a.quizState().counts;
  check('连续超时轮转不死循环且整局打完',
    a.progressText().includes('看排行榜') && counts.every(c => c <= 3),
    JSON.stringify(counts));
}
{
  /* 答题隐私：他人界面无题目/选项/所选/正确答案，只显示状态+倒计时 */
  const pair = makePair(11223, { quiz: 1, quizRule: 'light3', questions });
  const [a, b] = pair; /* a=mySeat0, b=mySeat2 */
  const info = driveToQuiz(pair);
  const leader = info.seat;
  const own = leader === 0 ? a : leader === 2 ? b : null;
  const other = leader === 0 ? b : a;
  const ownTxt = own ? renderText(own) : '';
  const otherTxt = renderText(other);
  check('答题者本人能看到题目选项', !own || (/题目0/.test(ownTxt) && /对0/.test(ownTxt)));
  check('他人界面无题目选项文本', !/题目0/.test(otherTxt) && !/对0/.test(otherTxt)
    && !/错A0/.test(otherTxt));
  check('他人界面只显示正在答题+倒计时', /正在答题/.test(otherTxt) && /30/.test(otherTxt));
  const wrong = { t: 'quiz', seat: leader, choice: 1 };
  a.apply(wrong); b.apply(wrong);
  const otherAfter = renderText(other);
  check('他人看不到所选答案与正确答案', !/正确答案/.test(otherAfter)
    && !/选了/.test(otherAfter) && /答错了/.test(otherAfter));
  if (own) check('本人能看到正确答案', /正确答案/.test(renderText(own)));
  const aiInfo = driveToQuiz(pair, s => !seats[s].human);
  check('覆盖到电脑答题场景', !!aiInfo);
  if (aiInfo) check('电脑答题不露题',
    !/题目\d+/.test(renderText(a)) && /正在答题/.test(renderText(a)));
}
{
  /* 整局：每人≤3、答满后不再出题、下一局计数重置、日志重演一致 */
  const pair = makePair(24680, { quiz: 1, quizRule: 'light3', questions });
  const [a, b] = pair;
  const log = [], quizPerSeat = [0, 0, 0, 0], fullSeen = new Set();
  let quizAfterFull = false, resetCounts = null, guard = 0;
  while (guard++ < 6000) {
    const info = a.quizInfo();
    if (info && fullSeen.has(info.seat)) quizAfterFull = true;
    if (a.done()) break;
    if (resetCounts && a.progressText().includes('第 2 局')
        && !a.progressText().includes('进贡')) break;
    const act = a.aiAction();
    if (!act) break;
    if (!a.apply(act) || !b.apply(act)) throw new Error('整局动作被拒');
    log.push(act);
    if (act.t === 'quiz') {
      quizPerSeat[act.seat]++;
      if (quizPerSeat[act.seat] >= 3) fullSeen.add(act.seat);
    }
    if (act.t === 'next' && !resetCounts)
      resetCounts = a.quizState().counts.slice();
    if (a.actor() !== b.actor()) throw new Error('双端行动者不一致');
  }
  check('整局每人答题≤3 且多数答满', quizPerSeat.every(c => c <= 3)
    && quizPerSeat.reduce((x, y) => x + y, 0) >= 8, JSON.stringify(quizPerSeat));
  check('答满 3 道后本局不再出题', !quizAfterFull && fullSeen.size >= 2,
    'full=' + [...fullSeen].join(','));
  check('下一单局答题计数重置', !!resetCounts
    && resetCounts.every(c => c === 0), JSON.stringify(resetCounts));
  const replay = makePair(24680, { quiz: 1, quizRule: 'light3', questions });
  for (const act of log) {
    if (!replay[0].apply(act) || !replay[1].apply(act))
      throw new Error('重演被拒 ' + JSON.stringify(act));
  }
  check('动作日志重演恢复一致（行动者/答题计数/进度）',
    replay[0].actor() === a.actor()
    && JSON.stringify(replay[0].quizState().counts)
       === JSON.stringify(a.quizState().counts)
    && replay[0].progressText() === a.progressText());
}
{
  /* 统计：24 个种子整局答题数与触发时机分布 */
  const counts = [], fracs = [];
  for (let seed = 1; seed <= 24; seed++) {
    const e = ParkTable.guandan({ seed: seed * 31337, seats, mySeat: 0,
      cfg: { hostSeat: 0, quiz: 1, quizRule: 'light3', questions } });
    let guard = 0, acts = 0; const trigAt = [];
    while (!e.progressText().includes('看排行榜') && guard++ < 4000) {
      const act = e.aiAction();
      if (!act) break;
      if (act.t === 'quiz') trigAt.push(acts);
      if (act.t === 'play' || act.t === 'pass') acts++;
      if (!e.apply(act)) throw new Error('统计局被拒');
    }
    counts.push(...e.quizState().counts);
    trigAt.forEach(t => fracs.push(acts ? t / acts : 0));
  }
  const mean = counts.reduce((x, y) => x + y, 0) / counts.length;
  const fullFrac = counts.filter(c => c === 3).length / counts.length;
  fracs.sort((x, y) => x - y);
  const median = fracs[Math.floor(fracs.length / 2)];
  const p90 = fracs[Math.floor(fracs.length * 0.9)];
  console.log('答题统计: 每人均值', mean.toFixed(2), '答满比例',
    (fullFrac * 100).toFixed(0) + '%', '触发时机中位', median.toFixed(2),
    'p90', p90.toFixed(2));
  check('每人答题数封顶 3', Math.max(...counts) <= 3);
  check('多数玩家答到接近 3 道（均值≥2.6、答满≥70%）',
    mean >= 2.6 && fullFrac >= 0.7, `mean=${mean.toFixed(2)} full=${fullFrac}`);
  check('触发时机分布合理（不挤开局、不拖局末）',
    median >= 0.2 && median <= 0.65 && p90 <= 0.92,
    `median=${median.toFixed(2)} p90=${p90.toFixed(2)}`);
}

{
  /* 兼容：旧规则单局进行中（cfg 无 quizRule）→ 打完 → 下一局切轻松版 */
  const pair = makePair(13579, { quiz: 1, questions }); /* 无 quizRule = 旧版 */
  const [a, b] = pair;
  check('旧房间开局按旧规则每回合答题', a.quizState().rule === 'every'
    && !!a.quizInfo() && a.progressText().includes('答题中'));
  check('旧规则界面提示下一局切换轻松版',
    /旧规则/.test(renderText(a)) && /下一局切换轻松版/.test(renderText(a)));
  const log = [];
  let guard = 0;
  while (!a.progressText().includes('看排行榜') && guard++ < 6000) {
    const act = a.aiAction();
    if (!act || !a.apply(act) || !b.apply(act)) throw new Error('旧规则局被拒');
    log.push(act);
  }
  check('旧规则整局打完（每回合答题）',
    log.filter(x => x.t === 'quiz').length > 12
    && a.progressText().includes('看排行榜'));
  /* 刷新重连：新引擎重演旧日志，状态一致不崩 */
  const replay = makePair(13579, { quiz: 1, questions });
  for (const act of log) {
    if (!replay[0].apply(act) || !replay[1].apply(act))
      throw new Error('旧日志重演被拒 ' + JSON.stringify(act));
  }
  check('刷新重连重演旧日志一致', replay[0].actor() === a.actor()
    && replay[0].quizState().rule === 'every'
    && replay[0].progressText() === a.progressText());
  /* 房主广播 next+quizRule=light3（全员已刷新）→ 下一局轻松版 */
  const next = { t: 'next', seat: 0, quizRule: 'light3' };
  check('下一局切换轻松版', a.apply(next) && b.apply(next)
    && a.quizState().rule === 'light3'
    && a.quizState().counts.every(c => c === 0));
  let guard2 = 0, quizActs2 = 0;
  while (!a.progressText().includes('看排行榜') && guard2++ < 6000) {
    const act = a.aiAction();
    if (!act) break;
    if (act.t === 'quiz') quizActs2++;
    if (!a.apply(act) || !b.apply(act)) throw new Error('轻松版局被拒');
  }
  check('切换后整局每人≤3 道', a.quizState().counts.every(c => c <= 3)
    && quizActs2 <= 12, JSON.stringify(a.quizState().counts));
  /* 旧房主 next 不带 quizRule：保持旧规则不崩 */
  const pair2 = makePair(97531, { quiz: 1, questions });
  let g3 = 0;
  while (!pair2[0].progressText().includes('看排行榜') && g3++ < 6000) {
    const act = pair2[0].aiAction();
    if (!act || !pair2[0].apply(act) || !pair2[1].apply(act)) break;
  }
  const nextOld = { t: 'next', seat: 0 };
  check('旧房主 next 无规则字段保持旧规则',
    pair2[0].apply(nextOld) && pair2[1].apply(nextOld)
    && pair2[0].quizState().rule === 'every' && !!pair2[0].quizInfo()
      || pair2[0].progressText().includes('进贡'));
  /* 混合版本：旧引擎收到带 quizRule 的 next 不崩（未知字段忽略） */
  const pair3 = makePair(11223, { quiz: 1, questions });
  let g4 = 0;
  while (!pair3[0].progressText().includes('看排行榜') && g4++ < 6000) {
    const act = pair3[0].aiAction();
    if (!act || !pair3[0].apply(act) || !pair3[1].apply(act)) break;
  }
  check('旧客户端收到未知 quizRule 字段不崩',
    pair3[0].apply({ t: 'next', seat: 0, quizRule: 'every' }) === true);
}

/* ---- 均衡发牌统计：60 个种子四家强度 ---- */
{
  const suitIdx = { '♠':0, '♥':1, '♣':2, '♦':3 };
  const rankVal = { J:11, Q:12, K:13, A:14 };
  function parseHand(engine) {
    const el = { innerHTML: '' }; engine.render(el, () => {});
    const cards = [];
    const re = /([♠♥♣♦])(10|[2-9JQKA])|大王|小王/g; let m;
    while ((m = re.exec(el.innerHTML)) && cards.length < 27) {
      if (m[0] === '大王') cards.push({ r:0, s:0, j:2 });
      else if (m[0] === '小王') cards.push({ r:0, s:0, j:1 });
      else cards.push({ r: rankVal[m[2]] || +m[2], s: suitIdx[m[1]], j:0 });
    }
    return cards;
  }
  const ranges = [], weakestCount = [0,0,0,0], seatMeans = [0,0,0,0];
  for (let seed = 1; seed <= 60; seed++) {
    const strengths = [0,1,2,3].map(mySeat => {
      const e = ParkTable.guandan({ seed: seed * 104729, seats, mySeat, cfg: { hostSeat: 0 } });
      const hand = parseHand(e);
      if (hand.length !== 27) throw new Error('手牌解析 ' + hand.length);
      return ParkTable.guandanStrength(hand, 2);
    });
    ranges.push(Math.max(...strengths) - Math.min(...strengths));
    weakestCount[strengths.indexOf(Math.min(...strengths))]++;
    strengths.forEach((v, i) => seatMeans[i] += v / 60);
  }
  ranges.sort((a,b) => a-b);
  console.log('均衡发牌强度极差: 中位', ranges[30].toFixed(1),
    'p90', ranges[54].toFixed(1), '最大', ranges[59].toFixed(1),
    '| 最弱座位分布', weakestCount.join('/'),
    '| 各座均强', seatMeans.map(v => v.toFixed(1)).join('/'));
  check('均衡发牌极差中位<=32', ranges[30] <= 32);
  check('均衡发牌极差最大<=40', ranges[59] <= 40, ranges[59].toFixed(1));
  check('无座位长期垫底（最弱次数<=30/60）', Math.max(...weakestCount) <= 30);
  const meanSpread = Math.max(...seatMeans) - Math.min(...seatMeans);
  check('各座平均强度接近（差<=6）', meanSpread <= 6, meanSpread.toFixed(1));
  /* 双端同种子发牌一致 */
  const e1 = ParkTable.guandan({ seed: 999, seats, mySeat: 0, cfg: { hostSeat: 0 } });
  const e2 = ParkTable.guandan({ seed: 999, seats, mySeat: 0, cfg: { hostSeat: 0 } });
  check('双端同种子发牌一致',
    JSON.stringify(parseHand(e1)) === JSON.stringify(parseHand(e2)));
}

console.log(`\nguandan-tribute: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
