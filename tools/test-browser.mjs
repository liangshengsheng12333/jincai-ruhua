import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CURRENT_BUILD_ID } from './build-files.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const value = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const reportDir = path.resolve(pkgRoot, value('--output-dir', '验证记录'));
const selectedCheck = value('--check', '');
const screenshotDir = path.join(reportDir, 'screenshots');
const browserReportPath = path.join(reportDir, 'browser-results.json');
const selfTestReportPath = path.join(reportDir, '自测记录.json');

async function resolvePlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE_URL,
    'playwright',
  ].filter(Boolean);
  for (const spec of candidates) {
    try {
      return await import(spec);
    } catch {
      // try next
    }
  }
  throw new Error(
    '未找到 Playwright。请设置 PLAYWRIGHT_MODULE_URL 指向 playwright/index.mjs，或在环境中安装 playwright。',
  );
}

function resolveBrowserExecutable() {
  const candidates = [
    process.env.BROWSER_EXECUTABLE_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  for (const exe of candidates) {
    if (fs.existsSync(exe)) return exe;
  }
  return undefined;
}

async function startLocalWorkbench() {
  if (process.env.TEST_URL) {
    return { url: process.env.TEST_URL, close: async () => {} };
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['tools/start.mjs', '--port', '0'], {
      cwd: pkgRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`启动超时：${output}`));
    }, 10000);
    child.stdout.on('data', chunk => {
      output += chunk.toString('utf8');
      const match = output.match(/READY\s+(http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve({
          url: match[1],
          close: async () => {
            child.kill('SIGINT');
          },
        });
      }
    });
    child.stderr.on('data', chunk => {
      output += chunk.toString('utf8');
    });
    child.on('exit', code => {
      clearTimeout(timer);
      reject(new Error(`服务提前退出 (${code})：${output}`));
    });
  });
}

const { chromium } = await resolvePlaywright();
const executablePath = resolveBrowserExecutable();
const server = await startLocalWorkbench();
const base = server.url;

await mkdir(screenshotDir, { recursive: true });

const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  headless: true,
  args: ['--disable-background-networking', '--disable-component-update', '--no-first-run'],
});

const keys = id => `jincai-ruhua:v2:work:${id}`;
const ids = ['lotus-and-carp', 'peony-and-bird', 'spring-children'];

const record = {
  buildId: CURRENT_BUILD_ID,
  startedAt: new Date().toISOString(),
  browser: browser.version(),
  executablePath: executablePath ?? 'playwright-default',
  node: process.version,
  base,
  mode: 'Headless Chromium-family browser; actual version and executable recorded above. Simulated mouse, keyboard and touch; external app requests blocked.',
  requestedCheck: selectedCheck || null,
  scope: selectedCheck ? 'targeted development check; not full release acceptance' : 'browser regression; see per-check environment limitations',
  checks: [],
  pageErrors: [],
  consoleErrors: [],
  externalRequests: [],
};

const btn = (p, name) => p.getByRole('button', { name, exact: true });
const phase = (p, v) => p.waitForFunction(expected => document.querySelector('#app')?.dataset.phase === expected, v);
const state = (p, id = ids[0]) => p.evaluate(k => JSON.parse(sessionStorage.getItem(k)), keys(id));

async function pageFor(options = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    reducedMotion: 'reduce',
    ...options,
  });
  await ctx.route('**/*', r => {
    if (new URL(r.request().url()).origin === new URL(base).origin) return r.continue();
    record.externalRequests.push(r.request().url());
    return r.abort();
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', e => record.pageErrors.push(String(e)));
  p.on('console', msg => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!text.includes('ERR_FAILED')) record.consoleErrors.push(text);
    }
  });
  await p.goto(base);
  await p.locator('.gallery-start').waitFor();
  const opening = btn(p, '开卷');
  if (await opening.isVisible()) {
    await opening.press('Enter');
    await opening.waitFor({ state: 'hidden' });
  }
  return p;
}

async function openSessionTools(page) {
  const menu = page.locator('.session-tools');
  if (!await menu.evaluate(element => element.open)) await menu.locator('summary').click();
}

async function select(p, id) {
  await p.locator('.gallery-choice').filter({ has: p.locator(`input[value="${id}"]`) }).click();
  assert.equal(await p.locator(`input[value="${id}"]`).isChecked(), true);
}

async function enter(p, id = ids[0]) {
  await select(p, id);
  await p.locator('.gallery-start').click();
  await btn(p, '印出线稿').waitFor();
  assert.equal((await state(p,id)).phase,'line');
}

async function toPlate(p, id = ids[0]) {
  await enter(p, id);
  await btn(p, '印出线稿').click();
  await btn(p, '辅助对齐').waitFor();
}

async function print(p, nonzero = false) {
  await btn(p, '辅助对齐').click();
  if (nonzero) await btn(p, '向右微调').click();
  await btn(p, '试印').click();
  await btn(p, '确认印色').click();
}

async function toPaint(p, id = ids[0], nonzero = false) {
  await toPlate(p, id);
  await print(p, nonzero);
  await phase(p, 'plate-2');
  await print(p, nonzero);
  assert.equal((await state(p,id)).phase,'plate-2');
  await btn(p,'开始彩绘').click();
  await phase(p, 'painting');
  await btn(p, '帮我补齐此处').waitFor();
}

async function finish(p) {
  await btn(p, '帮我补齐此处').click();
  await btn(p, '下一处').click();
  await btn(p, '帮我补齐此处').click();
  assert.equal(await p.locator('#app').getAttribute('data-phase'),'painting');
  await btn(p, '看看成画').click();
  await phase(p, 'complete');
  await btn(p, '保存作品卡').waitFor();
}

async function paintPoint(p,id=ids[0]) {
  await p.locator('.wb-paint-hit').waitFor();
  await p.locator('.wb-paint-hit').scrollIntoViewIfNeeded();
  const point=await p.evaluate(async id=>{
    const {artworks}=await import('/content/catalog.mjs');
    const {getPaintModel}=await import('/src/features/painting/model.mjs');
    const art=artworks.find(work=>work.artworkId===id).art;
    const saved=JSON.parse(sessionStorage.getItem('jincai-ruhua:v2:work:'+id));
    const region=getPaintModel(art).regions[saved.activeRegion-1];
    let local=region.pixels[0],distance=Infinity;
    for(const pixel of region.pixels) {
      const d=(pixel%region.width-region.width/2)**2+(Math.floor(pixel/region.width)-region.height/2)**2;
      if(d<distance){distance=d;local=pixel;}
    }
    return {x:(region.x+local%region.width+.5)/art.width,
      y:(region.y+Math.floor(local/region.width)+.5)/art.height,
      dx:Math.min(region.width,region.height)*.25/art.width};
  },id);
  const box=await p.locator('.wb-paint-hit-layer').boundingBox();
  return {x:box.x+box.width*point.x,y:box.y+box.height*point.y,dx:box.width*point.dx,relative:point};
}

async function saveCard(p,label,activate=locator=>locator.click()) {
  const pending=p.waitForEvent('download');
  await activate(btn(p,'保存作品卡'));
  const download=await pending;
  const folder=path.join(reportDir,'downloads');await mkdir(folder,{recursive:true});
  const destination=path.join(folder,label+'-'+download.suggestedFilename());
  await download.saveAs(destination);
  assert.equal(await download.failure(),null);
  const bytes=fs.readFileSync(destination);
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal(bytes.readUInt32BE(16),1600);assert.equal(bytes.readUInt32BE(20),2000);
  return {file:path.relative(reportDir,destination),width:1600,height:2000,visualInspection:false};
}

async function seed(p, id, kind = 'complete') {
  return p.evaluate(
    async ({ id, kind }) => {
      const { artworks } = await import('/content/catalog.mjs');
      const { createEngine } = await import('/src/app/engine.mjs');
      const c = artworks.find(x => x.artworkId === id);
      const e = createEngine({ content: c });
      for (const type of ['START', 'PRINT_LINE']) { if(!e.dispatch({type}).ok) throw Error('Seed failed: '+type); }
      if (kind !== 'plate-1') {
        for (let i = 0; i < 2; i += 1) {
          e.dispatch({ type: 'ALIGN' });
          e.dispatch({ type: 'TRIAL' });
          e.dispatch({ type: 'CONFIRM' });
        }
        e.dispatch({type:'ENTER_PAINTING'});
        if (kind === 'complete') {
          for(const type of ['ASSIST_REGION','NEXT_REGION','ASSIST_REGION','VIEW_RESULT']) {
            if(!e.dispatch({type}).ok) throw Error('Seed failed: '+type);
          }
        }
      }
      sessionStorage.setItem('jincai-ruhua:v2:nav', JSON.stringify({ schemaVersion: '2', view: 'artwork', artworkId: id }));
      return e.snapshot;
    },
    { id, kind },
  );
}

async function check(name, fn) {
  if (selectedCheck && name !== selectedCheck) return;
  const start = Date.now();
  let p;
  try {
    const details = await fn(x => {
      p = x;
    });
    record.checks.push({ name, result: 'passed', ms: Date.now() - start, details });
    console.log('PASS', name);
  } catch (e) {
    const item = { name, result: 'failed', ms: Date.now() - start, error: e.stack || String(e) };
    if (p) {
      try {
        const f = `failure-${record.checks.length}.png`;
        await p.screenshot({ path: path.join(screenshotDir, f), fullPage: true });
        item.screenshot = f;
        item.text = (await p.locator('body').innerText()).slice(0, 4000);
      } catch {
        // ignore screenshot error
      }
    }
    record.checks.push(item);
    console.log('FAIL', name, e.message);
  } finally {
    if (p) await p.context().close();
  }
}

try {
  // 1. Theme baseline & switch persistence (B-TRIO-002 visual baseline preserved)
  await check('theme-default-antique-and-switch-persistence', async use => {
    const p = await pageFor();
    use(p);
    const defaultTheme = await p.evaluate(() => document.documentElement.dataset.theme);
    assert.equal(defaultTheme, 'antique', 'Default theme must be antique (金笺)');
    await p.screenshot({ path: path.join(screenshotDir, '01-gallery-desktop.png'), fullPage: true });

    await btn(p, '素笺').click();
    const plainTheme = await p.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      stored: localStorage.getItem('jincai-ruhua:theme'),
    }));
    assert.equal(plainTheme.theme, 'plain');
    await p.screenshot({ path: path.join(screenshotDir, '01b-gallery-plain-desktop.png'), fullPage: true });

    await p.reload();
    await p.locator('.gallery-start').waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'plain');

    await btn(p, '金笺').click();
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'antique');
    return { defaultTheme, switchedToPlain: plainTheme.theme, restoredToAntique: 'antique' };
  });

  // 1b. Audio system toggle & persistence & probe verification
  await check('audio-system-toggle-persistence-and-zero-external', async use => {
    const p = await pageFor();
    use(p);

    const initState = await p.evaluate(() => window.__JINCAI_AUDIO_STATE__);
    assert.ok(initState, 'window.__JINCAI_AUDIO_STATE__ must exist');
    assert.equal(initState.externalRequests, 0, 'Audio external requests must be 0');
    assert.equal(typeof initState.muted, 'boolean', 'muted must be a boolean');

    const audioBtn = p.locator('.audio-switch__btn');
    assert.equal(await audioBtn.count(), 1, 'Audio switch button must be rendered');

    // Click to toggle
    const initialPressed = await audioBtn.getAttribute('aria-pressed');
    await audioBtn.click();
    const toggledPressed = await audioBtn.getAttribute('aria-pressed');
    assert.notEqual(initialPressed, toggledPressed, 'aria-pressed should toggle upon clicking');

    const toggledState = await p.evaluate(() => window.__JINCAI_AUDIO_STATE__);
    assert.equal(toggledState.externalRequests, 0, 'Zero external requests after audio click');

    // Test persistence across reload
    await p.reload();
    await p.locator('.gallery-start').waitFor();
    const reloadedPressed = await p.locator('.audio-switch__btn').getAttribute('aria-pressed');
    assert.equal(reloadedPressed, toggledPressed, 'Audio switch state must persist across reload');

    // Restore to initial state
    await p.locator('.audio-switch__btn').click();

    return {
      initialPressed,
      toggledPressed,
      persistedAfterReload: reloadedPressed,
      probeInitialized: initState.initialized,
      zeroExternalRequests: true,
    };
  });

  // 2. BTRIO-01: Cultural teaching content, hotspots, questions, and offline sources
  await check('btrio01-cultural-content-hotspots-questions-and-sources', async use => {
    const p = await pageFor();
    use(p);
    await select(p,ids[0]);
    const beforeReading=await state(p);
    await btn(p,'了解这幅画').click();
    await p.locator('.read-view').waitFor();

    // Check lotus and fish hotspots
    await p.locator('.read-hotspot').first().click();
    const h1Text = await p.locator('#read-hotspot-detail').innerText();
    assert.ok(h1Text.includes('“莲”与“连”谐音'), `Unexpected lotus hotspot text: ${h1Text}`);

    await p.locator('.read-hotspot').nth(1).click();
    const h2Text = await p.locator('#read-hotspot-detail').innerText();
    assert.ok(h2Text.includes('“鱼”与“余”谐音') && h2Text.includes('连年有余'), `Unexpected fish hotspot text: ${h2Text}`);
    await p.screenshot({ path: path.join(screenshotDir, '02-reading-desktop.png'), fullPage: true });

    await p.locator('.preparation-view').waitFor();
    await p.screenshot({ path: path.join(screenshotDir, '03-preparation-desktop.png'), fullPage: true });
    assert.deepEqual(await state(p),beforeReading,'Optional reading must not change making progress');
    await p.getByRole('dialog').getByRole('button',{name:'开始体验',exact:true}).click();
    await btn(p, '印出线稿').click();
    await btn(p, '辅助对齐').waitFor();
    await p.screenshot({ path: path.join(screenshotDir, '04-plate1-desktop.png'), fullPage: true });

    await print(p, false);
    await phase(p, 'plate-2');
    await print(p, false);
    await btn(p,'开始彩绘').click();
    await phase(p, 'painting');
    await btn(p, '帮我补齐此处').waitFor();
    await p.screenshot({ path: path.join(screenshotDir, '05-painting-desktop.png'), fullPage: true });

    // Skip questions check: complete painting and verify we are in complete phase even before answering
    await finish(p);
    assert.equal((await state(p, 'lotus-and-carp')).phase, 'complete');

    // Verify 2 questions exist, wrong choice shows explanation and can be retried, right choice shows explanation
    assert.equal(await p.locator('details.wb-quiz').getAttribute('open'),null);
    await p.locator('.wb-quiz-summary').click();
    const questions = p.locator('.wb-question');
    assert.equal(await questions.count(), 2);

    // Question 1: choose wrong option b first, then correct option a
    const q1 = questions.nth(0);
    await q1.getByRole('button').nth(1).click();
    const q1WrongFeedback = await q1.innerText();
    assert.ok(q1WrongFeedback.includes('还可以再选一次。') && q1WrongFeedback.includes('连年有余'));
    await q1.getByRole('button').nth(0).click();
    const q1RightFeedback = await q1.innerText();
    assert.ok(q1RightFeedback.includes('答对了。') && q1RightFeedback.includes('连年有余'));

    // Question 2: choose correct option b
    const q2 = questions.nth(1);
    await q2.getByRole('button').nth(1).click();
    const q2RightFeedback = await q2.innerText();
    assert.ok(q2RightFeedback.includes('答对了。') && q2RightFeedback.includes('手工彩绘'));

    // Check 图稿与依据 modal offline summaries & asset ledger status
    await btn(p, '图稿与依据').click();
    await btn(p, '关闭来源').waitFor();
    await p.locator('.asset-ledger summary').click();
    const dialogText = await p.getByRole('dialog').innerText();
    assert.ok(dialogText.includes('蓮年有餘') && dialogText.includes('以“莲”谐音“连”'));
    assert.ok(dialogText.includes('天津杨柳青画社') && dialogText.includes('勾、刻、印、绘'));
    assert.ok(dialogText.includes('勾刻印画裱'));
    assert.ok(dialogText.includes('教学画稿画面观察') && dialogText.includes('AI'));
    assert.ok(dialogText.includes('数字分色与交互简化记录'));
    assert.ok((await p.locator('.asset-ledger').innerText()).includes('双版套色及两处局部添彩按本次进度叠合'), '《莲年有余》素材台账应说明套色与局部添彩按本次进度叠合');
    assert.ok(!dialogText.includes('交互叠合待联测'), 'Asset ledger must not contain stale 待联测 status');
    await p.screenshot({ path: path.join(screenshotDir, '05-sources-modal-desktop.png'), fullPage: true });
    await btn(p, '关闭来源').click();

    return {
      lotusHotspotsVerified: true,
      questionsCount: 2,
      wrongThenRightRetryVerified: true,
      sourcesModalVerified: true,
    };
  });

  // 3. BTRIO-02: Painting resize race fix + gesture regression
  await check('btrio02-local-stroke-outside-hit-resize-retains-visible-paint', async use => {
    const p=await pageFor();use(p);await toPaint(p);
    const before=await state(p);
    const sheet=p.locator('.wb-sheet');await sheet.scrollIntoViewIfNeeded();
    const box=await sheet.boundingBox();
    await p.mouse.click(box.x+box.width*.95,box.y+box.height*.95);
    assert.deepEqual(await state(p),before);
    const points=[];
    for(const delay of [0,120]) {
      const point=await paintPoint(p);points.push(point.relative);
      await p.mouse.move(point.x,point.y);await p.mouse.down();
      await p.setViewportSize(delay?{width:1366,height:768}:{width:1000,height:800});
      if(delay) await p.waitForTimeout(delay);
      await p.mouse.up();
      const changed=(await state(p)).paintRegions;
      assert.notEqual(changed[0].mask,'','Interrupted valid stroke retains visible paint');
      assert.equal(changed[0].confirmed,false);
      assert.deepEqual(changed[1],before.paintRegions[1]);
      await btn(p,'撤销上一步').click();
      assert.deepEqual((await state(p)).paintRegions,before.paintRegions);
    }
    const point=await paintPoint(p);await p.mouse.click(point.x,point.y);
    const clicked=(await state(p)).paintRegions;
    assert.notEqual(clicked[0].mask,'');assert.equal(clicked[0].confirmed,false);
    assert.equal(await btn(p,'完成此处').isDisabled(),true);
    await p.mouse.click(point.x,point.y);
    assert.deepEqual((await state(p)).paintRegions,clicked,'Repeated coverage must not add paint');
    await btn(p,'撤销上一步').click();
    assert.deepEqual((await state(p)).paintRegions,before.paintRegions);
    await btn(p,'帮我补齐此处').click();
    assert.deepEqual((await state(p)).paintRegions.map(region=>region.confirmed),[true,false]);
    await btn(p,'撤销上一步').click();
    assert.deepEqual((await state(p)).paintRegions,before.paintRegions);
    return {outsideNoChange:true,resizeRetainedVisible:true,singleClickPartial:true,repeatNoChange:true,assistUndo:true,points};
  });

  // 4. Full flow across all 3 artworks and 3 viewports (1366x768, 390x844, 320x720)
  for (const size of [
    { width: 1366, height: 768 },
    { width: 390, height: 844 },
    { width: 320, height: 720 },
  ]) {
    for (const id of ids) {
      await check(`${id}:full-flow-${size.width}x${size.height}`, async use => {
        const p = await pageFor({ viewport: size });
        use(p);
        if (size.width === 390 && id === 'lotus-and-carp') {
          await p.screenshot({ path: path.join(screenshotDir, '06-gallery-390x844.png'), fullPage: true });
        }
        if (size.width === 320 && id === 'lotus-and-carp') {
          await p.screenshot({ path: path.join(screenshotDir, '06b-gallery-320x720.png'), fullPage: true });
        }
        const began = await p.evaluate(() => performance.now());
        await toPaint(p, id, true);
        if (size.width === 390 && id === 'lotus-and-carp') {
          await p.screenshot({ path: path.join(screenshotDir, '07-painting-390x844.png'), fullPage: true });
        }
        await finish(p);

        const s = await state(p, id);
        assert.deepEqual(s.confirmedOffsets, [
          { x: 0.005, y: 0 },
          { x: 0.005, y: 0 },
        ]);
        assert.deepEqual(s.paintRegions.map(region=>region.confirmed), [true, true]);

        const versions = ['线稿', '前后对照', '完整作品'];
        const dimensions = [];
        for (const label of versions) {
          await btn(p, label).click();
          dimensions.push(await p.locator('.wb-sheet').boundingBox());
        }
        assert.ok(
          dimensions.every(x => Math.abs(x.width - dimensions[0].width) < 1 && Math.abs(x.height - dimensions[0].height) < 1),
        );
        assert.equal(await p.locator('.wb-images img').count(), 9);
        const imgs = await p
          .locator('.wb-images img')
          .evaluateAll(nodes => nodes.map(x => ({ src: x.getAttribute('src'), transform: x.style.transform })));
        assert.ok(imgs.every(x => x.src.includes(`/${id}/`)));
        assert.ok(imgs.filter(x => x.src.includes('plate-')).every(x => x.transform === 'translate(0.5%, 0%)'));

        await p.locator('.wb-quiz-summary').click();
        for (const field of await p.locator('.wb-question').all()) {
          await field.getByRole('button').last().click();
          await field.getByRole('button').first().click();
        }
        const card = size.width===1366 ? await saveCard(p,id) : null;
        const afterAnswers = await state(p, id);
        await p.reload();
        await btn(p, versions[2]).waitFor();
        assert.deepEqual(await state(p, id), afterAnswers);

        const overflow = await p.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          width: innerWidth,
        }));
        assert.ok(overflow.scroll <= overflow.width + 1, JSON.stringify(overflow));

        if (size.width === 1366) {
          const idx = ids.indexOf(id) + 2;
          const num = String(idx).padStart(2, '0');
          await p.screenshot({ path: path.join(screenshotDir, `${num}-${id}-complete-desktop.png`), fullPage: true });
        }
        if (size.width === 320 && id === 'lotus-and-carp') {
          await p.screenshot({ path: path.join(screenshotDir, '08-complete-320x720.png'), fullPage: true });
        }

        return {
          viewport: size,
          nonzeroOffsets: s.confirmedOffsets,
          downloadedCard:card,
          overflow,
          elapsedMs: Math.round((await p.evaluate(() => performance.now())) - began),
        };
      });
    }
  }

  await check('manual-nudges-return-both-axes-to-center', async use => {
    const page = await pageFor();
    use(page);
    await toPlate(page);
    for (let step = 0; step < 9; step++) await btn(page, '向左微调').click();
    for (let step = 0; step < 7; step++) await btn(page, '向下微调').click();
    assert.match(await page.locator('.wb-offset').innerText(), /横向 居中\s+纵向 居中/);
    await btn(page, '试印').click();
    assert.equal(await btn(page, '确认印色').isEnabled(), true);
  });

  // 5. Mouse drag, trial invalidation, modal focus return, and Escape cancel
  await check('mouse-drag-trial-invalidation-modal-focus-and-cancel', async use => {
    const p = await pageFor();
    use(p);
    await toPlate(p);
    await btn(p, '试印').click();
    assert.equal(await btn(p, '确认印色').isDisabled(), true);
    await btn(p, '辅助对齐').click();
    assert.equal(await btn(p, '确认印色').isDisabled(), true);
    await btn(p, '试印').click();

    const rect = await p.locator('.wb-sheet').boundingBox();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + rect.width * 0.005, y, { steps: 3 });
    assert.equal(await btn(p, '确认印色').isDisabled(), true);
    assert.equal(await p.locator('.session-bar .reset-btn').isDisabled(), true);
    await p.mouse.up();
    assert.equal(await btn(p, '确认印色').isDisabled(), true);

    await btn(p, '试印').click();
    const before = await state(p);
    await btn(p, '图稿与依据').click();
    await btn(p, '关闭来源').click();
    assert.equal(await btn(p, '图稿与依据').evaluate(e => e === document.activeElement), true);
    assert.equal(await btn(p, '确认印色').isEnabled(), true);
    assert.deepEqual(await state(p), before);

    await openSessionTools(p);

    await btn(p, '重新开始这幅').click();
    await p.keyboard.press('Escape');
    assert.deepEqual(await state(p), before);

    await btn(p, '确认印色').click();
    const s = await state(p);
    assert.ok(s.confirmedOffsets[0].x > 0.004 && s.confirmedOffsets[0].x < 0.006);
    await p.reload();
    await btn(p, '辅助对齐').waitFor();
    assert.deepEqual(await state(p), s);
    return { savedOffset: s.confirmedOffsets[0] };
  });

  // 6. Keyboard-only full path, dialog, and restart
  await check('keyboard-only-full-path-dialog-and-restart', async use => {
    const p = await pageFor();
    use(p);
    let actions = 0;
    async function activate(locator) {
      for (let n = 0; n < 65; n += 1) {
        if (await locator.evaluate(e => e === document.activeElement)) {
          await p.keyboard.press('Enter');
          actions += 1;
          return;
        }
        await p.keyboard.press('Tab');
      }
      throw new Error('Target unreachable via Tab: ' + (await locator.textContent()));
    }
    await activate(btn(p, '图稿与依据'));
    await btn(p, '关闭来源').waitFor();
    await p.keyboard.press('Escape');
    await activate(p.locator('.gallery-start'));
    await activate(btn(p, '印出线稿'));
    for (let i = 0; i < 2; i += 1) {
      await btn(p, '辅助对齐').waitFor();
      await activate(btn(p, '辅助对齐'));
      await activate(btn(p, '试印'));
      await activate(btn(p, '确认印色'));
    }
    await activate(btn(p,'开始彩绘'));
    await btn(p,'帮我补齐此处').waitFor();
    await activate(btn(p,'帮我补齐此处'));
    await activate(btn(p,'下一处'));
    await activate(btn(p,'帮我补齐此处'));
    await activate(btn(p,'看看成画'));
    const card=await saveCard(p,'keyboard',activate);
    await activate(p.locator('.wb-quiz-summary'));
    await activate(p.locator('.wb-question button').first());
    if (!await p.locator('.session-tools').evaluate(el => el.open)) await activate(p.locator('.session-tools summary'));
    await activate(btn(p, '再体验一次'));
    await btn(p, '取消').waitFor();
    await p.keyboard.press('Escape');
    if (!await p.locator('.session-tools').evaluate(el => el.open)) await activate(p.locator('.session-tools summary'));
    await activate(btn(p, '再体验一次'));
    await activate(btn(p, '重新开始这幅'));
    await phase(p, 'gallery');
    assert.equal(await state(p), null);
    return { keyboardActivations: actions, downloadedCard:card };
  });

  // 7. Emulated touch is a supplementary check, not physical-device acceptance.
  await check('emulated-touch-local-tap-and-standard-short-stroke', async use => {
    const p=await pageFor({viewport:{width:390,height:844},hasTouch:true,isMobile:true});use(p);
    await toPaint(p,ids[2]);const cdp=await p.context().newCDPSession(p);const points=[];
    for(let region=0;region<2;region++) {
      const point=await paintPoint(p,ids[2]);points.push(point.relative);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});
      if(region===1) for(let step=1;step<=6;step++) {
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x+point.dx*step/6,y:point.y}]});
      }
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      const saved=await state(p,ids[2]);
      assert.notEqual(saved.paintRegions[region].mask,'');assert.equal(saved.paintRegions[region].confirmed,false);
      assert.equal(await btn(p,'完成此处').isDisabled(),true);
      await btn(p,'帮我补齐此处').tap();
      if(region===0) await btn(p,'下一处').tap();
    }
    assert.equal((await state(p,ids[2])).phase,'painting');await btn(p,'看看成画').tap();
    await btn(p,'保存作品卡').waitFor();
    return {hardware:false,shortStroke:'25% of effective bounding-box short side',points};
  });

  // 8. Three-artwork isolation, review, redo, and single-artwork restart
  await check('three-artwork-isolation-review-redo-restart', async use => {
    const p = await pageFor();
    use(p);
    await toPaint(p);
    await finish(p);
    const first = await state(p);
    await btn(p, '返回选画').click();
    await toPlate(p, ids[1]);
    await btn(p, '辅助对齐').click();
    await btn(p, '试印').click();
    const second=await state(p,ids[1]);
    await btn(p,'返回选画').click();
    assert.equal(await p.getByRole('dialog').count(),0,'Ordinary return must not ask confirmation');
    assert.deepEqual(await state(p,ids[1]),second);
    await select(p, ids[2]);
    await p.locator('.gallery-start').click();
    await btn(p,'印出线稿').waitFor();
    assert.equal((await state(p, ids[2])).phase, 'line');
    await btn(p, '返回选画').click();
    await select(p, ids[0]);
    await p.locator('.gallery-start').click();
    await btn(p, '完整作品').waitFor();
    assert.deepEqual(await state(p), first);

    await openSessionTools(p);

    await p.getByLabel('回看已完成工序').selectOption('plate-1');
    await btn(p, '返回当前工序').waitFor();
    assert.equal(await btn(p, '试印').count(), 0);
    assert.deepEqual(await state(p), first);
    await openSessionTools(p);
    await btn(p, '重做色版一').click();
    await btn(p, '取消').click();
    assert.deepEqual(await state(p), first);
    await openSessionTools(p);
    await btn(p, '重做色版一').click();
    await btn(p, '确认重做').click();
    await btn(p, '辅助对齐').waitFor();
    const redone = await state(p);
    assert.deepEqual(redone.confirmedOffsets, [null, null]);
    assert.equal(redone.lineDone, true);
    assert.equal((await state(p, ids[1])).phase, 'plate-1');

    await openSessionTools(p);

    await btn(p, '重新开始这幅').click();
    await p.getByRole('dialog').getByRole('button', { name: '重新开始这幅' }).click();
    await phase(p, 'gallery');
    assert.equal(await state(p), null);
    assert.equal((await state(p, ids[1])).phase, 'plate-1');
    assert.equal((await state(p, ids[2])).phase, 'line');
    return { otherArtworksPreserved: true };
  });

  // 9. Missing plate and paint layer retry + mobile error retry screenshot
  await check('missing-plate-and-paint-layer-retry', async use => {
    const p = await pageFor({ viewport: { width: 390, height: 844 } });
    use(p);
    let blocked = 'plate-1.png';
    await p.route('**/assets/artworks/lotus-and-carp/**', r =>
      r.request().url().endsWith('/' + blocked) ? r.abort() : r.continue(),
    );
    await enter(p);
    await btn(p, '印出线稿').click();
    await btn(p, '重新加载画稿').waitFor();
    await p.screenshot({ path: path.join(screenshotDir, '09-error-retry-390x844.png'), fullPage: true });
    assert.equal((await state(p)).phase, 'plate-1');
    assert.equal(await btn(p, '试印').count(), 0);
    await btn(p, '重新加载画稿').click();
    await btn(p, '重新加载画稿').waitFor();
    blocked = '';
    await btn(p, '重新加载画稿').click();
    await print(p);
    await phase(p, 'plate-2');
    blocked = 'paint-2-3.png';
    await print(p);
    await btn(p,'开始彩绘').click();
    await btn(p, '重新加载画稿').waitFor();
    assert.equal((await state(p)).phase, 'painting');
    assert.equal(await btn(p, '帮我补齐此处').count(), 0);
    blocked = '';
    await btn(p, '重新加载画稿').click();
    await finish(p);
    return { blockedAssets: ['plate-1.png', 'paint-2-3.png'], recovered: true };
  });

  // 10. Bad storage and unrelated keys preserved
  await check('bad-storage-other-work-and-unrelated-data-preserved', async use => {
    const p = await pageFor();
    use(p);
    await seed(p, ids[1]);
    await p.evaluate(
      ({ k, navId }) => {
        sessionStorage.setItem(k, '{bad');
        sessionStorage.setItem('jincai-ruhua:v2:nav', JSON.stringify({ schemaVersion: '2', view: 'artwork', artworkId: navId }));
        sessionStorage.setItem('unrelated', 'keep');
        sessionStorage.setItem('jincai-ruhua:experience', 'old-v1');
      },
      { k: keys(ids[0]), navId: ids[0] },
    );
    await p.reload();
    await p.locator('.gallery-start').waitFor();
    assert.equal(await state(p), null);
    assert.equal((await state(p, ids[1])).phase, 'complete');
    assert.equal(await p.evaluate(() => sessionStorage.getItem('unrelated')), 'keep');
    assert.equal(await p.evaluate(() => sessionStorage.getItem('jincai-ruhua:experience')), 'old-v1');
    return { isolation: true };
  });

  // 11. Storage read/write/delete failure visible warning
  await check('storage-read-write-delete-failure-visible-warning', async use => {
    const p = await pageFor();
    use(p);
    await p.context().addInitScript(() => {
      Storage.prototype.setItem = function () {
        throw new Error('injected write failure');
      };
      Storage.prototype.removeItem = function () {
        throw new Error('injected delete failure');
      };
    });
    await p.reload();
    await p.locator('.gallery-start').waitFor();
    await p.locator('.gallery-start').click();
    await btn(p, '印出线稿').waitFor();
    assert.match(await p.locator('#notice').innerText(), /刷新/);
    await openSessionTools(p);
    await btn(p, '重新开始这幅').click();
    await p.getByRole('dialog').getByRole('button', { name: '重新开始这幅' }).click();
    await phase(p, 'gallery');
    assert.match(await p.locator('#notice').innerText(), /刷新/);
    return { warningVisible: true };
  });

  // 12. Motion skip and restart exclusivity
  await check('motion-skip-restart-exclusive', async use => {
    const p = await pageFor({ reducedMotion: 'no-preference' });
    use(p);
    await enter(p);
    await btn(p, '印出线稿').click();
    await btn(p, '跳过动效').waitFor();
    assert.equal(await p.locator('.session-bar .reset-btn').isDisabled(), true);
    await btn(p, '跳过动效').click();
    await btn(p, '辅助对齐').waitFor();
    assert.equal(await p.locator('.session-bar .reset-btn').isEnabled(), true);
    assert.equal((await state(p)).phase, 'plate-1');
    return { skipped: true };
  });

  // 13. Reflow approximation only; actual 200% browser zoom is a separate P05 check.
  await check('reflow-683x384-dpr2-not-real-browser-zoom', async use => {
    const p = await pageFor();
    use(p);
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 683,
      height: 384,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await toPaint(p);
    await finish(p);
    const viewport = await p.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      scroll: document.documentElement.scrollWidth,
      dpr: devicePixelRatio,
    }));
    assert.ok(viewport.scroll <= viewport.width + 1);
    return {
      method: '683×384 CSS viewport at DPR 2; 200% layout equivalent, not OS browser zoom control',
      viewport,
    };
  });

  // 14. Ten repeated experiences in one initially clean context; not ten cold launches or A29.
  await check('ten-complete-experiences-one-clean-context-external-blocked', async use => {
    const p = await pageFor();
    use(p);
    const rounds = [];
    for (let i = 0; i < 10; i += 1) {
      const id = ids[i % 3];
      const started = Date.now();
      await toPaint(p, id);
      await finish(p);
      assert.equal((await state(p, id)).phase, 'complete');
      await openSessionTools(p);
      await btn(p, '再体验一次').click();
      await p.getByRole('dialog').getByRole('button', { name: '重新开始这幅' }).click();
      await phase(p, 'gallery');
      assert.equal(await state(p, id), null);
      rounds.push({ round: i + 1, id, result: 'passed', elapsedMs: Date.now() - started });
    }
    return {
      rounds,
      hardwareNetworkDisabled: false,
      networkPolicy: 'all application non-local requests aborted; clean browser context, local service',
    };
  });
} finally {
  record.finishedAt = new Date().toISOString();
  record.totalChecks = record.checks.length;
  record.passedChecks = record.checks.filter(x => x.result === 'passed').length;
  record.failedChecks = record.checks.filter(x => x.result !== 'passed').length;
  record.result =
    record.failedChecks === 0 && record.pageErrors.length === 0 && record.externalRequests.length === 0
      && record.totalChecks > 0 ? 'passed'
      : 'failed';
  await writeFile(browserReportPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  await writeFile(selfTestReportPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  await browser.close();
  await server.close();
  console.log(
    JSON.stringify({
      result: record.result,
      checks: record.totalChecks,
      passed: record.passedChecks,
      failed: record.failedChecks,
      pageErrors: record.pageErrors,
      externalRequests: record.externalRequests,
      report: browserReportPath,
    }),
  );
  if (record.result !== 'passed') {
    process.exit(1);
  }
}
