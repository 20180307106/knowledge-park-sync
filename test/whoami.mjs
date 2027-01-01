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
const { ANIMALS, QUESTIONS } = sandbox.ParkWhoAmI;
check('24种动物28个问题', ANIMALS.length === 24 && QUESTIONS.length === 28);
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
    const a = e.aiAction();
    if (!a || !e.apply(a)) { aiDone = false; break; }
    const st = e._state();
    st.st.forEach((s, seat) => s.qa.forEach(r => {
      const animal = ANIMALS.find(x => x.id === st.identity[seat]);
      if (!!animal.a[r.q] !== r.ans) answerOk = false;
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
  check('重复问同一问题被拒', (() => {
    const e2 = mkEngine(555);
    e2.apply({t:'ask', seat:0, q:'mammal'});
    // 轮转回 0 前不能由 0 再问；用 timeout 推进
    e2.apply({t:'timeout', seat:1}); e2.apply({t:'timeout', seat:2}); e2.apply({t:'timeout', seat:3});
    return e2.apply({t:'ask', seat:0, q:'mammal'}) === false;
  })());
  check('超时跳过轮转', (() => {
    const e3 = mkEngine(777);
    return e3.apply({t:'timeout', seat:0}) && e3.actor() === 1;
  })());
}
// AI 不作弊：候选集只由问答决定——同问答下换自己身份，AI 动作不变
{
  const e = mkEngine(4242);
  e.apply({t:'ask', seat:0, q:'mammal'});
  e.apply({t:'timeout', seat:1}); e.apply({t:'timeout', seat:2}); e.apply({t:'timeout', seat:3});
  const cands = e._state().candidates(0);
  const qa = e._state().st[0].qa;
  const expect = ANIMALS.filter(a =>
    qa.every(r => !!a.a[r.q] === r.ans) &&
    ![1,2,3].some(i => e._state().identity[i] === a.id)).map(a => a.id);
  check('电脑候选集只用问答+他人身份', JSON.stringify(cands) === JSON.stringify(expect));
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
await sleep(600);
check('单人进游戏候选板24张', await page.evaluate(() =>
  document.querySelectorAll('.who-tile').length) === 24);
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
/* 提问 -> 电脑轮转 -> 回到我 */
await page.click('[data-who-ask="mammal"]');
await sleep(4200);
check('提问后日志与轮转', await page.evaluate(() =>
  document.querySelector('.who-log').textContent.includes('我是哺乳动物吗')));
check('电脑行动后回到我或进行中', await page.evaluate(() =>
  !!document.querySelector('.who-turn')));
/* 划掉候选 + 笔记 + 放大 */
await page.evaluate(() => document.querySelector('[data-who-tile="rabbit"]').click());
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
await page.evaluate(() => document.querySelector('[data-who-tile="panda"]').click());
await sleep(200);
check('猜测模式选中候选', await page.evaluate(() =>
  document.querySelector('[data-who-tile="panda"]').classList.contains('pick')));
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
await guest.click('#roomReadyBtn');
await sleep(1000);
await host.click('#roomStartBtn');
await sleep(4200);
check('双端进同一局', await host.evaluate(() => !!document.querySelector('.who-wrap')) &&
  await guest.evaluate(() => !!document.querySelector('.who-wrap')));
check('双端自己身份隐藏', await host.evaluate(() =>
    document.querySelector('[data-who-seat="0"]').textContent.includes('？？？')) &&
  await guest.evaluate(() =>
    document.querySelector('[data-who-seat="1"]').textContent.includes('？？？')));
check('双端能看见对方身份', await host.evaluate(() =>
    !document.querySelector('[data-who-seat="1"]').textContent.includes('？？？')) &&
  await guest.evaluate(() =>
    !document.querySelector('[data-who-seat="0"]').textContent.includes('？？？')));
/* 房主提问，客人同步看到 */
await host.click('[data-who-ask="fly"]');
await sleep(900);
check('提问同步到客人', await guest.evaluate(() =>
  document.querySelector('.who-log').textContent.includes('我会飞吗')));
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
  body: document.body.textContent.slice(0, 400),
  room: window.__parkRoom?.getRoom() || null,
}));
check('重连恢复牌局', rejoinState.wrap && rejoinState.log.includes('我会飞吗'),
  JSON.stringify(rejoinState));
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
await sleep(600);
const overflow = await mp.evaluate(() =>
  document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('手机390无横向溢出', overflow <= 1, 'overflow=' + overflow);
await mp.screenshot({ path: '/tmp/whoami-mobile.png' });

const realErrors = consoleErrors.filter(e => !/favicon|supabase|cdn\.jsdelivr|park-assets\/.*\.webp|ERR_INTERNET_DISCONNECTED|createClient/i.test(e));
check('控制台无错误', realErrors.length === 0, realErrors.join(' | '));
await browser.close();
console.log(`\nwhoami: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
