// 四款同桌牌局 + 一款种子游戏：双页面假通道逐款开房验证动作同步。
import fs from 'node:fs';
import path from 'node:path';
import { loadBrowserAuditRuntime } from '/opt/muse/assets/artifacts/scripts/browser_audit_runtime.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', 'public');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.b64':'text/plain', '.webp':'image/webp' };
const { audit, playwright, executablePath } = await loadBrowserAuditRuntime();
const browser = await playwright.chromium.launch(
  audit.buildLaunchOptions(executablePath, null, null, null, [ROOT]));
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const errors = [];
async function newPage() {
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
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
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, c, x = '') => { c ? (pass++, console.log('  ok', n)) : (fail++, console.log('  FAIL', n, x)); };

async function playGame(gameName, driveRounds) {
  console.log('==', gameName);
  const host = await newPage(), guest = await newPage();
  await host.goto('http://park.local/?fake=1');
  await sleep(1600);
  await host.click('[data-playmode="room"]');
  await sleep(250);
  await host.fill('#roomName', '房主甲');
  await host.evaluate(() => { state.myName = '房主甲'; });
  await host.evaluate(name => {
    [...document.querySelectorAll('#roomCreate .chip')]
      .find(c => c.textContent.includes(name)).click();
  }, gameName);
  await sleep(200);
  await host.click('#roomCreateBtn');
  await sleep(700);
  const code = await host.evaluate(() => window.__parkRoom.getRoom()?.code);
  await guest.goto(`http://park.local/?fake=1&room=${code}`);
  await sleep(1300);
  await guest.fill('#roomName', '朋友乙');
  await guest.evaluate(() => { state.myName = '朋友乙'; });
  await guest.click('#roomJoinBtn');
  await sleep(900);
  await guest.click('#roomReadyBtn');
  await sleep(900);
  await host.click('#roomStartBtn');
  await sleep(4200);
  check(gameName + ' 双端进局',
    await host.evaluate(() => !document.querySelector('#gameView').classList.contains('hidden')) &&
    await guest.evaluate(() => !document.querySelector('#gameView').classList.contains('hidden')));
  if (driveRounds > 0) {
    let moves = 0;
    for (let i = 0; i < driveRounds * 3 && moves < driveRounds; i++) {
      const acted = await host.evaluate(() => window.__parkRoom.driveAI()) ||
                    await guest.evaluate(() => window.__parkRoom.driveAI());
      if (acted) moves++;
      await sleep(300);
      if (await host.evaluate(() => window.__parkRoom.getTable()?.finished)) break;
    }
    const hs = await host.evaluate(() => window.__parkRoom.getTable()?.seq);
    const gs = await guest.evaluate(() => window.__parkRoom.getTable()?.seq);
    check(gameName + ' 动作同步', moves >= 4 && hs === gs && hs >= 6,
      `moves=${moves} hostSeq=${hs} guestSeq=${gs}`);
    const ha = await host.evaluate(() => window.__parkRoom.getTable()?.engine.actor());
    const ga = await guest.evaluate(() => window.__parkRoom.getTable()?.engine.actor());
    check(gameName + ' 行动者一致', ha === ga, `${ha} vs ${ga}`);
  } else {
    /* 种子游戏：两端题目应一致 */
    const ht = await host.evaluate(() => document.querySelector('#gamePanel').textContent.replace(/\s+/g, ' ').slice(0, 160));
    const gt = await guest.evaluate(() => document.querySelector('#gamePanel').textContent.replace(/\s+/g, ' ').slice(0, 160));
    check(gameName + ' 同种子同题', ht === gt, ht + ' || ' + gt);
    check(gameName + ' 进度窗', await host.evaluate(() =>
      !document.querySelector('#progWin').classList.contains('hidden')));
  }
  await host.close(); await guest.close();
}

await playGame('掼蛋', 12);
await playGame('麻将', 12);
await playGame('狼人杀', 16);
await playGame('气球射击', 0);

check('无页面错误', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\npark-table-all: ${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
