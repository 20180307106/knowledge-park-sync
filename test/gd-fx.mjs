// 掼蛋特效验证：三段式顺序/小特效数量/已出完免疫/后遗症约2秒/
// 嘲讽指定与扔全部/超大糊屏仅目标真人/taunt 不进动作日志不回放。
import fs from 'node:fs';
import path from 'node:path';
import { loadBrowserAuditRuntime } from '/opt/muse/assets/artifacts/scripts/browser_audit_runtime.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', 'public');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.b64':'text/plain', '.webp':'image/webp' };
const { audit, playwright, executablePath } = await loadBrowserAuditRuntime();
const opts = audit.buildLaunchOptions(executablePath, null, null, null, [ROOT]);
const browser = await playwright.chromium.launch(opts);
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const consoleErrors = [];
let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ok', name); }
  else { fail++; console.log('  FAIL', name, extra); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function newPage() {
  const page = await ctx.newPage();
  page.on('pageerror', e => consoleErrors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text() + ' @ ' + (m.location()?.url || '')); });
  await page.route('http://park.local/**', route => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (fs.existsSync(f) && fs.statSync(f).isFile()) {
      route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    } else route.fulfill({ status: 404, body: 'nf' });
  });
  return page;
}

const host = await newPage();
await host.goto('http://park.local/?fake=1');
await sleep(1800);

/* 纯逻辑 */
const pure = await host.evaluate(() => {
  const F = window.ParkGdFx;
  return {
    single: F.comboKind({ type:'single', size:1, bomb:0 }),
    pair: F.comboKind({ type:'pair', size:2, bomb:0 }),
    steel: F.comboKind({ type:'tripleseq', size:6, bomb:0 }),
    wood: F.comboKind({ type:'pairseq', size:6, bomb:0 }),
    t3: F.targetsFor(0, []), t2: F.targetsFor(0, [1]),
    t1: F.targetsFor(0, [1,2]), t0: F.targetsFor(0, [1,2,3]),
    bomb4: F.comboFx({ type:'bomb', size:4, bomb:4 }).label,
    bomb7: F.comboFx({ type:'bomb', size:7, bomb:7 }).tier,
    flush: F.comboFx({ type:'bomb', size:5, bomb:5.5 }).label,
    kings: F.comboFx({ type:'bomb', size:4, bomb:99 }).label,
    taunts: F.TAUNTS.length, afterMs: F.AFTER_MS,
  };
});
check('单张无特效', pure.single === null);
check('对子/钢板/三连对映射', pure.pair === 'pair' && pure.steel === 'steel' && pure.wood === 'wood');
check('小特效数量 3/2/1/0', pure.t3.length === 3 && pure.t2.length === 2
  && pure.t1.length === 1 && pure.t0.length === 0, JSON.stringify(pure));
check('炸弹分档标签', pure.bomb4.includes('4 张炸弹') && pure.bomb7 === '7'
  && pure.flush.includes('同花顺') && pure.kings.includes('四王炸'));
check('嘲讽道具10个+后遗症2000ms', pure.taunts === 10 && pure.afterMs === 2000);

/* DOM 三段式：actor=0，seat1 已出完 -> 只命中 2/3 */
await host.evaluate(() => {
  const wrap = document.createElement('div');
  wrap.id = 'fxTestWrap';
  wrap.style.cssText = 'position:fixed;inset:80px 40px auto 40px;display:flex;gap:10px;z-index:50;background:#fff';
  wrap.innerHTML = [0,1,2,3].map(i =>
    `<div data-gd-seat="${i}" style="flex:1;height:90px;border:1px solid #999">座位${i} 还剩5张</div>`).join('');
  document.body.appendChild(wrap);
  window.ParkGdFx._events.length = 0;
  window.ParkGdFx.playCombo({
    combo: { type:'bomb', size:4, bomb:4, label:'4 张炸弹' },
    actor: 0, finished: [1],
    isFinished: s => s === 1,
  });
});
await sleep(250);
check('第一段中央大炸弹+标签', await host.evaluate(() =>
  !!document.querySelector('[data-gdfx-central="bomb"]')
  && document.querySelector('[data-gdfx-central]').textContent.includes('4 张炸弹')));
await sleep(1600);
const seq = await host.evaluate(() => window.ParkGdFx._events.map(e => e.type));
check('三段式顺序 central->burst->split->hit',
  seq.indexOf('central') < seq.indexOf('burst')
  && seq.indexOf('burst') < seq.indexOf('split')
  && seq.indexOf('split') < seq.indexOf('hit'), seq.join(','));
const after1 = await host.evaluate(() => ({
  seats: [...document.querySelectorAll('[data-gdfx-after]')].map(e => e.getAttribute('data-gdfx-after')),
  bubble: document.querySelector('[data-gdfx-after="2"]')?.textContent || '',
  split: window.ParkGdFx._events.find(e => e.type === 'split')?.count,
}));
check('已出完免疫：只命中2席', after1.split === 2
  && after1.seats.sort().join(',') === '2,3', JSON.stringify(after1));
check('被炸糊气泡', after1.bubble.includes('被炸糊了'));
await sleep(2400);
check('后遗症约2秒后消失', await host.evaluate(() =>
  document.querySelectorAll('[data-gdfx-after]').length === 0));
await host.evaluate(() => document.querySelector('#fxTestWrap')?.remove());

/* 单人掼蛋：面板+本地扔全部 */
await host.evaluate(() => {
  const cards = [...document.querySelectorAll('#gameGrid .card')];
  const card = cards.find(c => c.textContent.includes('掼蛋'));
  card.querySelector('button').click();
});
await sleep(800);
await host.evaluate(() => document.querySelector('#gdVerClassic')?.click());
await sleep(900);
/* 开局知识彩蛋：随便选一个再继续 */
await host.evaluate(() => {
  const btns = [...document.querySelectorAll('#gamePanel button')];
  btns.find(b => b.id !== 'bonusGo')?.click();
});
await sleep(500);
await host.evaluate(() => document.querySelector('#bonusGo')?.click());
await sleep(1500);
const single = await host.evaluate(() => ({
  seats: document.querySelectorAll('[data-gd-seat]').length,
  btn: !!document.querySelector('.gdfx-taunt-btn:not(.hidden)'),
  self: !!document.querySelector('.gd-self-seat'),
}));
check('单人掼蛋座位标记+嘲讽按钮+自席条', single.seats >= 4 && single.btn && single.self,
  JSON.stringify(single));
await host.click('.gdfx-taunt-btn');
await sleep(250);
await host.click('[data-gdfx-mode="all"]');
await host.click('[data-gdfx-item="tomato"]');
await sleep(1300);
check('单人扔全部三席后遗症+自己无超大层', await host.evaluate(() =>
  document.querySelectorAll('[data-gdfx-after]').length === 3
  && !document.querySelector('[data-gdfx-bigscreen]')));
await host.evaluate(() => document.querySelector('#backBtn')?.click());
await sleep(600);

/* 联机房间掼蛋：嘲讽广播 + 超大糊屏 */
await host.click('[data-playmode="room"]');
await sleep(300);
await host.fill('#roomName', '房主甲');
await host.evaluate(() => { state.myName = '房主甲'; });
await host.evaluate(() => {
  const chips = [...document.querySelectorAll('#roomCreate .chip')];
  chips.find(c => c.textContent.includes('掼蛋')).click();
});
await sleep(200);
await host.click('#roomCreateBtn');
await sleep(800);
const code = await host.evaluate(() => window.__parkRoom.getRoom()?.code);
check('建掼蛋房', /^[A-Z0-9]{6}$/.test(code || ''), code);
const guest = await newPage();
await guest.goto(`http://park.local/?fake=1&room=${code}`);
await sleep(1500);
await guest.fill('#roomName', '朋友乙');
await guest.evaluate(() => { state.myName = '朋友乙'; });
await guest.click('#roomJoinBtn');
await sleep(1000);
await guest.click('#roomReadyBtn');
await sleep(1000);
await host.click('#roomStartBtn');
await sleep(4500);
const seatsInfo = await host.evaluate(() => {
  const ts = window.__parkRoom.getTable();
  return { mySeat: ts.mySeat, log: ts.log.length,
           seatEls: document.querySelectorAll('[data-gd-seat]').length,
           tauntBtn: !!document.querySelector('.gdfx-taunt-btn:not(.hidden)') };
});
const guestSeat = await guest.evaluate(() => window.__parkRoom.getTable()?.mySeat);
check('掼蛋同桌开局+座位标记+嘲讽按钮', seatsInfo.seatEls >= 4 && seatsInfo.tauntBtn,
  JSON.stringify(seatsInfo));
check('两端座位不同', seatsInfo.mySeat !== guestSeat, `${seatsInfo.mySeat} vs ${guestSeat}`);

/* 房主扔全部番茄：客人屏幕超大糊屏，房主不出现 */
await host.evaluate(() => { window.ParkGdFx._events.length = 0; });
await guest.evaluate(() => { window.ParkGdFx._events.length = 0; });
await host.click('.gdfx-taunt-btn');
await sleep(300);
check('嘲讽面板10道具两模式', await host.evaluate(() =>
  document.querySelectorAll('.gdfx-taunt-item').length === 10
  && document.querySelectorAll('[data-gdfx-mode]').length === 2));
await host.click('[data-gdfx-mode="all"]');
await host.click('[data-gdfx-item="tomato"]');
await sleep(1100);
const bigGuest = await guest.evaluate(() => ({
  big: !!document.querySelector('[data-gdfx-bigscreen="tomato"]'),
  text: document.querySelector('[data-gdfx-bigscreen]')?.textContent || '',
  after: !!document.querySelector(`[data-gdfx-after="${window.__parkRoom.getTable().mySeat}"]`),
}));
const bigHost = await host.evaluate(() => ({
  big: !!document.querySelector('[data-gdfx-bigscreen]'),
  log: window.__parkRoom.getTable().log.length,
}));
check('被命中真人超大番茄糊屏', bigGuest.big && bigGuest.text.includes('番茄糊脸'),
  JSON.stringify(bigGuest));
check('投掷者不出现超大层', !bigHost.big);
check('taunt不进动作日志', bigHost.log === seatsInfo.log, `${seatsInfo.log}->${bigHost.log}`);
await sleep(1600);
check('超大层淡出不留遮挡', await guest.evaluate(() =>
  !document.querySelector('[data-gdfx-bigscreen]')));

/* 指定一人：客人指定房主扔水桶，只命中房主 */
await guest.click('.gdfx-taunt-btn');
await sleep(250);
await guest.click('[data-gdfx-mode="one"]');
await guest.click('[data-gdfx-item="water"]');
await sleep(250);
const aimCount = await guest.evaluate(() =>
  document.querySelectorAll('[data-gd-seat].gdfx-aim').length);
check('指定一人座位高亮', aimCount >= 1, 'aim=' + aimCount);
await guest.evaluate((seat) => {
  document.querySelector(`[data-gd-seat="${seat}"]`).click();
}, seatsInfo.mySeat);
await sleep(1100);
check('指定一人：房主超大水浪', await host.evaluate(() =>
  !!document.querySelector('[data-gdfx-bigscreen="water"]')));
check('指定一人：投掷者客人无超大层', await guest.evaluate(() =>
  !document.querySelector('[data-gdfx-bigscreen]')));

/* 重复/过期 taunt 消息忽略 */
await sleep(1600);
const beforeDup = await guest.evaluate(() =>
  window.ParkGdFx._events.filter(e => e.type === 'bigscreen').length);
await host.evaluate((gs) => {
  const room = window.__parkRoom.getRoom();
  const ts = window.__parkRoom.getTable();
  const msg = { t:'taunt', id:'dup-test-1', seat: ts.mySeat, item:'egg',
                targets:[gs], at: Date.now() };
  room.send(msg); room.send(msg);
  room.send({ t:'taunt', id:'old-test-1', seat: ts.mySeat, item:'egg',
              targets:[gs], at: Date.now() - 60000 });
}, guestSeat);
await sleep(1200);
const afterDup = await guest.evaluate(() =>
  window.ParkGdFx._events.filter(e => e.type === 'bigscreen').length);
check('重复消息只触发一次+过期忽略', afterDup === beforeDup + 1,
  `${beforeDup}->${afterDup}`);

/* 移动端：面板不遮出牌按钮、无横向溢出，截图 */
await host.setViewportSize({ width: 390, height: 844 });
await sleep(600);
await host.click('.gdfx-taunt-btn').catch(() => {});
await sleep(400);
const mobile = await host.evaluate(() => ({
  overflow: document.documentElement.scrollWidth - window.innerWidth,
  panel: !!document.querySelector('.gdfx-taunt-panel:not(.hidden)'),
}));
check('390px无横向溢出+面板可开', mobile.overflow <= 1 && mobile.panel,
  JSON.stringify(mobile));
await host.screenshot({ path: '/tmp/gd-fx-mobile.png' });
await host.setViewportSize({ width: 1280, height: 900 });
await sleep(400);
await host.screenshot({ path: '/tmp/gd-fx-desktop.png' });

const realErrors = consoleErrors.filter(e => !/favicon|supabase|cdn\.jsdelivr|park-assets\/.*\.webp/i.test(e));
check('无控制台错误', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
console.log(`\ngd-fx: ${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
