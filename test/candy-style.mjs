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
check('十二款卡片', await page.evaluate(() => document.querySelectorAll('#gameGrid .card').length) === 12);
check('前六卡为原写实场景图无参考图裁切残留', await page.evaluate(() => {
  const imgs = [...document.querySelectorAll('#gameGrid .card .card-scene img')];
  return window.GAMES.slice(0, 6).every((g, i) =>
      g.img === `park-assets/img${String(i + 6).padStart(2, '0')}.webp`)
    && imgs.slice(0, 6).every(i => i.naturalWidth > 0)
    && !imgs.some(i => (i.getAttribute('src') || '').includes('ref-tile'));
}));
check('无角色名残留', await page.evaluate(() => !/绿团团|祖米/.test(document.body.innerText)));
check('无角色图引用', await page.evaluate(() =>
  ![...document.images].some(i => /img0[0-5]\.webp/.test(i.getAttribute('src') || ''))));
check('养成小屋改名', await page.evaluate(() =>
  [...document.querySelectorAll('#gameGrid .card h3')].some(h => h.textContent === '养成小屋')));
check('分类条六项', await page.evaluate(() => document.querySelectorAll('.candy-cat').length) === 6);
await page.click('.candy-cat[data-cat="puzzle"]'); await sleep(400);
check('益智筛选剩4款（含猜猜我是谁）', await page.evaluate(() =>
  [...document.querySelectorAll('#gameGrid .card')].filter(c => c.style.display !== 'none').length) === 4);
await page.click('.candy-cat[data-cat="all"]'); await sleep(300);
check('全部恢复12款', await page.evaluate(() =>
  [...document.querySelectorAll('#gameGrid .card')].filter(c => c.style.display !== 'none').length) === 12);
check('右侧栏三卡', await page.evaluate(() => document.querySelectorAll('.candy-rail .candy-card').length) === 3);
check('底栏四钮', await page.evaluate(() => document.querySelectorAll('.candy-nav button').length) === 4);
await page.click('.candy-nav button[data-nav="theme"]'); await sleep(400);
check('底栏主题打开面板', await page.evaluate(() =>
  !document.querySelector('#themePanelMask').classList.contains('hidden')));
await page.click('#themePanelClose'); await sleep(300);
check('移动端无横向溢出', await page.evaluate(() =>
  document.documentElement.scrollWidth <= window.innerWidth + 1),
  await page.evaluate(() => document.documentElement.scrollWidth + '/' + window.innerWidth));
/* 移动端几何：2 列全宽卡、图 4/3、标题一行、按钮完整、三卡紧凑、底栏等宽不遮内容 */
const geo = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#gameGrid .card')].filter(c => c.style.display !== 'none');
  const cols = new Set(cards.slice(0, 6).map(c => Math.round(c.getBoundingClientRect().x))).size;
  const scene = cards[0].querySelector('.card-scene').getBoundingClientRect();
  const rail = [...document.querySelectorAll('.candy-rail .candy-card')];
  const navBtns = [...document.querySelectorAll('.candy-nav button')].map(b => b.getBoundingClientRect());
  return {
    cols, cardW: cards[0].getBoundingClientRect().width,
    sceneRatio: scene.width / scene.height,
    titlesOneLine: cards.every(c => { const h = c.querySelector('h3');
      return h.scrollWidth <= h.clientWidth + 1 && h.getBoundingClientRect().height <= 24; }),
    btnsFit: cards.every(c => { const b = c.querySelector('.btn'), r = b.getBoundingClientRect(),
      cr = c.getBoundingClientRect(); return r.left >= cr.left && r.right <= cr.right + 1 && b.scrollWidth <= b.clientWidth + 1; }),
    railBelowGames: rail[0].getBoundingClientRect().top >=
      document.querySelector('.candy-games').getBoundingClientRect().bottom - 1,
    railHeights: rail.map(c => Math.round(c.getBoundingClientRect().height)),
    duck: (() => { const img = document.querySelector('.candy-card.reward .candy-reward-img');
      const card = document.querySelector('.candy-card.reward').getBoundingClientRect();
      const r = img.getBoundingClientRect(), b = document.querySelector('#candyRandom').getBoundingClientRect();
      return { src: img.getAttribute('src'), natural: [img.naturalWidth, img.naturalHeight],
        ratio: r.width / r.height, w: Math.round(r.width),
        inside: r.left >= card.left && r.right <= card.right + 1 && r.top >= card.top && r.bottom <= card.bottom + 1,
        btnInside: b.left >= card.left && b.right <= card.right + 1 && b.bottom <= card.bottom + 1,
        noOverlap: r.right <= b.left + 1 || r.bottom <= b.top + 1 || b.right <= r.left + 1 }; })(),
    catsVisible: [...document.querySelectorAll('.candy-cat')].every(c => {
      const r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }),
    navEqual: Math.max(...navBtns.map(r => r.width)) - Math.min(...navBtns.map(r => r.width)) <= 2 &&
      new Set(navBtns.map(r => Math.round(r.height))).size === 1,
    topbarH: document.querySelector('.topbar').getBoundingClientRect().height,
    modeBtnsWide: [...document.querySelectorAll('#playModeSeg button')]
      .every(b => b.getBoundingClientRect().width >= 120),
    order: ['.modebar', '.packbar', '.themebar']
      .map(s => document.querySelector(s).getBoundingClientRect().top + scrollY),
  };
});
check('移动端游戏2列全宽', geo.cols === 2 && geo.cardW >= 150, JSON.stringify(geo));
check('卡片图4/3完整显示', geo.sceneRatio > 1.28 && geo.sceneRatio < 1.39, String(geo.sceneRatio));
check('标题一行按钮完整', geo.titlesOneLine && geo.btnsFit);
check('三卡在游戏下方紧凑', geo.railBelowGames &&
  geo.railHeights[0] <= 175 && geo.railHeights.slice(1).every(h => h <= 150),
  JSON.stringify(geo.railHeights));
check('随机奖励局双鸭图完整显示不裁切', (geo.duck.src === 'park-assets/ref-ducks.webp' || geo.duck.src.startsWith('blob:')) &&
  geo.duck.natural[0] === 512 && geo.duck.natural[1] === 512 &&
  geo.duck.ratio > 0.98 && geo.duck.ratio < 1.02 && geo.duck.w >= 110 &&
  geo.duck.inside && geo.duck.btnInside && geo.duck.noOverlap, JSON.stringify(geo.duck));
check('分类条六项全可见', geo.catsVisible);
check('底栏四项等宽对齐', geo.navEqual);
check('顶栏不堆叠', geo.topbarH <= 112, String(geo.topbarH));
check('模式按钮不竖排', geo.modeBtnsWide);
check('模式→知识包→主题顺序', geo.order[0] < geo.order[1] && geo.order[1] < geo.order[2],
  JSON.stringify(geo.order));
await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await sleep(400);
check('滚到底内容不被底栏遮', await page.evaluate(() => {
  const foot = document.querySelector('.foot-note').getBoundingClientRect();
  const nav = document.querySelector('.candy-nav').getBoundingClientRect();
  return foot.bottom <= nav.top - 8;
}));
await page.evaluate(() => document.querySelector('.candy-rail').scrollIntoView({ block: 'center' }));
await sleep(400);
await page.screenshot({ path: '/tmp/candy-mobile-rail.png' });
/* 320 窄屏 + 网页/移动模式在手机上都不挤压 */
for (const [w, mode] of [[320, null], [390, 'web'], [390, 'mobile']]) {
  const p = await newPage(w, 844);
  await p.waitForFunction(() => document.querySelector('.candy-reward-img').naturalWidth > 0).catch(() => {});
  if (mode) { await p.click(`#modeSeg button[data-mode="${mode}"]`); await sleep(400); }
  const g = await p.evaluate(() => {
    const cards = [...document.querySelectorAll('#gameGrid .card')].filter(c => c.style.display !== 'none');
    return { cols: new Set(cards.slice(0, 6).map(c => Math.round(c.getBoundingClientRect().x))).size,
      cardW: Math.round(cards[0].getBoundingClientRect().width),
      docW: document.documentElement.scrollWidth, vw: innerWidth,
      catsVisible: [...document.querySelectorAll('.candy-cat')].every(c => {
        const r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }),
      duckFit: (() => { const img = document.querySelector('.candy-reward-img');
        const card = document.querySelector('.candy-card.reward').getBoundingClientRect();
        const r = img.getBoundingClientRect(), b = document.querySelector('#candyRandom').getBoundingClientRect();
        return img.naturalWidth > 0 && r.left >= card.left && r.right <= card.right + 1 &&
          b.right <= card.right + 1 && (b.right <= r.left + 1 || r.bottom <= b.top + 1); })() };
  });
  check(`${w}px${mode ? ' ' + mode + '模式' : ''} 2列无溢出`,
    g.cols === 2 && g.cardW >= 120 && g.docW <= g.vw + 1 && g.catsVisible && g.duckFit, JSON.stringify(g));
  await p.context().close();
}
await page.evaluate(() => scrollTo(0, 0)); await sleep(300);
await page.screenshot({ path: '/tmp/candy-mobile.png' });
const desk = await newPage(1280, 900);
check('桌面无横向溢出', await desk.evaluate(() =>
  document.documentElement.scrollWidth <= window.innerWidth + 1));
check('桌面双鸭图完整居中按钮不重叠', await desk.evaluate(() => {
  const img = document.querySelector('.candy-reward-img');
  const card = document.querySelector('.candy-card.reward').getBoundingClientRect();
  const r = img.getBoundingClientRect(), b = document.querySelector('#candyRandom').getBoundingClientRect();
  return img.naturalWidth === 512 && Math.abs(r.width / r.height - 1) < 0.02 && r.width >= 200 &&
    r.left >= card.left && r.right <= card.right + 1 && r.bottom <= b.top + 1 &&
    b.left >= card.left && b.right <= card.right + 1;
}));
await desk.evaluate(() => document.querySelector('.candy-rail').scrollIntoView({ block: 'center' }));
await sleep(400);
await desk.screenshot({ path: '/tmp/candy-desktop-rail.png' });
await desk.evaluate(() => scrollTo(0, 0)); await sleep(300);
await desk.screenshot({ path: '/tmp/candy-desktop.png' });
await desk.click('#candyRandom'); await sleep(600);
check('随机开局按钮可用', await desk.evaluate(() =>
  !document.querySelector('#gameView').classList.contains('hidden')));
check('无页面错误', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(`candy-style: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
