// 联机房间本地冒烟：Playwright 双页面 + 假通道（BroadcastChannel）。
// 真 Supabase 大厅同步此前已用同一套 Broadcast/Presence 验证；
// 这里验证新首页、建房大厅、同桌牌局动作同步、进度窗、移动端不溢出。
import fs from 'node:fs';
import path from 'node:path';
import { loadBrowserAuditRuntime } from '/opt/muse/assets/artifacts/scripts/browser_audit_runtime.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', 'public');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.b64':'text/plain', '.webp':'image/webp' };
const { audit, playwright, executablePath } = await loadBrowserAuditRuntime();
const opts = audit.buildLaunchOptions(executablePath, null, null, null, [ROOT]);
const browser = await playwright.chromium.launch(opts);
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });

async function newPage() {
  const page = await ctx.newPage();
  page.on('pageerror', e => consoleErrors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text() + ' @' + (m.location()?.url || '')); });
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
const consoleErrors = [];
let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ok', name); }
  else { fail++; console.log('  FAIL', name, extra); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const host = await newPage();
await host.goto('http://park.local/?fake=1');
await sleep(2000);
check('首页十一款卡片', await host.evaluate(() => document.querySelectorAll('#gameGrid .card').length) === 11);
check('联机房间模式按钮', await host.evaluate(() => !!document.querySelector('[data-playmode="room"]')));
const loadedImgs = await host.evaluate(() => [...document.images].filter(i => i.complete && i.naturalWidth > 0).length);
check('图片走 b64 兜底加载', loadedImgs >= 5, 'loaded=' + loadedImgs);

await host.click('[data-playmode="room"]');
await sleep(300);
check('房间设置区出现', await host.evaluate(() => !!document.querySelector('#roomCreateBtn')));
await host.fill('#roomName', '房主甲');
await host.evaluate(() => { state.myName = '房主甲'; });
/* 选 UNO 开房（同桌） */
await host.evaluate(() => {
  const chips = [...document.querySelectorAll('#roomCreate .chip')];
  chips.find(c => c.textContent.includes('UNO')).click();
});
await sleep(200);
await host.click('#roomCreateBtn');
await sleep(800);
const code = await host.evaluate(() => window.__parkRoom.getRoom()?.code);
check('建房生成房间码', /^[A-Z0-9]{6}$/.test(code || ''), code);
check('大厅显示同桌说明', await host.evaluate(() => document.querySelector('#playerSetup').textContent.includes('真人同桌')));

/* 第二页加入 */
const guest = await newPage();
await guest.goto(`http://park.local/?fake=1&room=${code}`);
await sleep(1500);
await guest.fill('#roomName', '朋友乙');
await guest.evaluate(() => { state.myName = '朋友乙'; });
await guest.click('#roomJoinBtn');
await sleep(1200);
check('客人进大厅', await guest.evaluate(() => document.querySelector('#playerSetup').textContent.includes('房间')));
check('房主看到客人', await host.evaluate(() => document.querySelector('#playerSetup').textContent.includes('朋友乙')));
await guest.click('#roomReadyBtn');
await sleep(1200);
check('房主看到客人已准备', await host.evaluate(() =>
  document.querySelector('#playerSetup').textContent.includes('朋友乙') &&
  !document.querySelector('#roomStartBtn').disabled));

/* 开局 UNO 同桌 */
await host.click('#roomStartBtn');
await sleep(4500);
check('房主进牌桌', await host.evaluate(() => !document.querySelector('#gameView').classList.contains('hidden')));
check('客人进牌桌', await guest.evaluate(() => !document.querySelector('#gameView').classList.contains('hidden')));
check('房主看到自己手牌', await host.evaluate(() => document.querySelector('#gamePanel').textContent.length > 100));

/* 驱动若干动作：谁的回合谁用引擎 AI 动作代替点击（走同一 sendAction 通道） */
async function drive(page, label) {
  return page.evaluate(() => {
    const ts = window.__parkRoom.getRoom();
    return null;
  });
}
/* 通过页面内钩子直接发动作：暴露 tableSession 需在 room.js 加钩子 */
const hookOk = await host.evaluate(() => !!window.__parkRoom.getTable);
check('同桌会话钩子', hookOk);
if (hookOk) {
  let moves = 0;
  for (let i = 0; i < 30; i++) {
    const acted = await host.evaluate(() => window.__parkRoom.driveAI()) ||
                  await guest.evaluate(() => window.__parkRoom.driveAI());
    if (acted) moves++;
    await sleep(350);
    const done = await host.evaluate(() => window.__parkRoom.getTable()?.finished);
    if (done) break;
  }
  check('UNO 同桌动作同步若干轮', moves >= 6, 'moves=' + moves);
  const hostSeq = await host.evaluate(() => window.__parkRoom.getTable()?.seq);
  const guestSeq = await guest.evaluate(() => window.__parkRoom.getTable()?.seq);
  check('两端动作序号一致', hostSeq === guestSeq && hostSeq >= 6, `host=${hostSeq} guest=${guestSeq}`);
  const hostActor = await host.evaluate(() => window.__parkRoom.getTable()?.engine.actor());
  const guestActor = await guest.evaluate(() => window.__parkRoom.getTable()?.engine.actor());
  check('两端当前行动者一致', hostActor === guestActor, `${hostActor} vs ${guestActor}`);
}

/* 进度窗 */
check('进度窗显示', await host.evaluate(() => !document.querySelector('#progWin').classList.contains('hidden')));

/* 移动端不溢出 */
await host.setViewportSize({ width: 390, height: 844 });
await sleep(500);
const overflow = await host.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('移动端无横向溢出', overflow <= 1, 'overflow=' + overflow);
await host.screenshot({ path: '/tmp/park-room-mobile.png' });

/* .webp 直链 404 是预期：Pages 上只有 .b64，运行时解码兜底；CDN 在沙箱无网 */
const realErrors = consoleErrors.filter(e => !/favicon|supabase|cdn\.jsdelivr|park-assets\/.*\.webp/i.test(e));
check('无控制台错误', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

console.log(`\npark-room smoke: ${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
