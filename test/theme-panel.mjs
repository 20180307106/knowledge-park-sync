// 主题颜色按钮 + 弹出面板 UI 冒烟：按钮可见、点击弹出、十二套色卡、
// 选主题立即生效且面板收起、遮罩/关闭按钮可关、移动端无横向溢出。
import fs from 'node:fs';
import path from 'node:path';
import { loadBrowserAuditRuntime } from '/opt/muse/assets/artifacts/scripts/browser_audit_runtime.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', 'public');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.b64':'text/plain', '.webp':'image/webp' };
const { audit, playwright, executablePath } = await loadBrowserAuditRuntime();
const opts = audit.buildLaunchOptions(executablePath, null, null, null, [ROOT]);
const browser = await playwright.chromium.launch(opts);
const errors = [];
let pass = 0, fail = 0;
const check = (name, cond, extra='') => { cond ? (pass++, console.log('  ok', name)) : (fail++, console.log('  FAIL', name, extra)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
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
  await page.goto('http://park.local/?fake=1');
  await sleep(1500);
  return page;
}

/* 桌面端 */
const page = await newPage(1280, 900);
check('主题按钮可见', await page.evaluate(() => {
  const b = document.querySelector('#themeOpenBtn');
  return !!b && b.offsetParent !== null && b.textContent.includes('主题颜色');
}));
check('按钮显示当前主题海边落日', await page.evaluate(() =>
  document.querySelector('#themeCurName').textContent === '海边落日'));
check('面板默认收起、色卡不在首页展开', await page.evaluate(() =>
  document.querySelector('#themePanelMask').classList.contains('hidden') &&
  document.querySelector('#themeOpts').closest('#themePanelMask') !== null));
await page.click('#themeOpenBtn');
await sleep(300);
check('点击弹出面板', await page.evaluate(() =>
  !document.querySelector('#themePanelMask').classList.contains('hidden') &&
  document.querySelector('#themeOpenBtn').getAttribute('aria-expanded') === 'true'));
check('面板十二套色卡', await page.evaluate(() =>
  document.querySelectorAll('#themeOpts .theme-opt').length) === 12);
check('油画系列十二套无旧主题残留', await page.evaluate(() => {
  const names = [...document.querySelectorAll('#themeOpts .theme-opt')].map(b => b.textContent);
  const oil = ['海边落日','梵高星夜','莫奈睡莲','向日葵田','秋日枫林','普罗旺斯薰衣草','雪山晨光','森林溪流','沙漠驼铃','樱花庭院','极光之夜','田园麦浪'];
  const old = ['莫兰迪','雾粉奶油','抹茶燕麦','雾蓝珍珠','酒红鎏金','青绿深海','橄榄玫瑰','藏蓝灰紫','森绿夜紫','紫藤夜幕','焦糖咖啡','石墨玫瑰'];
  return oil.every(n => names.some(t => t.includes(n))) && !old.some(n => document.body.innerText.includes(n));
}));
check('逐套点选生效且框架变色', await page.evaluate(async () => {
  const bgs = new Set();
  for (const t of window.THEME_OPTIONS) {
    window.applyTheme(t.id);
    await new Promise(r => setTimeout(r, 60));
    if (document.documentElement.dataset.theme !== t.id) return false;
    bgs.add(getComputedStyle(document.body).backgroundImage + '|' +
            getComputedStyle(document.documentElement).getPropertyValue('--bg'));
  }
  window.applyTheme('sunset');
  return bgs.size >= 10;
}));
check('当前主题有选中标记', await page.evaluate(() =>
  document.querySelector('#themeOpts .theme-opt.on')?.textContent.includes('海边落日')));
/* 选梵高星夜 */
await page.evaluate(() => {
  [...document.querySelectorAll('#themeOpts .theme-opt')]
    .find(b => b.textContent.includes('梵高星夜')).click();
});
await sleep(600);
check('选主题立即全站生效', await page.evaluate(() =>
  document.documentElement.dataset.theme === 'starry' && state.theme === 'starry'));
check('选完面板自动收起', await page.evaluate(() =>
  document.querySelector('#themePanelMask').classList.contains('hidden')));
check('按钮更新当前主题名', await page.evaluate(() =>
  document.querySelector('#themeCurName').textContent === '梵高星夜'));
/* 遮罩关闭 */
await page.click('#themeOpenBtn'); await sleep(200);
await page.mouse.click(30, 30); await sleep(200);
check('点遮罩关闭面板', await page.evaluate(() =>
  document.querySelector('#themePanelMask').classList.contains('hidden')));
/* 关闭按钮 */
await page.click('#themeOpenBtn'); await sleep(200);
await page.click('#themePanelClose'); await sleep(200);
check('关闭按钮关闭面板', await page.evaluate(() =>
  document.querySelector('#themePanelMask').classList.contains('hidden')));
/* 刷新回海边落日（原有行为不变） */
await page.reload(); await sleep(1500);
check('刷新回海边落日', await page.evaluate(() =>
  document.querySelector('#themeCurName').textContent === '海边落日' &&
  (document.documentElement.dataset.theme || 'sunset') === 'sunset'));

/* 移动端 */
const m = await newPage(390, 844);
await m.click('#themeOpenBtn'); await sleep(300);
check('移动端面板弹出', await m.evaluate(() =>
  !document.querySelector('#themePanelMask').classList.contains('hidden')));
check('移动端无横向溢出', await m.evaluate(() =>
  document.documentElement.scrollWidth <= 390 &&
  document.querySelector('.theme-panel').getBoundingClientRect().right <= 391));
check('移动端色卡可点区域足够', await m.evaluate(() =>
  [...document.querySelectorAll('#themeOpts .theme-opt')].every(b => b.getBoundingClientRect().height >= 48)));
await m.evaluate(() => {
  [...document.querySelectorAll('#themeOpts .theme-opt')]
    .find(b => b.textContent.includes('莫奈睡莲')).click();
});
await sleep(600);
check('移动端选主题生效', await m.evaluate(() => document.documentElement.dataset.theme === 'monet'));

check('无页面错误', errors.length === 0, errors.join(' | '));
console.log(`theme-panel: ${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
