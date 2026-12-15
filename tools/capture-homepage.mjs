// B-TRIO-007 首页样稿：实际渲染截图与首页自检
// 用法：node tools/capture-homepage.mjs [--url http://127.0.0.1:4187/] [--out <目录>]
import fs from 'node:fs';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CURRENT_BUILD_ID } from './build-files.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const value = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const base = (value('--url', process.env.TEST_URL || 'http://127.0.0.1:4187/')).replace(/\/?$/, '/');
const outDir = path.resolve(pkgRoot, value('--out', '../../screenshots'));
await mkdir(outDir, { recursive: true });

const playwrightUrl = process.env.PLAYWRIGHT_MODULE_URL ||
  'playwright';
const executablePath = process.env.BROWSER_EXECUTABLE_PATH ||
  ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe']
    .find(p => fs.existsSync(p));
if (!executablePath) throw new Error('未找到 Microsoft Edge。');
const { chromium } = await import(playwrightUrl);

const report = {
  buildId: CURRENT_BUILD_ID, taskId: 'EXPERIENCE-UX01', stage: 'homepage',
  startedAt: new Date().toISOString(), base, executablePath,
  browser: '', node: process.version, screens: [], checks: [], pageErrors: [], consoleErrors: [], externalRequests: [],
};

const browser = await chromium.launch({ executablePath, headless: true,
  args: ['--disable-background-networking', '--disable-component-update', '--no-first-run'] });
report.browser = browser.version();

async function open(contextOptions, name) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, reducedMotion: 'reduce', ...contextOptions });
  await ctx.route('**/*', route => {
    if (new URL(route.request().url()).origin === new URL(base).origin) return route.continue();
    report.externalRequests.push(route.request().url());
    return route.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => report.pageErrors.push(String(error)));
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('ERR_FAILED')) report.consoleErrors.push(msg.text());
  });
  await page.goto(base, { waitUntil: 'load' });
  await page.locator('.gallery-start').waitFor();
  const opening = page.getByRole('button', { name: '开卷', exact: true });
  if (await opening.isVisible()) await opening.click();
  return { page, ctx, name };
}

const metrics = page => page.evaluate(() => {
  const q = selector => document.querySelector(selector);
  const box = element => {
    if (!element) return null;
    const r = element.getBoundingClientRect();
    return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), width: +r.width.toFixed(1), height: +r.height.toFixed(1), bottom: +r.bottom.toFixed(1) };
  };
  return {
    viewport: { width: innerWidth, height: innerHeight },
    document: { scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    theme: document.documentElement.dataset.theme,
    opening: {
      box: box(q('.gallery-title')),
      title: q('.gallery-title')?.textContent?.trim(),
      titleFont: q('.gallery-title') ? getComputedStyle(q('.gallery-title')).fontSize : null,
    },
    artwork: {
      title: q('.gallery h2')?.textContent?.trim(),
      titleBox: box(q('.gallery h2')),
      titleFont: q('.gallery h2') ? getComputedStyle(q('.gallery h2')).fontSize : null,
      figureBox: box(q('.gallery-artwork')),
      imageLoaded: Boolean(q('.gallery-mount img')?.complete && q('.gallery-mount img')?.naturalWidth),
    },
    selection: { box: box(q('.gallery-selection')) },
    intro: { box: box(q('.gallery-intro')), text: q('.gallery-intro')?.textContent?.trim() },
    progress: { text: q('.gallery-progress')?.textContent?.trim() },
    start: { text: q('.gallery-start')?.textContent?.trim(), box: box(q('.gallery-start')), inFirstScreen: q('.gallery-start')?.getBoundingClientRect().bottom <= innerHeight },
    domOrder: [...document.querySelector('.gallery')?.children || []].map(node => node.className),
  };
});

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function capture(viewportName, contextOptions, files) {
  const { page, ctx } = await open(contextOptions, viewportName);
  const data = await metrics(page);
  report.screens.push({ name: viewportName, ...data });
  if(data.viewport.width>=1280 && data.viewport.height>=720) {
    const rect=data.start.box;
    report.checks.push({name:viewportName+'-entry-visible-with-16px-gap',result:rect && rect.y>=0 && rect.bottom<=data.viewport.height-16 && rect.x>=0 && rect.x+rect.width<=data.viewport.width?'passed':'failed',detail:data.start});
  }
  await page.screenshot({ path: path.join(outDir, files.viewport) });
  await page.screenshot({ path: path.join(outDir, files.full), fullPage: true });
  // 素笺（plain）主题对照
  await page.getByRole('button', { name: '素笺', exact: true }).click();
  await delay(150);
  report.screens.push({ name: viewportName + '-plain', ...(await metrics(page)) });
  await page.screenshot({ path: path.join(outDir, files.plain) });
  await page.getByRole('button', { name: '金笺', exact: true }).click();
  await ctx.close();
}

await capture('desktop-1366x768', { viewport: { width: 1366, height: 768 } }, {
  viewport: '01-首页-1366x768.png', full: '01-首页-1366x768-整页.png', plain: '01b-首页-素笺-1366x768.png',
});
for(const viewport of [{width:1280,height:720},{width:1440,height:900}]) {
  const key=viewport.width+'x'+viewport.height;
  await capture('desktop-'+key,{viewport},{viewport:'首页-'+key+'.png',full:'首页-'+key+'-整页.png',plain:'首页-素笺-'+key+'.png'});
}
await capture('mobile-390x844', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, {
  viewport: '02-首页-390x844.png', full: '02-首页-390x844-整页.png', plain: '02b-首页-素笺-390x844.png',
});

// 320×720 窄屏兜底：只测文字与操作可达性，不并入两张正式样稿截图
{
  const { page, ctx } = await open({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true });
  const data = await metrics(page);
  report.screens.push({ name: 'sanity-320x720', ...data });
  report.checks.push({
    name: '320x720-no-horizontal-overflow',
    result: data.horizontalOverflow ? 'failed' : 'passed',
    viewport: data.viewport, scrollWidth: data.document.scrollWidth,
    startInFirstScreen: data.start.inFirstScreen,
  });
  await ctx.close();
}

// 三幅画均可切换并从首页开始；未开始／进行中／成画入口文案
{
  const { page, ctx } = await open({ viewport: { width: 1366, height: 768 } });

  // 未开始文案（在任何进入动作之前）
  const idle = (await page.locator('.gallery-start').textContent()).trim();
  const idleProgress = (await page.locator('.gallery-progress').textContent()).trim();
  report.checks.push({ name: 'idle-start-label-is-开始制作', result: idle === '开始制作' ? 'passed' : 'failed', actual: idle, progress: idleProgress });

  const ids = [
    { id: 'lotus-and-carp', title: '莲年有余' },
    { id: 'peony-and-bird', title: '牡丹花鸟' },
    { id: 'spring-children', title: '新春童趣' },
  ];
  const entries = [];
  for (const item of ids) {
    await page.locator('.gallery-choice').filter({ has: page.locator(`input[value="${item.id}"]`) }).click();
    await delay(120);
    const title = (await page.locator('.gallery h2').textContent()).trim();
    const startText = (await page.locator('.gallery-start').textContent()).trim();
    await page.locator('.gallery-start').click();
    await page.getByRole('button',{name:'印出线稿',exact:true}).waitFor();
    const view = await page.evaluate(() => ({ view: document.querySelector('#app').dataset.view, phase: document.querySelector('#app').dataset.phase }));
    await page.getByRole('button', { name: '返回选画', exact: true }).click();
    await page.locator('.gallery-start').waitFor();
    entries.push({ id: item.id, expectedTitle: item.title, title, startText, enteredView: view.view, enteredPhase: view.phase, introVisibleAfterReturn: await page.locator('.gallery-title').isVisible() });
  }
  report.checks.push({ name: 'three-artworks-switch-and-enter-from-homepage', result: entries.every(e => e.title === e.expectedTitle && e.enteredView === 'artwork' && e.enteredPhase==='line' && e.introVisibleAfterReturn) ? 'passed' : 'failed', entries });
  await ctx.close();

  // 进行中／成画入口：每种状态使用全新会话，只保留该状态
  const labels = [];
  for (const viewport of [{width:1280,height:720},{width:1366,height:768},{width:1440,height:900}]) for (const kind of ['printing', 'painting', 'complete']) {
    const state = await open({ viewport });
    const seeded = await state.page.evaluate(async ({ id, kind }) => {
      sessionStorage.removeItem('jincai-ruhua:v2:work:' + encodeURIComponent(id));
      sessionStorage.removeItem('jincai-ruhua:v2:nav');
      const { artworks } = await import('/content/catalog.mjs');
      const { createEngine } = await import('/src/app/engine.mjs');
      const content = artworks.find(x => x.artworkId === id);
      const engine = createEngine({ content });
      const action=type=>{if(!engine.dispatch({type}).ok) throw Error('Seed failed: '+type);};
      action('START');
      if(kind!=='printing') {
        action('PRINT_LINE');
        for(let i=0;i<2;i++) for(const type of ['ALIGN','TRIAL','CONFIRM']) action(type);
        if(kind==='complete') for(const type of ['ENTER_PAINTING','ASSIST_REGION','NEXT_REGION','ASSIST_REGION','VIEW_RESULT']) action(type);
      }
      sessionStorage.setItem('jincai-ruhua:v2:nav', JSON.stringify({ schemaVersion: '2', view: 'gallery', artworkId: id }));
      return engine.snapshot.phase;
    }, { id: 'lotus-and-carp', kind });
    await state.page.reload();
    await state.page.locator('.gallery-start').waitFor();
    const label = (await state.page.locator('.gallery-start').textContent()).trim();
    const progress = (await state.page.locator('.gallery-progress').textContent()).trim();
    const openingVisible = await state.page.locator('.gallery-title').isVisible();
    const entry=await metrics(state.page);
    const rect=entry.start.box;
    labels.push({kind,viewport,seededPhase:seeded,label,progress,openingVisible,entryGap:viewport.height-rect.bottom,entryVisible:rect.y>=0&&rect.bottom<=viewport.height-16});
    await state.page.screenshot({path:path.join(outDir,kind+'-'+viewport.width+'x'+viewport.height+'.png')});
    await state.ctx.close();
  }
  report.checks.push({ name: 'resume-and-result-entries-on-homepage', result: labels.every(l => l.label === {printing:'继续套印',painting:'继续彩绘',complete:'查看成画'}[l.kind] && l.openingVisible && l.entryVisible) ? 'passed' : 'failed', entries: labels });
}

// 键盘：Tab 可达主按钮与三幅选择，Enter 进入
{
  const { page, ctx } = await open({ viewport: { width: 1366, height: 768 } });
  const reachable = [];
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const a = document.activeElement;
      return { text: (a?.textContent || '').trim().slice(0, 24), tag: a?.tagName, cls: a?.className, value: a?.value };
    });
    reachable.push(info);
    if (info.tag === 'BUTTON' && info.text === '开始制作') break;
  }
  const startFocused = reachable.some(x => x.tag === 'BUTTON' && x.text === '开始制作');
  await page.keyboard.press('Enter');
  await page.getByRole('button',{name:'印出线稿',exact:true}).waitFor();
  const entered = await page.evaluate(() => document.querySelector('#app').dataset.view);
  report.checks.push({ name: 'keyboard-tab-to-start-and-enter', result: startFocused && entered === 'artwork' ? 'passed' : 'failed', startFocused, entered });
  await ctx.close();
}

report.finishedAt = new Date().toISOString();
report.summary = {
  screens: report.screens.length,
  checks: report.checks.map(c => ({ name: c.name, result: c.result })),
  pageErrors: report.pageErrors.length,
  consoleErrors: report.consoleErrors.length,
  externalRequests: report.externalRequests.length,
};
await writeFile(path.join(outDir, 'capture-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
await browser.close();

for (const check of report.checks) console.log(`${check.result === 'passed' ? 'PASS' : 'FAIL'} ${check.name}`);
for (const screen of report.screens) {
  console.log(`SCREEN ${screen.name}: ${screen.viewport.width}x${screen.viewport.height} scroll=${screen.document.scrollWidth}x${screen.document.scrollHeight} overflowX=${screen.horizontalOverflow} startInFirstScreen=${screen.start.inFirstScreen} start="${screen.start.text}" opening="${screen.opening.title}"`);
}
console.log(`ERRORS page=${report.pageErrors.length} console=${report.consoleErrors.length} external=${report.externalRequests.length}`);
console.log('REPORT ' + path.join(outDir, 'capture-report.json'));
process.exitCode = report.checks.every(c => c.result === 'passed') && !report.pageErrors.length && !report.consoleErrors.length && !report.externalRequests.length ? 0 : 1;
