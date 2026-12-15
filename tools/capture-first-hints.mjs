// B-TRIO-007 第二阶段：首次套印／首次彩绘就地提示的实际渲染、交互与可访问性自检
// 用法：node tools/capture-first-hints.mjs --url http://127.0.0.1:4187/ [--out 验证记录/就地提示]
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
const outDir = path.resolve(pkgRoot, value('--out', '验证记录/就地提示'));
await mkdir(outDir, { recursive: true });

const PRINT_HINT = '拖动色版，让颜色对齐墨线；点“试印”检查，再确认印色。';
const PAINT_HINT = '在圈出的地方拖动，颜色会沿着笔触出现。需要帮助时，可以补齐当前区域。';
const LEGACY_PRINT_HELP = '拖动纸上的色版，或用下方箭头微调。';
const WORK_KEY = 'jincai-ruhua:v2:work:' + encodeURIComponent('lotus-and-carp');

const playwrightUrl = process.env.PLAYWRIGHT_MODULE_URL ||
  'playwright';
const executablePath = process.env.BROWSER_EXECUTABLE_PATH ||
  ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe']
    .find(p => fs.existsSync(p));
const { chromium } = await import(playwrightUrl);

const report = {
  buildId: CURRENT_BUILD_ID, taskId: 'EXPERIENCE-UX01', stage: 'first-hints',
  startedAt: new Date().toISOString(), base, browser: '', node: process.version,
  screens: [], checks: [], pageErrors: [], consoleErrors: [], externalRequests: [],
};
const browser = await chromium.launch({ executablePath, headless: true,
  args: ['--disable-background-networking', '--disable-component-update', '--no-first-run'] });
report.browser = browser.version();

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function open(viewport) {
  const options = viewport.width === 390
    ? { viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
    : { viewport, deviceScaleFactor: 1 };
  const ctx = await browser.newContext({ ...options, reducedMotion: 'reduce' });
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
  return { page, ctx };
}

async function seed(page, targetPhase) {
  await page.evaluate(async ({ targetPhase }) => {
    const id = 'lotus-and-carp';
    sessionStorage.removeItem('jincai-ruhua:v2:work:' + encodeURIComponent(id));
    sessionStorage.removeItem('jincai-ruhua:v2:nav');
    const { artworks } = await import('/content/catalog.mjs');
    const { createEngine } = await import('/src/app/engine.mjs');
    const content = artworks.find(item => item.artworkId === id);
    const engine = createEngine({ content });
    for (const type of ['START', 'PRINT_LINE']) { if(!engine.dispatch({type}).ok) throw Error('Seed failed: '+type); }
    if (targetPhase === 'painting') {
      for (let i = 0; i < 2; i += 1) {
        engine.dispatch({ type: 'ALIGN' });
        engine.dispatch({ type: 'TRIAL' });
        engine.dispatch({ type: 'CONFIRM' });
      }
      if(!engine.dispatch({type:'ENTER_PAINTING'}).ok) throw Error('Seed handoff failed');
    }
    sessionStorage.setItem('jincai-ruhua:v2:nav', JSON.stringify({ schemaVersion: '2', view: 'artwork', artworkId: id }));
  }, { targetPhase });
  await page.reload();
  await page.locator('.wb').waitFor();
  await page.waitForFunction(expected => document.querySelector('#app')?.dataset.phase === expected,
    targetPhase === 'painting' ? 'painting' : 'plate-1');
}

const box = element => {
  const r = element.getBoundingClientRect();
  return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), width: +r.width.toFixed(1), height: +r.height.toFixed(1), bottom: +r.bottom.toFixed(1) };
};

async function inspectHint(page, kind) {
  return page.evaluate(kind => {
    const hint = document.querySelector('.wb-first-hint');
    const text = hint?.querySelector('.wb-first-hint-text')?.textContent?.trim().replace(/\s+/g, '') || null;
    const controlStyle = hint ? getComputedStyle(hint) : null;
    const dismiss = hint?.querySelector('.wb-hint-dismiss');
    const rect = hint?.getBoundingClientRect();
    return {
      kind,
      exists: Boolean(hint),
      text,
      ariaLabel: hint?.getAttribute('aria-label') || null,
      inControls: Boolean(hint?.closest('.wb-controls')),
      inFigure: Boolean(hint?.closest('.wb-figure')),
      feedback: document.querySelector('.wb-proof')?.textContent?.trim() || '',
      borderInlineStart: controlStyle ? { width: controlStyle.borderInlineStartWidth, color: controlStyle.borderInlineStartColor } : null,
      background: controlStyle?.backgroundColor || null,
      box: rect ? { x: +rect.x.toFixed(1), y: +rect.y.toFixed(1), width: +rect.width.toFixed(1), height: +rect.height.toFixed(1), bottom: +rect.bottom.toFixed(1) } : null,
      viewport: { width: innerWidth, height: innerHeight },
      inFirstScreen: rect ? rect.top >= 0 && rect.bottom <= innerHeight : null,
      dismiss: dismiss ? { text: dismiss.textContent.trim(), tag: dismiss.tagName } : null,
      compactHelp: [...document.querySelectorAll('.wb-help')].map(node => node.textContent.trim()),
      overflowX: document.documentElement.scrollWidth > innerWidth,
      startButtonBox: (() => {
        const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === '完成此处');
        if (!button) return null;
        const r = button.getBoundingClientRect();
        return { y: +r.y.toFixed(1), bottom: +r.bottom.toFixed(1), height: +r.height.toFixed(1) };
      })(),
    };
  }, kind);
}

async function storageAudit(page) {
  return page.evaluate(key => {
    const raw = sessionStorage.getItem(key);
    if (!raw) return { raw: null, keys: null };
    const data = JSON.parse(raw);
    return { keys: Object.keys(data), phase: data.phase, activeRegion: data.activeRegion, paintRegions: data.paintRegions, data, raw };
  }, WORK_KEY);
}

const viewports = [
  { name: 'desktop-1366x768', viewport: { width: 1366, height: 768 } },
  { name: 'mobile-390x844', viewport: { width: 390, height: 844 } },
  { name: 'narrow-320x720', viewport: { width: 320, height: 720 } },
];

for (const item of viewports) {
  const { page, ctx } = await open(item.viewport);
  // 首次套印
  await seed(page, 'plate-1');
  const printHint = await inspectHint(page, 'print');
  report.screens.push({ name: item.name + '-print-hint', ...printHint });
  await page.screenshot({ path: path.join(outDir, `首次套印-${item.name}.png`) });
  report.checks.push({
    name: `${item.name}-print-hint-visible-exact`,
    result: printHint.exists && printHint.text === PRINT_HINT && printHint.inControls && printHint.borderInlineStart?.width !== '0px' ? 'passed' : 'failed',
    detail: printHint,
  });
  report.checks.push({
    name: `${item.name}-print-initial-feedback-explains-trial`,
    result: printHint.feedback.includes('请先试印') ? 'passed' : 'failed',
    detail: { feedback: printHint.feedback },
  });
  report.checks.push({
    name: `${item.name}-print-no-legacy-duplicate`,
    result: !printHint.compactHelp.includes(LEGACY_PRINT_HELP) ? 'passed' : 'failed',
    compactHelp: printHint.compactHelp,
  });
  if (item.name === 'desktop-1366x768') {
    await page.getByRole('button', { name: '素笺', exact: true }).click();
    await delay(150);
    report.screens.push({ name: item.name + '-print-hint-plain', ...(await inspectHint(page, 'print-plain')) });
    await page.screenshot({ path: path.join(outDir, `首次套印-素笺-${item.name}.png`) });
    await page.getByRole('button', { name: '金笺', exact: true }).click();
  }
  // 关闭后的提示在同页运行中不随工序切换重新出现。
  const printBeforeDismiss=await storageAudit(page);
  await page.getByRole('button',{name:'知道了',exact:true}).click();
  const printAfterDismiss=await storageAudit(page);
  report.checks.push({name:item.name+'-print-dismiss-keeps-progress',result:JSON.stringify(printBeforeDismiss.data)===JSON.stringify(printAfterDismiss.data)?'passed':'failed'});
  await page.getByRole('button', { name: '辅助对齐', exact: true }).click();
  const afterAlignFeedback = (await inspectHint(page, 'plate-1-after-align')).feedback;
  report.checks.push({
    name: `${item.name}-print-feedback-returns-after-interaction`,
    result: afterAlignFeedback.includes('请先试印') ? 'passed' : 'failed',
    detail: { feedback: afterAlignFeedback },
  });
  await page.getByRole('button', { name: '试印', exact: true }).click();
  await page.getByRole('button', { name: '确认印色', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.phase === 'plate-2');
  await page.locator('.wb').waitFor();
  const plate2 = await inspectHint(page, 'plate-2');
  report.checks.push({
    name: `${item.name}-plate2-no-first-hint`,
    result: !plate2.exists && plate2.compactHelp.some(text => text.includes('辅助对齐只移动当前色版')) ? 'passed' : 'failed',
    detail: plate2,
  });
  // 完成第二层，进入首次彩绘
  await page.getByRole('button', { name: '辅助对齐', exact: true }).click();
  await page.getByRole('button', { name: '试印', exact: true }).click();
  await page.getByRole('button', { name: '确认印色', exact: true }).click();
  await page.getByRole('button',{name:'开始彩绘',exact:true}).click();
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.phase === 'painting');
  await page.locator('.wb-paint-hit').waitFor();
  const paintHint = await inspectHint(page, 'paint');
  const storageBefore = await storageAudit(page);
  report.screens.push({ name: item.name + '-paint-hint', ...paintHint });
  await page.screenshot({ path: path.join(outDir, `首次彩绘-${item.name}.png`) });
  report.checks.push({
    name: `${item.name}-paint-hint-visible-exact-dismissible`,
    result: paintHint.exists && paintHint.text === PAINT_HINT && (paintHint.inControls || paintHint.inFigure) && paintHint.dismiss?.text === '知道了' ? 'passed' : 'failed',
    detail: paintHint,
  });
  report.checks.push({
    name: `${item.name}-region-progress-shape`,
    result: Array.isArray(storageBefore.paintRegions) && !Object.hasOwn(storageBefore.data,'paintCounts') ? 'passed' : 'failed',
    detail: storageBefore,
  });
  // 键盘关闭提示（桌面用键盘，其余用点击）
  if (item.name === 'desktop-1366x768') {
    await page.getByRole('button', { name: '知道了', exact: true }).focus();
    await page.keyboard.press('Enter');
  } else {
    await page.getByRole('button', { name: '知道了', exact: true }).click();
  }
  await delay(120);
  const afterDismiss = await inspectHint(page, 'paint-dismissed');
  const paintAfterDismiss=await storageAudit(page);
  report.checks.push({name:item.name+'-paint-dismiss-keeps-progress',result:JSON.stringify(storageBefore.data)===JSON.stringify(paintAfterDismiss.data)?'passed':'failed'});
  report.screens.push({ name: item.name + '-paint-hint-dismissed', ...afterDismiss });
  await page.screenshot({ path: path.join(outDir, `首次彩绘-已略过-${item.name}.png`) });
  report.checks.push({
    name: `${item.name}-paint-hint-dismiss-restores-compact-help`,
    result: !afterDismiss.exists && afterDismiss.compactHelp.some(text => text.includes('在圈出的地方拖动')) ? 'passed' : 'failed',
    detail: afterDismiss,
  });
  // 刷新后提示会再次出现（不新增存档字段的预期行为）
  await page.reload();
  await page.locator('.wb').waitFor();
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.phase === 'painting');
  await page.locator('.wb-paint-hit').waitFor();
  const afterReload = await inspectHint(page, 'paint-after-reload');
  report.checks.push({
    name: `${item.name}-paint-hint-not-persisted`,
    result: afterReload.exists ? 'passed' : 'failed',
    note: '不新增存档字段：刷新后首次提示按新会话再次出现。',
    detail: afterReload,
  });
  // 提示可略过后，彩绘仍可推进
  await page.getByRole('button', { name: '知道了', exact: true }).click();
  await page.getByRole('button', { name: '帮我补齐此处', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.phase === 'painting');
  const afterPaint = await storageAudit(page);
  report.checks.push({
    name: `${item.name}-paint-still-works-after-dismiss`,
    result: afterPaint.paintRegions?.[0]?.confirmed === true && afterPaint.activeRegion === 1 ? 'passed' : 'failed',
    detail: afterPaint,
  });
  await ctx.close();
}

report.finishedAt = new Date().toISOString();
report.summary = {
  checks: report.checks.map(check => ({ name: check.name, result: check.result })),
  failed: report.checks.filter(check => check.result === 'failed').length,
  pageErrors: report.pageErrors.length, consoleErrors: report.consoleErrors.length, externalRequests: report.externalRequests.length,
};
await writeFile(path.join(outDir, '就地提示自检.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
await browser.close();
for (const check of report.checks) console.log(`${check.result === 'passed' ? 'PASS' : 'FAIL'} ${check.name}`);
console.log(`ERRORS page=${report.pageErrors.length} console=${report.consoleErrors.length} external=${report.externalRequests.length}`);
console.log('REPORT ' + path.join(outDir, '就地提示自检.json'));
process.exitCode = report.summary.failed === 0 && !report.pageErrors.length && !report.consoleErrors.length && !report.externalRequests.length ? 0 : 1;
