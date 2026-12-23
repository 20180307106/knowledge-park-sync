// 糖果风展示层冒烟：新 hero/分类筛选/信息卡/底部导航/无角色残留/无破图/移动+桌面无溢出。
import fs from 'node:fs';
import path from 'node:path';
import { loadBrowserAuditRuntime } from '/opt/muse/assets/artifacts/scripts/browser_audit_runtime.mjs';
const ROOT = path.resolve(import.meta.dirname, '..', 'public');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.b64':'text/plain', '.webp':'image/webp' };
const { audit, playwright, executablePath } = await loadBrowserAuditRuntime();
const opts = audit.buildLaunchOptions(executablePath, null, null, null, [ROOT]);
const browser = await playwright.chromium.launch(opts);
const errors = []; let pass = 0, fail = 0;
const check = (n, c, x='') => { c ? (pass++, console.log('  ok', n)) : (fail++, console.log('  FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function newPage(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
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
  await page.goto('http://park.local/');
  await sleep(900);
  return page;
}
const page = await newPage(390, 844);
check('参考图hero', await page.evaluate(() => !!document.querySelector('.candy-hero-img')));
check('用户胶囊+顶栏图标', await page.evaluate(() => !!document.querySelector('.candy-avatar') && document.querySelectorAll('.candy-top-icons button').length === 3));
check('十一款卡片', await page.evaluate(() => document.querySelectorAll('#gameGrid .card').length) === 11);
check('无角色名残留', await page.evaluate(() => !/绿团团|祖米/.test(document.body.innerText)));
check('无角色图引用', await page.evaluate(() =>
  ![...document.images].some(i => /img0[0-5]\.webp/.test(i.getAttribute('src') || ''))));
check('养成小屋改名', await page.evaluate(() =>
  [...document.querySelectorAll('#gameGrid .card h3')].some(h => h.textContent === '养成小屋')));
check('分类条六项', await page.evaluate(() => document.querySelectorAll('.candy-cat').length) === 6);
await page.click('.candy-cat[data-cat="puzzle"]'); await sleep(400);
check('益智筛选剩3款', await page.evaluate(() =>
  [...document.querySelectorAll('#gameGrid .card')].filter(c => c.style.display !== 'none').length) === 3);
await page.click('.candy-cat[data-cat="all"]'); await sleep(300);
check('全部恢复11款', await page.evaluate(() =>
  [...document.querySelectorAll('#gameGrid .card')].filter(c => c.style.display !== 'none').length) === 11);
check('右侧栏三卡', await page.evaluate(() => document.querySelectorAll('.candy-card').length) === 3);
check('底栏四钮', await page.evaluate(() => document.querySelectorAll('.candy-nav button').length) === 4);
await page.click('.candy-nav button[data-nav="theme"]'); await sleep(400);
check('底栏主题打开面板', await page.evaluate(() =>
  !document.querySelector('#themePanelMask').classList.contains('hidden')));
await page.click('#themePanelClose'); await sleep(300);
check('移动端无横向溢出', await page.evaluate(() =>
  document.documentElement.scrollWidth <= window.innerWidth + 1),
  await page.evaluate(() => document.documentElement.scrollWidth + '/' + window.innerWidth));
await page.screenshot({ path: '/tmp/candy-mobile.png' });
const desk = await newPage(1280, 900);
check('桌面无横向溢出', await desk.evaluate(() =>
  document.documentElement.scrollWidth <= window.innerWidth + 1));
await desk.screenshot({ path: '/tmp/candy-desktop.png' });
check('无页面错误', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`candy-style: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
