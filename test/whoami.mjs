// 猜猜我是谁：逻辑（发牌/属性/计分/AI）+ 页面单人 + 联机双客户端假通道。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { loadBrowserAuditRuntime } from '/opt/muse/assets/artifacts/scripts/browser_audit_runtime.mjs';

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ok', name); }
  else { fail++; console.log('  FAIL', name, extra); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 纯逻辑 ---------- */
const sandbox = { window: {}, console, setTimeout, clearTimeout, setInterval, clearInterval,
  localStorage: { getItem: () => '1' }, document: { body: { contains: () => false } } };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('../park-src/whoami.js', import.meta.url), 'utf8'), sandbox);
const { ANIMALS, QUESTIONS, CATEGORIES, WORDS, WORD_BANKS, boardFor, normCats } = sandbox.ParkWhoAmI;
check('六类词库各24词', CATEGORIES.length === 6 &&
  CATEGORIES.every(c => WORD_BANKS[c.id].length === 24) && WORDS.length === 144);
check('词条id不重复', new Set(WORDS.map(w => w.id)).size === 144);
check('标签问题池扩容', QUESTIONS.length === 77, String(QUESTIONS.length));
{
  const counts = board => CATEGORIES.map(c =>
    board.filter(w => w.cat === c.id).length);
  check('单选抽板该类24张', JSON.stringify(counts(boardFor(['food'], 42))) ===
    JSON.stringify([0,0,0,24,0,0]));
  check('双选均衡12+12', JSON.stringify(counts(boardFor(['animal','food'], 42))) ===
    JSON.stringify([0,12,0,12,0,0]));
  check('五选均衡5/5/5/5/4', JSON.stringify(
    counts(boardFor(['film','animal','plant','food','anime'], 42))) ===
    JSON.stringify([5,5,5,5,4,0]));
  check('全选每类4张', JSON.stringify(
    counts(boardFor(CATEGORIES.map(c=>c.id), 42))) ===
    JSON.stringify([4,4,4,4,4,4]));
  check('空选兜底动物类', JSON.stringify(normCats([])) === JSON.stringify(['animal']));
  const e = sandbox.ParkTable.whoami({ seed:777, mySeat:0,
    seats:[0,1,2,3].map(i=>({name:'P'+i, human:i===0})),
    cfg:{ whoSec:0, whoCats:['food','job'] } });
  const st = e._state();
  check('引擎按类型抽板发牌', st.board.length === 24 &&
    st.identity.every(id => st.board.includes(id)) &&
    new Set(st.identity).size === 4 &&
    JSON.stringify(st.cats) === JSON.stringify(['food','job']));
}
const sigs = new Set(ANIMALS.map(a => QUESTIONS.map(q => a.a[q.key] ? 1 : 0).join('')));
check('属性签名互不相同可区分', sigs.size === 24);

function mkEngine(seed, n = 4, mySeat = 0) {
  return sandbox.ParkTable.whoami({ seed, mySeat,
    seats: Array.from({length:n}, (_,i)=>({name:'P'+i, human:i===0})),
    cfg:{ whoSec:0 } });
}
let dealOk = true, answerOk = true, aiDone = true;
for (let seed = 1; seed <= 40; seed++) {
  const e = mkEngine(seed * 104729, 6);
  const ids = e._state().identity;
  if (new Set(ids).size !== 6) dealOk = false;
  // AI 全程驱动打完
  let steps = 0;
  while (!e.done() && steps++ < 300) {
    const pend = e._state().pending;
    if (pend) {
      // 真人投票者按真实属性回答
      for (const v of pend.voters) {
        if (pend.answers[v]) continue;
        const animal = ANIMALS.find(x => x.id === e._state().identity[pend.seat]);
        const truth = pend.qKey ? !!animal.a[pend.qKey] : false;
        if (!e.apply({t:'answer', seat:v, ans:truth ? 'yes' : 'no'})) aiDone = false;
      }
      continue;
    }
    const a = e.aiAction();
    if (!a || !e.apply(a)) { aiDone = false; break; }
    const st = e._state();
    st.st.forEach((s, seat) => s.qa.forEach(r => {
      const animal = ANIMALS.find(x => x.id === st.identity[seat]);
      if (r.q && r.ans !== null && !!animal.a[r.q] !== r.ans) answerOk = false;
    }));
  }
  if (!e.done()) aiDone = false;
}
check('发牌不重复(6人x40种子)', dealOk);
check('问题回答与属性一致', answerOk);
check('电脑能打完整局结算', aiDone);

// 计分：0提问直接猜对 = 120+30；猜错扣分轮转
{
  const e = mkEngine(12345);
  const id0 = e._state().identity[0];
  check('猜对完成', e.apply({t:'guess', seat:0, animal:id0}) === true);
  check('首猜对计分150', e._state().st[0].score === 150, String(e._state().st[0].score));
  check('轮到下一位', e.actor() === 1);
}
{
  const e = mkEngine(999);
  const wrong = ANIMALS.find(a => a.id !== e._state().identity[0]).id;
  e.apply({t:'guess', seat:0, animal:wrong});
  check('猜错记录且轮转', e._state().st[0].wrong === 1 && e.actor() === 1);
  check('超时跳过轮转', (() => {
    const e3 = mkEngine(777);
    return e3.apply({t:'timeout', seat:0}) && e3.actor() === 1;
  })());
}
// 自由提问：关键词识别 / 电脑回答 / 没听懂不耗回合 / 投票多数与平票
{
  const rec = sandbox.ParkWhoAmI.recognize;
  const cases = [['我是哺乳动物吗','mammal'],['我是鸟吗','bird'],['我是昆虫吗','insect'],
    ['我会飞吗','fly'],['我有翅膀吗','wings'],['我会游泳吗','swim'],['我住在水里吗','water'],
    ['我在陆地上生活吗','land'],['我有四条腿吗','legs4'],['我有两条腿吗','legs2'],
    ['我没有腿吗','noLegs'],['我头上有角吗','horns'],['我的角在鼻子上吗','noseHorn'],
    ['我有尾巴吗','tail'],['我体型很大吗','big'],['我个子小吗','small'],
    ['我吃肉吗','carn'],['我吃草吗','herb'],['我是杂食吗','omni'],['我有喙吗','beak'],
    ['我耳朵长吗','longEars'],['我有条纹吗','stripes'],['我有斑点吗','spots'],
    ['我有壳吗','shell'],['我会冬眠吗','hibernate'],['我是黑白的吗','bw'],
    ['我有鬃毛吗','mane'],['我有育儿袋吗','pouch'],['我可爱吗',null],
    ['我是影视剧吗','cat_film'],['我是动物吗','cat_animal'],['我是植物吗','cat_plant'],
    ['我是食物吗','cat_food'],['我是动漫卡通吗','cat_anime'],['我是职业吗','cat_job'],
    ['我是国产的吗','cn'],['我是电影吗','movie'],['我是古装的吗','ancient'],
    ['我会开花吗','flower'],['我是蔬菜吗','veg'],['我是甜的吗','sweet'],
    ['我是辣的吗','spicy'],['我是水果吗','fruit'],['我是日本的吗','japan'],
    ['我是动物形象吗','animalChar'],['我穿制服吗','uniform'],['我救人吗','rescue']];
  check('关键词识别同义说法', cases.every(([t,k]) => rec(t) === k),
    cases.filter(([t,k]) => rec(t) !== k).map(([t]) => t).join(','));
  const e = mkEngine(31337);
  e.apply({t:'ask', seat:0, text:'我可爱吗？'});
  check('电脑没听懂不消耗回合', e.actor() === 0 && !e._state().pending &&
    e._state().st[0].questions === 0);
  e.apply({t:'ask', seat:0, text:'我会飞吗？'});
  const qa = e._state().st[0].qa[0];
  const animal = ANIMALS.find(x => x.id === e._state().identity[0]);
  check('电脑按关键词真实回答', qa && qa.ans === !!animal.a.fly && e.actor() === 1);
  const catCases = [['film','我是国产的吗？','cn'],['plant','我会开花吗？','flower'],
    ['food','我是甜的吗？','sweet'],['anime','我是日本的吗？','japan'],
    ['job','我穿制服吗？','uniform'],['food','我是食物吗？','cat_food']];
  check('各类型电脑关键词回答', catCases.every(([cat,text,key]) => {
    const ee = sandbox.ParkTable.whoami({ seed:9001, mySeat:0,
      seats:[0,1,2,3].map(i=>({name:'P'+i, human:i===0})),
      cfg:{ whoSec:0, whoCats:[cat] } });
    ee.apply({t:'ask', seat:0, text});
    const word = WORDS.find(w => w.id === ee._state().identity[0]);
    const rec2 = ee._state().st[0].qa[0];
    return rec2 && rec2.ans === !!word.a[key] && ee.actor() === 1;
  }));
}
function mkHumans(seed, humans) {
  return sandbox.ParkTable.whoami({ seed, mySeat:0,
    seats: humans.map((h,i)=>({name:'P'+i, human:h})), cfg:{ whoSec:0 } });
}
{
  const e = mkHumans(2024, [true,true,true,true]);
  e.apply({t:'ask', seat:0, text:'我有尾巴吗？'});
  check('自由提问进入投票', !!e._state().pending);
  e.apply({t:'answer', seat:1, ans:'yes'});
  e.apply({t:'answer', seat:2, ans:'yes'});
  e.apply({t:'answer', seat:3, ans:'no'});
  check('投票多数决定', e._state().st[0].qa[0].ans === true && e.actor() === 1);
  const e2 = mkHumans(2025, [true,true,true,true]);
  e2.apply({t:'ask', seat:0, text:''});
  e2.apply({t:'answer', seat:1, ans:'yes'});
  e2.apply({t:'answer', seat:2, ans:'no'});
  e2.apply({t:'answer', seat:3, ans:'unknown'});
  check('平票显示大家不确定', e2._state().st[0].qa[0].ans === null && e2.actor() === 1);
  // 真人回答与真实属性不符：以投票为准不卡死
  const e3 = mkHumans(2026, [true,true,true,false]);
  const truth = !!ANIMALS.find(x => x.id === e3._state().identity[0]).a.mammal;
  e3.apply({t:'ask', seat:0, text:'我是哺乳动物吗？'});
  e3.apply({t:'answer', seat:1, ans:truth ? 'no' : 'yes'});
  e3.apply({t:'answer', seat:2, ans:truth ? 'no' : 'yes'});
  check('真人答错以投票为准继续', e3._state().st[0].qa[0].ans === !truth && e3.actor() === 1);
  // 电脑提问，真人回答
  const e4 = mkEngine(60606);
  e4.apply({t:'timeout', seat:0});
  const aiAsk = e4.aiAction();
  e4.apply(aiAsk);
  check('电脑提问等待真人回答', !!e4._state().pending && e4._state().pending.seat === 1);
  e4.apply({t:'answer', seat:0, ans:'unknown'});
  check('真人回答后轮转', !e4._state().pending && e4.actor() === 2 &&
    e4._state().st[1].qa.length === 1);
  // 累计分显示
  const e5 = sandbox.ParkTable.whoami({ seed:111, mySeat:0,
    seats:[0,1,2,3].map(i=>({name:'P'+i, human:i===0})),
    cfg:{ whoSec:0, totals:[100,0,0,0] } });
  for (let seat = 0; seat < 4; seat++)
    e5.apply({t:'guess', seat, animal:e5._state().identity[seat]});
  check('结算本局+累计分', e5.done().lines.some(l =>
    l.includes('P0') && l.includes('本局 ★150') && l.includes('累计 ★250')),
    e5.done().lines.join(' | '));
}
// AI 不作弊：候选集只由问答决定——同问答下换自己身份，AI 动作不变
{
  const e = mkEngine(4242);
  e.apply({t:'ask', seat:0, text:'我是哺乳动物吗？'});
  e.apply({t:'timeout', seat:1}); e.apply({t:'timeout', seat:2}); e.apply({t:'timeout', seat:3});
  const cands = e._state().candidates(0);
  const qa = e._state().st[0].qa;
  const expect = ANIMALS.filter(a =>
    qa.every(r => !r.q || r.ans === null || !!a.a[r.q] === r.ans) &&
    ![1,2,3].some(i => e._state().identity[i] === a.id)).map(a => a.id);
  check('电脑候选集只用问答+他人身份',
    JSON.stringify([...cands].sort()) === JSON.stringify([...expect].sort()));
}

/* ---------- 页面 ---------- */
const ROOT = path.resolve(import.meta.dirname, '..', 'public');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.b64':'text/plain', '.webp':'image/webp' };
const { audit, playwright, executablePath } = await loadBrowserAuditRuntime();
const opts = audit.buildLaunchOptions(executablePath, null, null, null, [ROOT]);
const browser = await playwright.chromium.launch(opts);
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const consoleErrors = [];
async function newPage() {
  const page = await ctx.newPage();
  page.on('pageerror', e => consoleErrors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text() + ' @' + (m.location()?.url || '')); });
  await page.route('http://park.local/**', route => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (fs.existsSync(f) && fs.statSync(f).isFile())
      route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    else route.fulfill({ status: 404, body: 'nf' });
  });
  return page;
}
const page = await newPage();
await page.goto('http://park.local/?fake=1');
await sleep(1800);
check('首页十二款卡片', await page.evaluate(() =>
  document.querySelectorAll('#gameGrid .card').length) === 12);
check('首页计数文案', await page.evaluate(() =>
  document.body.textContent.includes('十二款游戏 · 十二个知识包 · 1140 道题')));
check('猜猜我是谁卡标明独立不使用知识包', await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#gameGrid .card')];
  const c = cards.find(x => x.textContent.includes('猜猜我是谁'));
  return !!c && c.textContent.includes('不使用知识包');
}));
await page.screenshot({ path: '/tmp/whoami-home.png' });

/* 单人开局 */
await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#gameGrid .card')];
  cards.find(x => x.textContent.includes('猜猜我是谁')).querySelector('button').click();
});
await sleep(500);
check('单人先选词组类型', await page.evaluate(() =>
  document.querySelectorAll('[data-who-cat]').length === 6 &&
  !!document.querySelector('[data-who-cat-all]')));
await page.click('[data-who-cat-all]');
await sleep(300);
check('全选六类', await page.evaluate(() =>
  document.body.textContent.includes('已选 6 类')));
await page.evaluate(() => {
  // 只留动物+食物两类
  ['film','plant','anime','job'].forEach(id =>
    document.querySelector(`[data-who-cat="${id}"]`).click());
});
await sleep(300);
await page.click('[data-who-start]');
await sleep(600);
check('单人进游戏候选板24张', await page.evaluate(() =>
  document.querySelectorAll('.who-tile').length) === 24);
check('多选候选板类型均衡带小标', await page.evaluate(() => {
  const labels = [...document.querySelectorAll('.who-tile-cat')].map(e => e.textContent);
  return labels.filter(x => x === '动物').length === 12 &&
    labels.filter(x => x === '食物').length === 12;
}));
check('自己座位身份隐藏', await page.evaluate(() => {
  const mine = document.querySelector('[data-who-seat="0"]');
  return mine && mine.textContent.includes('？？？') &&
    !mine.querySelector('.who-forehead:not(.unknown)');
}));
check('他人身份可见', await page.evaluate(() =>
  [1,2,3].every(i => {
    const el = document.querySelector(`[data-who-seat="${i}"] .who-seat-animal`);
    return el && el.textContent !== '？？？' && el.textContent.length >= 1;
  })));
check('知识包标签为独立游戏', await page.evaluate(() =>
  document.querySelector('#gamePackTag').textContent.includes('不使用知识包')));
/* 无预设提问句子，自由输入提问 */
check('无预设提问菜单有输入框', await page.evaluate(() =>
  !document.querySelector('[data-who-ask]') &&
  !!document.querySelector('[data-who-input]') &&
  document.body.textContent.includes('问好了，请大家回答')));
await page.fill('[data-who-input]', '我可爱吗？');
await page.click('[data-who-askbtn]');
await sleep(400);
check('电脑没听懂仍轮到我', await page.evaluate(() =>
  document.querySelector('.who-log').textContent.includes('没听懂') &&
  !!document.querySelector('[data-who-input]')));
await page.fill('[data-who-input]', '我是哺乳动物吗？');
await page.click('[data-who-askbtn]');
await sleep(600);
check('自由提问日志与电脑回答', await page.evaluate(() =>
  document.querySelector('.who-log').textContent.includes('我是哺乳动物吗')));
/* 电脑回合提问，真人点回答，直到轮回我 */
for (let i = 0; i < 24; i++) {
  const state = await page.evaluate(() => ({
    answer: !!document.querySelector('[data-who-answer="yes"]'),
    input: !!document.querySelector('[data-who-input]'),
  }));
  if (state.input) break;
  if (state.answer) await page.click('[data-who-answer="yes"]');
  await sleep(500);
}
check('电脑提问真人回答后轮回我', await page.evaluate(() =>
  !!document.querySelector('[data-who-input]')));
await page.screenshot({ path: '/tmp/whoami-ask.png' });
/* 划掉候选 + 笔记 + 放大 */
await page.evaluate(() => document.querySelector('.who-tile').click());
await sleep(200);
check('候选划掉计数变化', await page.evaluate(() =>
  document.querySelector('.who-board-head').textContent.includes('剩余候选 23')));
await page.click('[data-who-notes]');
await sleep(200);
check('笔记显示问答', await page.evaluate(() =>
  document.querySelector('.who-notes')?.textContent.includes('哺乳动物')));
await page.click('[data-who-zoom]');
await sleep(200);
check('放大看牌打开', await page.evaluate(() => !!document.querySelector('.who-zoom')));
await page.click('.who-zoom-mask');
await sleep(200);
/* 猜测模式选中 */
await page.click('[data-who-mode="guess"]');
await page.evaluate(() => document.querySelector('.who-tile').click());
await sleep(200);
check('猜测模式选中候选', await page.evaluate(() =>
  document.querySelector('.who-tile').classList.contains('pick')));
await page.screenshot({ path: '/tmp/whoami-single.png' });

/* 邀请码不支持 */
await page.goto('http://park.local/?fake=1');
await sleep(1500);
await page.click('[data-playmode="invite"]');
await sleep(400);
await page.evaluate(() => {
  const chips = [...document.querySelectorAll('#invCreate .chip')];
  chips.find(c => c.textContent.includes('猜猜我是谁')).click();
});
await sleep(300);
check('邀请码明确不支持并禁用', await page.evaluate(() =>
  document.querySelector('#invGen').disabled &&
  document.querySelector('#invCreate').textContent.includes('邀请码异步不支持')));

/* 联机双客户端 */
const host = await newPage();
await host.goto('http://park.local/?fake=1');
await sleep(1500);
await host.click('[data-playmode="room"]');
await sleep(300);
await host.fill('#roomName', '房主甲');
await host.evaluate(() => { state.myName = '房主甲'; });
await host.evaluate(() => {
  const chips = [...document.querySelectorAll('#roomCreate .chip')];
  chips.find(c => c.textContent.includes('猜猜我是谁')).click();
});
await sleep(300);
check('建房设置无知识包选择', await host.evaluate(() =>
  document.querySelector('#roomCreate').textContent.includes('不使用任何知识包') &&
  !document.querySelector('#roomCreate').textContent.includes('选知识包')));
await host.click('#roomCreateBtn');
await sleep(800);
const code = await host.evaluate(() => window.__parkRoom.getRoom()?.code);
check('建房成功', /^[A-Z0-9]{6}$/.test(code || ''), code);
const guest = await newPage();
await guest.goto(`http://park.local/?fake=1&room=${code}`);
await sleep(1300);
await guest.fill('#roomName', '朋友乙');
await guest.evaluate(() => { state.myName = '朋友乙'; });
await guest.click('#roomJoinBtn');
await sleep(1000);
check('非房主无准备按钮等待房主', await guest.evaluate(() =>
  !document.querySelector('#roomReadyBtn') &&
  document.body.textContent.includes('等待房主开始')));
await sleep(600);
check('非房主看到房主已选类型', await guest.evaluate(() =>
  document.body.textContent.includes('词组类型：动物')));
await host.click('#roomHostCfg [data-who-cat-all]');
await sleep(800);
check('房主全选类型同步客人', await guest.evaluate(() =>
  document.body.textContent.includes('影视剧') &&
  document.body.textContent.includes('动漫卡通') &&
  document.body.textContent.includes('职业')));
await host.evaluate(() => {
  document.querySelectorAll('#roomHostCfg [data-who-cat]').forEach(b => b.click());
});
await sleep(800);
check('全不选开始禁用', await host.evaluate(() =>
  document.querySelector('#roomStartBtn').disabled &&
  document.body.textContent.includes('至少选一类词组')));
await host.click('#roomHostCfg [data-who-cat-all]');
await sleep(800);
/* 房主选人数：只真人4人时人数不足禁用，改2人可开 */
await host.evaluate(() => {
  const chips = [...document.querySelectorAll('#roomHostCfg .chip')];
  chips.find(c => c.textContent.trim() === '只真人').click();
});
await sleep(600);
check('只真人人数不足开始禁用', await host.evaluate(() =>
  document.querySelector('#roomStartBtn').disabled &&
  document.body.textContent.includes('还差 2 人')));
await host.evaluate(() => {
  const chips = [...document.querySelectorAll('#roomHostCfg .chip')];
  chips.find(c => c.textContent.trim() === '2 人').click();
});
await sleep(600);
check('房主改人数后可开始且席位显示', await host.evaluate(() =>
  !document.querySelector('#roomStartBtn').disabled &&
  document.body.textContent.includes('本局 2 个人一起玩') &&
  document.body.textContent.includes('席位 2')));
await host.screenshot({ path: '/tmp/whoami-lobby.png' });
/* 不点准备，房主确认开始 */
await host.click('#roomStartBtn');
await sleep(4200);
check('双端进同一局', await host.evaluate(() => !!document.querySelector('.who-wrap')) &&
  await guest.evaluate(() => !!document.querySelector('.who-wrap')));
check('双端自己身份隐藏', await host.evaluate(() =>
    document.querySelector('[data-who-seat="0"]').textContent.includes('？？？')) &&
  await guest.evaluate(() =>
    document.querySelector('[data-who-seat="1"]').textContent.includes('？？？')));
check('全选候选板六类齐全', await host.evaluate(() => {
  const labels = new Set([...document.querySelectorAll('.who-tile-cat')]
    .map(e => e.textContent));
  return document.querySelectorAll('.who-tile').length === 24 && labels.size === 6;
}));
check('双端能看见对方身份', await host.evaluate(() =>
    !document.querySelector('[data-who-seat="1"]').textContent.includes('？？？')) &&
  await guest.evaluate(() =>
    !document.querySelector('[data-who-seat="0"]').textContent.includes('？？？')));
/* 房主自由提问，客人投票回答 */
await host.fill('[data-who-input]', '我会飞吗？');
await host.click('[data-who-askbtn]');
await sleep(900);
check('提问同步客人看到投票按钮', await guest.evaluate(() =>
  document.body.textContent.includes('我会飞吗') &&
  !!document.querySelector('[data-who-answer="yes"]')));
await guest.click('[data-who-answer="yes"]');
await sleep(900);
check('投票结果同步房主', await host.evaluate(() =>
  document.querySelector('.who-log').textContent.includes('我会飞吗') &&
  document.querySelector('.who-log').textContent.includes('朋友乙：是')));
/* 表情广播 */
await guest.evaluate(() => document.querySelector('[data-who-react="🎉"]').click());
await sleep(700);
check('表情广播到房主', await host.evaluate(() =>
  document.body.textContent.includes('朋友乙 🎉')));
/* 客人重连恢复 */
await guest.goto(`http://park.local/?fake=1&room=${code}`);
await sleep(1500);
await guest.fill('#roomName', '朋友乙');
await guest.evaluate(() => { state.myName = '朋友乙'; });
await guest.click('#roomJoinBtn');
await sleep(3200);
const rejoinState = await guest.evaluate(() => ({
  wrap: !!document.querySelector('.who-wrap'),
  log: document.querySelector('.who-log')?.textContent || '',
}));
check('重连恢复牌局', rejoinState.wrap && rejoinState.log.includes('我会飞吗'),
  JSON.stringify(rejoinState));
/* 打完本局：轮到客人先猜对，房主再猜对（身份取自引擎测试状态） */
async function guessCorrect(pageObj, seat) {
  const animal = await pageObj.evaluate(s =>
    window.__parkRoom.getTable().engine._state().identity[s], seat);
  await pageObj.click('[data-who-mode="guess"]');
  await sleep(200);
  await pageObj.evaluate(a =>
    document.querySelector(`[data-who-tile="${a}"]`).click(), animal);
  await sleep(200);
  await pageObj.click('[data-who-guess]');
  await sleep(900);
}
await guessCorrect(guest, 1);
await guessCorrect(host, 0);
await sleep(800);
check('结算房主有下一局客人等待', await host.evaluate(() =>
    document.querySelector('#roomAgainBtn')?.textContent.includes('下一局')) &&
  await guest.evaluate(() =>
    document.body.textContent.includes('等待房主开始下一局')));
check('结算显示本局与累计分', await host.evaluate(() =>
  document.body.textContent.includes('本局 ★') &&
  document.body.textContent.includes('累计 ★')));
await host.screenshot({ path: '/tmp/whoami-settle.png' });
await host.click('#roomAgainBtn');
await sleep(4600);
check('房主下一局全员同步新局累计保留', await host.evaluate(() =>
    !!document.querySelector('.who-wrap') &&
    document.body.textContent.includes('累计 ★')) &&
  await guest.evaluate(() => !!document.querySelector('.who-wrap')));
check('下一局同类型重抽', await host.evaluate(() => {
  const labels = new Set([...document.querySelectorAll('.who-tile-cat')]
    .map(e => e.textContent));
  return document.querySelectorAll('.who-tile').length === 24 && labels.size === 6 &&
    document.body.textContent.includes('词组：影视剧');
}));
await host.screenshot({ path: '/tmp/whoami-room.png' });

/* 手机宽度 */
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const mp = await mctx.newPage();
await mp.route('http://park.local/**', route => {
  let p = decodeURIComponent(new URL(route.request().url()).pathname);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (fs.existsSync(f) && fs.statSync(f).isFile())
    route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  else route.fulfill({ status: 404, body: 'nf' });
});
await mp.goto('http://park.local/?fake=1');
await sleep(1500);
await mp.evaluate(() => {
  const cards = [...document.querySelectorAll('#gameGrid .card')];
  cards.find(x => x.textContent.includes('猜猜我是谁')).querySelector('button').click();
});
await sleep(500);
await mp.click('[data-who-start]');
await sleep(600);
const overflow = await mp.evaluate(() =>
  document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('手机390无横向溢出', overflow <= 1, 'overflow=' + overflow);
check('手机自由提问输入框可用', await mp.evaluate(() =>
  !!document.querySelector('[data-who-input]') &&
  !document.querySelector('[data-who-ask]')));
await mp.screenshot({ path: '/tmp/whoami-mobile.png' });

const realErrors = consoleErrors.filter(e => !/favicon|supabase|cdn\.jsdelivr|park-assets\/.*\.webp|ERR_INTERNET_DISCONNECTED|createClient/i.test(e));
check('控制台无错误', realErrors.length === 0, realErrors.join(' | '));
await browser.close();
console.log(`\nwhoami: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
