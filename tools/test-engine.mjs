import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CURRENT_BUILD_ID, listFiles, verifyArtworkCatalog, verifyBuild } from './build-files.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const value = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const reportDir = path.resolve(pkgRoot, value('--output-dir', '验证记录'));
const buildDir = path.join(pkgRoot, 'builds', CURRENT_BUILD_ID);
const reportPath = path.join(reportDir, 'engine-results.json');

const importBuild = rel => import(pathToFileURL(path.join(buildDir, rel)).href);

const {
  PRINT_CONFIG,
  STORAGE_KEY,
  createEngine,
  getEntryState,
  isPaintingComplete,
  storageKeyFor,
  withinTolerance,
} = await importBuild('src/app/engine.mjs');
const { artworks } = await importBuild('content/catalog.mjs');
const { bindGesture } = await importBuild('src/shared/workbench.mjs');

const tests = [];
const testRuns = [];
function test(id, category, name, fn) {
  testRuns.push((async () => {
    try {
      const detail = await fn();
      tests.push({ id, category, name, passed: true, detail: detail ?? 'ok' });
    } catch (error) {
      tests.push({
        id,
        category,
        name,
        passed: false,
        error: String(error?.stack || error?.message || error),
      });
    }
  })());
}

class MemoryStorage {
  constructor(initial = {}, { failRead = false, failWrite = false } = {}) {
    this.map = new Map(Object.entries(initial));
    this.failRead = failRead;
    this.failWrite = failWrite;
  }
  getItem(key) {
    if (this.failRead) throw new Error('storage read blocked');
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    if (this.failWrite) throw new Error('storage write blocked');
    this.map.set(key, String(value));
  }
  removeItem(key) {
    if (this.failWrite) throw new Error('storage remove blocked');
    this.map.delete(key);
  }
}

function advanceToPainting(engine, offsets = [{ x: 0.005, y: -0.008 }, { x: -0.009, y: 0.011 }]) {
  assert.equal(engine.dispatch({ type: 'START' }).ok, true);
  assert.equal(engine.snapshot.phase, 'line');
  assert.equal(engine.snapshot.lineDone, false);
  assert.equal(engine.dispatch({ type: 'PRINT_LINE' }).ok, true);
  for (const offset of offsets) {
    assert.equal(engine.dispatch({ type: 'MOVE', ...offset }).ok, true);
    assert.equal(engine.dispatch({ type: 'TRIAL' }).ok, true);
    assert.equal(engine.dispatch({ type: 'CONFIRM' }).ok, true);
  }
  assert.equal(engine.snapshot.phase, 'plate-2');
  assert.equal(getEntryState(engine.snapshot), 'painting');
  assert.equal(engine.dispatch({ type: 'CONFIRM' }).ok, false, 'Handoff must not confirm the same plate again');
  assert.equal(engine.dispatch({ type: 'ENTER_PAINTING' }).ok, true);
}

function advanceToComplete(engine, offsets) {
  advanceToPainting(engine, offsets);
  assert.equal(engine.dispatch({ type: 'ASSIST_REGION' }).ok, true);
  assert.equal(engine.dispatch({ type: 'NEXT_REGION' }).ok, true);
  assert.equal(engine.dispatch({ type: 'ASSIST_REGION' }).ok, true);
  assert.equal(engine.snapshot.phase, 'painting', 'Final region must not auto-navigate');
  assert.equal(isPaintingComplete(engine.snapshot), true);
  assert.equal(engine.dispatch({ type: 'VIEW_RESULT' }).ok, true);
  assert.equal(engine.snapshot.phase, 'complete');
}

// 1. Build & Syntax verification
const allBuildFiles = await listFiles(buildDir);
const mjsFiles = [
  ...allBuildFiles.filter(f => f.endsWith('.mjs')).map(f => path.join(buildDir, f)),
  ...(await listFiles(path.join(pkgRoot, 'tools'))).filter(f => f.endsWith('.mjs'))
    .map(f => path.join(pkgRoot, 'tools', f)),
];

test('SYN-01', 'syntax', 'All .mjs files pass node --check', () => {
  for (const file of mjsFiles) {
    const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(res.status, 0, `Syntax check failed for ${file}: ${res.stderr}`);
  }
  return { checkedFiles: mjsFiles.length };
});

test('BLD-01', 'build', 'BUILD.json and artwork catalog pass integrity verification', async () => {
  const verifiedManifest = await verifyBuild(buildDir, CURRENT_BUILD_ID, 'full');
  const verifiedArtworks = await verifyArtworkCatalog(buildDir, artworks);
  assert.equal(verifiedManifest.id, CURRENT_BUILD_ID);
  assert.deepEqual(verifiedManifest.files.map(file => file.path).sort(),
    allBuildFiles.filter(file => file !== 'BUILD.json').sort());
  assert.equal(verifiedArtworks.length, 3);
  return { id: verifiedManifest.id, files: verifiedManifest.files.length, artworks: verifiedArtworks.length };
});

// 2. Cultural Teaching Content & Source Verification (BTRIO-01)
test('CUL-01', 'content', '《莲年有余》 restores 莲／连 and 鱼／余 homophone hotspots and 2 comprehension questions', () => {
  const lotus = artworks.find(a => a.artworkId === 'lotus-and-carp');
  assert.ok(lotus);
  const h1 = lotus.hotspots.find(h => h.id === 'lotus');
  const h2 = lotus.hotspots.find(h => h.id === 'fish');
  assert.ok(h1.text.includes('“莲”与“连”谐音'), 'lotus hotspot must explain 莲／连 homophone');
  assert.ok(h2.text.includes('“鱼”与“余”谐音') && h2.text.includes('连年有余'), 'fish hotspot must explain 鱼／余 and 连年有余');
  assert.equal(lotus.questions.length, 2);
  const [q1, q2] = lotus.questions;
  assert.equal(q1.id, 'q1');
  assert.ok(q1.title.includes('莲花') && q1.title.includes('鲤鱼'));
  const q1Answer = q1.options.find(o => o.id === q1.correctId);
  assert.ok(q1Answer.text.includes('莲／连') && q1Answer.text.includes('鱼／余'));
  assert.ok(q1.explanation.length > 20);
  assert.equal(q2.id, 'q2');
  assert.ok(q2.title.includes('彩绘'));
  assert.ok(q2.explanation.includes('手工彩绘'));
  return { hotspots: lotus.hotspots.length, questions: lotus.questions.map(q => q.id) };
});

test('CUL-02', 'content', 'All 3 artworks provide 2 hotspots, 2 comprehension questions with explanations, and offline-readable sources', () => {
  const summary = [];
  for (const work of artworks) {
    assert.equal(work.contentVersion, 'B-TRIO-004-DIGITAL-LAYERS-2');
    assert.equal(work.hotspots.length, 2, `${work.artworkId} should have 2 hotspots`);
    assert.equal(work.questions.length, 2, `${work.artworkId} should have 2 questions`);
    for (const q of work.questions) {
      assert.ok(Array.isArray(q.options) && q.options.length >= 2);
      assert.ok(q.options.some(o => o.id === q.correctId));
      assert.ok(typeof q.explanation === 'string' && q.explanation.length >= 20);
    }
    const sourceIds = new Set(work.sources.map(s => s.id));
    for (const reqId of ['S3', 'S4', 'OBS', 'PROJECT']) {
      assert.ok(sourceIds.has(reqId), `${work.artworkId} missing source ${reqId}`);
    }
    if (work.artworkId === 'lotus-and-carp') assert.ok(sourceIds.has('S5'));
    if (work.artworkId === 'spring-children') assert.ok(sourceIds.has('S6'));
    for (const s of work.sources) {
      assert.ok(typeof s.summary === 'string' && s.summary.length >= 25, `${work.artworkId} source ${s.id} needs offline summary`);
    }
    for (const asset of work.assetLedger) {
      assert.ok(!asset.status.includes('待联测'), `${work.artworkId} asset ${asset.id} still has 待联测 status`);
    }
    summary.push({
      artworkId: work.artworkId,
      hotspots: work.hotspots.length,
      questions: work.questions.length,
      sources: work.sources.map(s => s.id),
    });
  }
  return summary;
});

test('CUL-03', 'content', '《新春童趣》 revised pedagogy clarifies teaching creation vs traditional background and checks q1/hotspots/sources', () => {
  const children = artworks.find(a => a.artworkId === 'spring-children');
  assert.ok(children);
  assert.ok(children.intro.includes('以杨柳青年画常见的喜庆娃娃与年节题材为传统文化背景'));
  assert.ok(children.intro.includes('本教学画稿描绘'));
  assert.ok(children.identityNote.includes('明确区分传统年画年节祈福背景与本页教学画稿创作观察'));

  const hChildren = children.hotspots.find(h => h.id === 'children');
  assert.ok(hChildren.text.includes('在杨柳青传统年画中，圆润饱满的娃娃常寄托辞旧迎新、生活富足的美好祝愿'));
  assert.ok(hChildren.text.includes('本教学图借鉴该传统题材进行双童画面创作'));

  const [q1, q2] = children.questions;
  assert.equal(q1.id, 'q1');
  assert.ok(q1.title.includes('借鉴杨柳青传统年画'));
  const q1Correct = q1.options.find(o => o.id === q1.correctId);
  assert.ok(q1Correct.text.includes('借鉴传统年画中喜庆娃娃与世俗节庆题材'));
  assert.ok(q1.explanation.includes('杨柳青年画常以娃娃与世俗年节寄托辞旧迎新、生活富足的美好祝愿'));

  const s6 = children.sources.find(s => s.id === 'S6');
  assert.ok(s6.summary.includes('仅作文化背景与教学再创作参考，不作为本画各元素特定象征的考据依据'));

  const obs = children.sources.find(s => s.id === 'OBS');
  assert.ok(obs.summary.includes('明确区分传统年画年节祈福背景与本页教学画稿创作观察，不虚构未核实的具体图像象征'));

  return {
    introDistinction: true,
    childrenHotspotVerified: true,
    q1PedagogicalChoiceVerified: true,
    s6AndObsSummariesVerified: true,
  };
});

// 3. Unit Test for Gesture Resize Race Fix (BTRIO-02)
test('GES-01', 'gesture', 'bindGesture ends with null when geometry changes; painting separately retains already visible pixels', () => {
  const listeners = new Map();
  let rect = { left: 100, top: 100, width: 500, height: 400 };
  const fakeWindow = {
    innerWidth: 1366,
    innerHeight: 768,
    devicePixelRatio: 1,
    visualViewport: { width: 1366, height: 768, scale: 1, addEventListener() {} },
    addEventListener() {},
  };
  const fakeDoc = {
    hidden: false,
    documentElement: { clientWidth: 1366, clientHeight: 768 },
    addEventListener() {},
  };
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = fakeWindow;
  globalThis.document = fakeDoc;
  try {
    const sheet = {
      isConnected: true,
      getBoundingClientRect: () => ({ ...rect }),
      addEventListener(type, fn, options) {
        if (!listeners.has(type)) listeners.set(type, []);
        const entry = { fn, signal: options?.signal };
        listeners.get(type).push(entry);
      },
      setPointerCapture() {},
      hasPointerCapture: () => false,
      releasePointerCapture() {},
    };
    const store = new MemoryStorage();
    const engine = createEngine({ content: artworks[0], storage: store });
    engine.dispatch({ type: 'START' });
    engine.dispatch({ type: 'PRINT_LINE' });
    engine.dispatch({ type: 'ALIGN' });
    engine.dispatch({ type: 'TRIAL' });
    engine.dispatch({ type: 'CONFIRM' });
    engine.dispatch({ type: 'ALIGN' });
    engine.dispatch({ type: 'TRIAL' });
    engine.dispatch({ type: 'CONFIRM' });
    assert.equal(engine.dispatch({ type: 'ENTER_PAINTING' }).ok, true);
    assert.equal(engine.snapshot.phase, 'painting');

    const ctx = {
      dispatch: action => engine.dispatch(action),
      get temp() { return engine.temp; },
    };
    const starts = [];
    const moves = [];
    const ends = [];
    bindGesture(sheet, ctx, {
      start: pt => starts.push(pt),
      move: pt => moves.push(pt),
      end: pt => ends.push(pt),
    });

    const emitSheet = (type, ev) => {
      for (const entry of [...(listeners.get(type) || [])]) {
        if (!entry.signal?.aborted) entry.fn(ev);
      }
    };

    // Case 1: Normal click inside ring -> commits valid point
    emitSheet('pointerdown', { button: 0, isPrimary: true, pointerId: 1, clientX: 250, clientY: 220, preventDefault() {} });
    emitSheet('pointerup', { pointerId: 1, clientX: 250, clientY: 220 });
    assert.equal(ends.length, 1);
    assert.ok(ends[0] !== null, 'Normal click inside region should emit non-null point');

    // Case 2: Press inside ring -> viewport/sheet geometry changes -> immediate pointerup BEFORE window resize event fires
    emitSheet('pointerdown', { button: 0, isPrimary: true, pointerId: 2, clientX: 250, clientY: 220, preventDefault() {} });
    fakeWindow.innerWidth = 1000;
    fakeDoc.documentElement.clientWidth = 1000;
    rect = { left: 40, top: 100, width: 420, height: 336 };
    emitSheet('pointerup', { pointerId: 2, clientX: 250, clientY: 220 });
    assert.equal(ends.length, 2);
    assert.equal(ends[1], null, 'Resize before pointerup must cancel gesture (point === null)');

    // Case 3: Press inside ring -> geometry changes during pointermove -> move not called and gesture cancelled
    emitSheet('pointerdown', { button: 0, isPrimary: true, pointerId: 3, clientX: 160, clientY: 200, preventDefault() {} });
    rect = { left: 80, top: 100, width: 500, height: 400 };
    emitSheet('pointermove', { pointerId: 3, clientX: 170, clientY: 210 });
    emitSheet('pointerup', { pointerId: 3, clientX: 170, clientY: 210 });
    assert.equal(moves.length, 0, 'pointermove after geometry change must not emit stale move');
    assert.equal(ends.length, 3);
    assert.equal(ends[2], null, 'pointermove geometry invalidation must emit null to end');

    return { normalCommit: ends[0], resizeBeforeUpCommit: ends[1], moveResizeCommit: ends[2] };
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

// 4. Engine & State Machine Tests across all 3 artworks
for (const work of artworks) {
  const id = work.artworkId;

  test(`ENG-${id}-01`, 'engine', `${id}: Non-zero offsets are preserved across print, paint, complete, and sessionStorage restore`, () => {
    const store = new MemoryStorage();
    const engine = createEngine({ content: work, storage: store });
    const offsets = [{ x: 0.005, y: -0.008 }, { x: -0.01, y: 0.01 }];
    advanceToComplete(engine, offsets);
    assert.deepEqual(engine.snapshot.confirmedOffsets, offsets);
    assert.deepEqual(engine.snapshot.paintRegions.map(region => region.confirmed), [true, true]);
    assert.equal(engine.snapshot.phase, 'complete');

    const restored = createEngine({ content: work, storage: store });
    assert.equal(restored.snapshot.phase, 'complete');
    assert.deepEqual(restored.snapshot.confirmedOffsets, offsets);
    return { confirmedOffsets: restored.snapshot.confirmedOffsets };
  });

  test(`ENG-${id}-02`, 'engine', `${id}: Two-axis alignment boundary checks (<=0.015 pass, >0.015 fail)`, () => {
    assert.equal(withinTolerance({ x: 0.015, y: -0.015 }, PRINT_CONFIG), true);
    assert.equal(withinTolerance({ x: 0.015001, y: 0 }, PRINT_CONFIG), false);
    assert.equal(withinTolerance({ x: 0, y: -0.015001 }, PRINT_CONFIG), false);
    assert.equal(withinTolerance({ x: 0.016, y: 0.016 }, PRINT_CONFIG), false);
    return { tolerance: PRINT_CONFIG.tolerance };
  });

  test(`ENG-${id}-03`, 'engine', `${id}: Trial alignment does not commit plate; changing offset invalidates trial`, () => {
    const store = new MemoryStorage();
    const engine = createEngine({ content: work, storage: store });
    engine.dispatch({ type: 'START' });
    engine.dispatch({ type: 'PRINT_LINE' });
    engine.dispatch({ type: 'MOVE', x: 0.005, y: -0.005 });
    engine.dispatch({ type: 'TRIAL' });
    assert.deepEqual(engine.temp.trial, { x: 0.005, y: -0.005 });
    assert.equal(engine.snapshot.phase, 'plate-1');
    assert.equal(engine.snapshot.confirmedOffsets[0], null);
    engine.dispatch({ type: 'MOVE', x: 0.01, y: -0.005 });
    assert.equal(engine.temp.trial, null);
    assert.equal(engine.dispatch({ type: 'CONFIRM' }).ok, false, 'Confirm without fresh trial must be refused');
    return { trialClearedAfterMove: engine.temp.trial === null };
  });

  test(`ENG-${id}-04`, 'engine', `${id}: Paint undo and redo preserve quiz answers; restart alone clears them`, () => {
    const store = new MemoryStorage();
    const engine = createEngine({ content: work, storage: store });
    advanceToComplete(engine);
    const answers = { q1: work.questions[0].options[0].id, q2: work.questions[1].options[1].id };
    for (const [id, value] of Object.entries(answers)) assert.equal(engine.dispatch({ type: 'ANSWER', id, value }).ok, true);
    assert.equal(engine.dispatch({ type: 'RETURN_TO_PAINTING' }).ok, true);
    assert.equal(engine.paintStatus.canUndo, true);
    assert.equal(engine.dispatch({ type: 'UNDO_PAINT' }).ok, true);
    assert.deepEqual(engine.snapshot.paintRegions.map(region => region.confirmed), [true, false]);
    assert.equal(isPaintingComplete(engine.snapshot), false);
    assert.equal(engine.dispatch({ type: 'VIEW_RESULT' }).ok, false);
    assert.deepEqual(engine.snapshot.quizAnswers, answers);
    assert.equal(engine.dispatch({ type: 'ASSIST_REGION' }).ok, true);
    assert.equal(engine.dispatch({ type: 'REDO', target: 'region' }).ok, true);
    assert.deepEqual(engine.snapshot.paintRegions.map(region => region.baseCount), [3, 0]);
    assert.deepEqual(engine.snapshot.quizAnswers, answers);
    assert.equal(engine.dispatch({ type: 'UNDO_PAINT' }).ok, true);
    assert.equal(isPaintingComplete(engine.snapshot), true);
    assert.equal(engine.dispatch({ type: 'REDO', target: 'plate-2' }).ok, true);
    assert.ok(engine.snapshot.confirmedOffsets[0]);
    assert.equal(engine.snapshot.confirmedOffsets[1], null);
    assert.deepEqual(engine.snapshot.paintRegions.map(region => region.confirmed), [false, false]);
    assert.equal(engine.paintStatus.canUndo, false);
    assert.deepEqual(engine.snapshot.quizAnswers, answers);
    assert.equal(engine.dispatch({ type: 'REDO', target: 'plate-1' }).ok, true);
    assert.deepEqual(engine.snapshot.confirmedOffsets, [null, null]);
    assert.equal(engine.dispatch({ type: 'REDO', target: 'line' }).ok, true);
    assert.equal(engine.snapshot.lineDone, false);
    assert.deepEqual(engine.snapshot.quizAnswers, answers);
    assert.equal(engine.dispatch({ type: 'RESTART' }).ok, true);
    assert.equal(engine.snapshot.phase, 'idle');
    assert.deepEqual(engine.snapshot.quizAnswers, {q1:null,q2:null});
    assert.equal(store.getItem(storageKeyFor(work)), null);
    return { quizRetainedUntilRestart: true, upstreamHistoryCleared: true };
  });

  test(`ENG-${id}-05`, 'engine', `${id}: Answering questions is optional and retryable without blocking completion`, () => {
    const store = new MemoryStorage();
    const engine = createEngine({ content: work, storage: store });
    advanceToComplete(engine);
    assert.equal(engine.snapshot.phase, 'complete');
    assert.deepEqual(engine.snapshot.quizAnswers, { q1: null, q2: null });
    const [optA, optB] = work.questions[0].options;
    assert.equal(engine.dispatch({ type: 'ANSWER', id: 'q1', value: optA.id }).ok, true);
    assert.equal(engine.snapshot.quizAnswers.q1, optA.id);
    assert.equal(engine.dispatch({ type: 'ANSWER', id: 'q1', value: optB.id }).ok, true);
    assert.equal(engine.snapshot.quizAnswers.q1, optB.id);
    return { updatedAnswer: engine.snapshot.quizAnswers.q1 };
  });

  test(`ENG-${id}-06`, 'engine', `${id}: Lock state, review viewMode, stale revision, and asset readiness gate block illegal commits`, () => {
    const store = new MemoryStorage();
    let ready = true;
    const engine = createEngine({ content: work, storage: store, isReady: () => ready });
    engine.dispatch({ type: 'START' });

    const rev = engine.revision;
    assert.equal(engine.dispatch({ type: 'PRINT_LINE' }, { revision: rev - 1 }).ok, false, 'Stale revision must be refused');
    assert.equal(engine.dispatch({ type: 'PRINT_LINE' }, { viewMode: 'review' }).ok, false, 'Review mode must be read-only');

    const token = engine.lock();
    assert.ok(token !== null);
    assert.equal(engine.dispatch({ type: 'PRINT_LINE' }).ok, false, 'Locked engine must refuse actions');
    assert.equal(engine.unlock(token), true);

    ready = false;
    assert.equal(engine.dispatch({ type: 'PRINT_LINE' }).ok, false, 'Unready asset must refuse actions');
    ready = true;
    assert.equal(engine.dispatch({ type: 'PRINT_LINE' }).ok, true);
    return { phase: engine.snapshot.phase };
  });

  test(`ENG-${id}-07`, 'engine', `${id}: Quick-path stages, print draft and explicit result survive same-tab restore`, () => {
    const store = new MemoryStorage();
    const engine = createEngine({ content: work, storage: store });
    const restored = () => createEngine({ content: work, storage: store });
    const seenPhases = [engine.snapshot.phase];
    for (const type of ['START','PRINT_LINE']) {
      assert.equal(engine.dispatch({type}).ok, true);
      seenPhases.push(restored().snapshot.phase);
    }
    for (const offset of [{x:.005,y:-.005},{x:-.005,y:.005}]) {
      assert.equal(engine.dispatch({type:'MOVE',...offset}).ok,true);
      assert.deepEqual(restored().temp.offset,offset);
      assert.equal(engine.dispatch({type:'TRIAL'}).ok,true);
      assert.deepEqual(restored().temp.trial,offset);
      assert.equal(engine.dispatch({type:'CONFIRM'}).ok,true);
      seenPhases.push(restored().snapshot.phase);
    }
    assert.equal(getEntryState(restored().snapshot),'painting');
    assert.equal(engine.dispatch({type:'ENTER_PAINTING'}).ok,true);
    seenPhases.push(restored().snapshot.phase);
    assert.equal(engine.dispatch({type:'ASSIST_REGION'}).ok,true);
    assert.deepEqual(restored().snapshot.paintRegions.map(region=>region.confirmed),[true,false]);
    assert.equal(engine.dispatch({type:'NEXT_REGION'}).ok,true);
    assert.equal(restored().snapshot.activeRegion,2);
    assert.equal(engine.dispatch({type:'ASSIST_REGION'}).ok,true);
    assert.equal(restored().snapshot.phase,'painting');
    assert.equal(restored().paintStatus.canUndo,false);
    assert.equal(engine.dispatch({type:'VIEW_RESULT'}).ok,true);
    seenPhases.push(restored().snapshot.phase);
    assert.deepEqual(seenPhases,['idle','line','plate-1','plate-2','plate-2','painting','complete']);
    return {seenPhases, draftRestored:true, explicitResult:true};
  });

  test(`ENG-${id}-08`, 'engine', `${id}: Out-of-bounds MOVE clamping, non-finite rejection, and ALIGN helper`, () => {
    const store = new MemoryStorage();
    const engine = createEngine({ content: work, storage: store });
    engine.dispatch({ type: 'START' });
    engine.dispatch({ type: 'PRINT_LINE' });

    assert.equal(engine.dispatch({ type: 'MOVE', x: Number.NaN, y: 0 }).ok, false);
    assert.equal(engine.dispatch({ type: 'MOVE', x: 0.5, y: -0.5 }).ok, true);
    assert.deepEqual(engine.temp.offset, { x: PRINT_CONFIG.bounds.x, y: -PRINT_CONFIG.bounds.y });
    assert.equal(engine.dispatch({ type: 'ALIGN' }).ok, true);
    assert.deepEqual(engine.temp.offset, { x: 0, y: 0 });
    return { clampedBounds: PRINT_CONFIG.bounds };
  });

  test(`ENG-${id}-09`, 'engine', `${id}: Gesture active state blocks non-MOVE actions until END_GESTURE`, () => {
    const store = new MemoryStorage();
    const engine = createEngine({ content: work, storage: store });
    engine.dispatch({ type: 'START' });
    engine.dispatch({ type: 'PRINT_LINE' });

    assert.equal(engine.dispatch({ type: 'BEGIN_GESTURE' }).ok, true);
    assert.equal(engine.temp.gesture, true);
    assert.equal(engine.dispatch({ type: 'TRIAL' }).ok, false, 'Non-MOVE action must be blocked while gesture is active');
    assert.equal(engine.dispatch({ type: 'MOVE', x: 0.005, y: 0.005 }).ok, true, 'MOVE is allowed during gesture');
    assert.equal(engine.dispatch({ type: 'END_GESTURE' }).ok, true);
    assert.equal(engine.temp.gesture, false);
    assert.equal(engine.dispatch({ type: 'TRIAL' }).ok, true);
    return { gestureReleased: !engine.temp.gesture };
  });

  test(`ENG-${id}-10`, 'engine', `${id}: REDO current region changes only that region and is undoable`, () => {
    const store = new MemoryStorage();
    const engine = createEngine({content:work,storage:store});
    const offsets = [{x:.005,y:-.005},{x:-.005,y:.005}];
    advanceToPainting(engine,offsets);
    assert.equal(engine.dispatch({type:'ASSIST_REGION'}).ok,true);
    assert.equal(engine.dispatch({type:'NEXT_REGION'}).ok,true);
    assert.equal(engine.dispatch({type:'ASSIST_REGION'}).ok,true);
    const first=structuredClone(engine.snapshot.paintRegions[0]);
    assert.equal(engine.dispatch({type:'REDO',target:'region'}).ok,true);
    assert.deepEqual(engine.snapshot.paintRegions[0],first);
    assert.deepEqual(engine.snapshot.paintRegions[1],{baseCount:0,mask:'',confirmed:false});
    assert.equal(isPaintingComplete(engine.snapshot),false);
    assert.deepEqual(engine.snapshot.confirmedOffsets,offsets);
    assert.equal(engine.dispatch({type:'UNDO_PAINT'}).ok,true);
    assert.equal(isPaintingComplete(engine.snapshot),true);
    return { currentRegionResetOnly:true, undoRestored:true };
  });
}

test('ISO-01', 'storage', 'Multi-artwork records in sessionStorage remain isolated across switching and single-artwork restart', () => {
  const store = new MemoryStorage();
  const [lotus, peony, children] = artworks;
  const engLotus = createEngine({ content: lotus, storage: store });
  advanceToComplete(engLotus);

  const engPeony = createEngine({ content: peony, storage: store });
  engPeony.dispatch({ type: 'START' });
  engPeony.dispatch({ type: 'RESTART' });

  const engChildren = createEngine({ content: children, storage: store });
  engChildren.dispatch({ type: 'START' });

  const reLotus = createEngine({ content: lotus, storage: store });
  const rePeony = createEngine({ content: peony, storage: store });
  const reChildren = createEngine({ content: children, storage: store });

  assert.equal(reLotus.snapshot.phase, 'complete');
  assert.equal(rePeony.snapshot.phase, 'idle');
  assert.equal(reChildren.snapshot.phase, 'line');
  return {
    lotusPhase: reLotus.snapshot.phase,
    peonyPhase: rePeony.snapshot.phase,
    childrenPhase: reChildren.snapshot.phase,
  };
});

test('STO-01', 'storage', 'Corrupt JSON, future schemaVersion, and throwing sessionStorage fall back safely without crashing', () => {
  const work = artworks[0];
  const key = storageKeyFor(work);

  const corruptStore = new MemoryStorage({ [key]: '{bad-json' });
  const e1 = createEngine({ content: work, storage: corruptStore });
  assert.equal(e1.snapshot.phase, 'idle');
  assert.equal(e1.notice, '上次进度数据损坏，已重置回到首页。');
  assert.equal(corruptStore.getItem(key), null, 'Corrupt JSON key must be removed');

  const futureStore = new MemoryStorage({
    [key]: JSON.stringify({ schemaVersion: '999', phase: 'complete' }),
  });
  const e2 = createEngine({ content: work, storage: futureStore });
  assert.equal(e2.snapshot.phase, 'idle');
  assert.ok(e2.notice.includes('较新的版本'));
  assert.ok(futureStore.getItem(key) !== null, 'Future version record must not be deleted');

  const throwingStore = new MemoryStorage({}, { failRead: true, failWrite: true });
  const e3 = createEngine({ content: work, storage: throwingStore });
  assert.equal(e3.snapshot.phase, 'idle');
  assert.ok(e3.notice.includes('当前进度暂时无法保留'));
  assert.equal(e3.dispatch({ type: 'START' }).ok, true);
  assert.equal(e3.snapshot.phase, 'line');
  return { notices: [e1.notice, e2.notice, e3.notice] };
});

test('STO-02', 'storage', 'Structural data corruption (invalid confirmed offset) falls back to clear corruption notice and cleans key', () => {
  const work = artworks[0];
  const key = storageKeyFor(work);
  const corruptedState = {
    schemaVersion: '2',
    artworkId: work.artworkId,
    contentVersion: work.contentVersion,
    assetVersion: work.art.version,
    phase: 'plate-2',
    hotspotSeen: { lotus: true, fish: true },
    lineDone: true,
    confirmedOffsets: [{ x: 0.999, y: 0.999 }, null],
    paintCounts: [0, 0],
    activeRegion: 1,
    quizAnswers: { q1: null, q2: null },
  };
  const store = new MemoryStorage({ [key]: JSON.stringify(corruptedState) });
  const engine = createEngine({ content: work, storage: store });
  assert.equal(engine.snapshot.phase, 'idle');
  assert.equal(engine.notice, '上次进度数据损坏，已重置回到首页。');
  assert.equal(store.getItem(key), null);
  return { notice: engine.notice };
});

test('STO-03', 'storage', 'Missing or non-string contentVersion in save object is classified as corruption rather than content update', () => {
  const work = artworks[0];
  const key = storageKeyFor(work);

  // Case A: Missing contentVersion
  const storeA = new MemoryStorage({ [key]: JSON.stringify({ artworkId: work.artworkId }) });
  const engineA = createEngine({ content: work, storage: storeA });
  assert.equal(engineA.snapshot.phase, 'idle');
  assert.equal(engineA.notice, '上次进度数据损坏，已重置回到首页。');
  assert.equal(storeA.getItem(key), null);

  // Case B: Non-string contentVersion (number)
  const storeB = new MemoryStorage({ [key]: JSON.stringify({ artworkId: work.artworkId, contentVersion: 12345 }) });
  const engineB = createEngine({ content: work, storage: storeB });
  assert.equal(engineB.snapshot.phase, 'idle');
  assert.equal(engineB.notice, '上次进度数据损坏，已重置回到首页。');
  assert.equal(storeB.getItem(key), null);

  // Case C: Empty string contentVersion
  const storeC = new MemoryStorage({ [key]: JSON.stringify({ artworkId: work.artworkId, contentVersion: '' }) });
  const engineC = createEngine({ content: work, storage: storeC });
  assert.equal(engineC.snapshot.phase, 'idle');
  assert.equal(engineC.notice, '上次进度数据损坏，已重置回到首页。');
  assert.equal(storeC.getItem(key), null);

  return { missingTreatedAsCorrupt: true, nonStringTreatedAsCorrupt: true };
});

test('STO-04', 'storage', 'Structurally broken object with prior contentVersion string is classified as corruption, not update', () => {
  const work = artworks[0];
  const key = storageKeyFor(work);

  // Truncated object with only 2 keys (missing core fields like lineDone, paintCounts, phase)
  const truncatedStore = new MemoryStorage({
    [key]: JSON.stringify({ artworkId: work.artworkId, contentVersion: 'B-TRIO-001-DIGITAL-LAYERS-2' })
  });
  const engineTruncated = createEngine({ content: work, storage: truncatedStore });
  assert.equal(engineTruncated.snapshot.phase, 'idle');
  assert.equal(engineTruncated.notice, '上次进度数据损坏，已重置回到首页。');
  assert.equal(truncatedStore.getItem(key), null);

  // Object with illegal phase
  const illegalPhaseStore = new MemoryStorage({
    [key]: JSON.stringify({
      schemaVersion: '2', artworkId: work.artworkId, contentVersion: 'B-TRIO-001-DIGITAL-LAYERS-2',
      assetVersion: 'DIGITAL-LAYERS-2', phase: 'corrupted-phase', hotspotSeen: { lotus: true, fish: true },
      lineDone: true, confirmedOffsets: [null, null], paintCounts: [0, 0],
      activeRegion: 1, quizAnswers: { q1: null, q2: null }
    })
  });
  const engineIllegalPhase = createEngine({ content: work, storage: illegalPhaseStore });
  assert.equal(engineIllegalPhase.snapshot.phase, 'idle');
  assert.equal(engineIllegalPhase.notice, '上次进度数据损坏，已重置回到首页。');
  assert.equal(illegalPhaseStore.getItem(key), null);

  return { truncatedTreatedAsCorrupt: true, illegalPhaseTreatedAsCorrupt: true };
});

test('UPG-01', 'upgrade', 'Option A: 002 test progress is safely identified as incompatible contentVersion, resets to idle with clear notice, and cleans key', () => {
  const work = artworks[0];
  const key = storageKeyFor(work);
  const old002Progress = {
    schemaVersion: '2',
    artworkId: 'lotus-and-carp',
    contentVersion: 'B-TRIO-001-DIGITAL-LAYERS-2',
    assetVersion: 'DIGITAL-LAYERS-2',
    phase: 'plate-2',
    hotspotSeen: { lotus: true, fish: true },
    lineDone: true,
    confirmedOffsets: [{ x: 0.005, y: -0.005 }, null],
    paintCounts: [0, 0],
    activeRegion: 1,
    quizAnswers: { q1: null, q2: null },
  };
  const store = new MemoryStorage({ [key]: JSON.stringify(old002Progress) });
  const engine = createEngine({ content: work, storage: store });
  assert.equal(engine.snapshot.phase, 'idle');
  assert.equal(engine.notice, '体验内容已更新，请重新开始。');
  assert.equal(store.getItem(key), null, 'Incompatible 002 progress key must be removed from storage');
  return { notice: engine.notice, resetPhase: engine.snapshot.phase };
});

test('UPG-02', 'upgrade', 'Option A: Incompatible 002 progress reset strictly preserves compatible artwork and unrelated storage keys', () => {
  const [lotus, peony] = artworks;
  const lotusKey = storageKeyFor(lotus);
  const peonyKey = storageKeyFor(peony);
  const old002Lotus = {
    schemaVersion: '2',
    artworkId: 'lotus-and-carp',
    contentVersion: 'B-TRIO-001-DIGITAL-LAYERS-2',
    assetVersion: 'DIGITAL-LAYERS-2',
    phase: 'plate-2',
    hotspotSeen: { lotus: true, fish: true },
    lineDone: true,
    confirmedOffsets: [{ x: 0.005, y: -0.005 }, null],
    paintCounts: [0, 0],
    activeRegion: 1,
    quizAnswers: { q1: null, q2: null },
  };
  const peony004 = {
    schemaVersion: '2',
    artworkId: 'peony-and-bird',
    contentVersion: 'B-TRIO-004-DIGITAL-LAYERS-2',
    assetVersion: 'DIGITAL-LAYERS-2',
    phase: 'reading',
    hotspotSeen: { flower: true, bird: false },
    lineDone: false,
    confirmedOffsets: [null, null],
    paintCounts: [0, 0],
    activeRegion: 1,
    quizAnswers: { q1: null, q2: null },
  };
  const store = new MemoryStorage({
    [lotusKey]: JSON.stringify(old002Lotus),
    [peonyKey]: JSON.stringify(peony004),
    'jincai-ruhua:theme': 'plain',
    'unrelated-app-key': 'intact',
  });

  const engineLotus = createEngine({ content: lotus, storage: store });
  assert.equal(engineLotus.snapshot.phase, 'idle');
  assert.equal(engineLotus.notice, '体验内容已更新，请重新开始。');
  assert.equal(store.getItem(lotusKey), null);

  const enginePeony = createEngine({ content: peony, storage: store });
  assert.equal(enginePeony.snapshot.phase, 'reading');
  assert.equal(enginePeony.notice, '');
  assert.equal(store.getItem('jincai-ruhua:theme'), 'plain');
  assert.equal(store.getItem('unrelated-app-key'), 'intact');

  return { singleArtworkResetIsolated: true, otherKeysPreserved: true };
});

test('UPG-04', 'upgrade', 'Legacy 002-shaped fixtures reset with clear notice while theme and unrelated keys survive', () => {
  const [lotus, peony, children] = artworks;
  const lKey = storageKeyFor(lotus);
  const pKey = storageKeyFor(peony);
  const cKey = storageKeyFor(children);

  const oldLotus = {
    schemaVersion: '2', artworkId: 'lotus-and-carp', contentVersion: 'B-TRIO-001-DIGITAL-LAYERS-2',
    assetVersion: 'DIGITAL-LAYERS-2', phase: 'plate-2', hotspotSeen: { lotus: true, fish: true },
    lineDone: true, confirmedOffsets: [{ x: 0.005, y: -0.005 }, null], paintCounts: [0, 0],
    activeRegion: 1, quizAnswers: { q1: null, q2: null },
  };
  const oldPeony = {
    schemaVersion: '2', artworkId: 'peony-and-bird', contentVersion: 'B-TRIO-001-DIGITAL-LAYERS-2',
    assetVersion: 'DIGITAL-LAYERS-2', phase: 'reading', hotspotSeen: { flower: true, bird: false },
    lineDone: false, confirmedOffsets: [null, null], paintCounts: [0, 0],
    activeRegion: 1, quizAnswers: { q1: null, q2: null },
  };
  const oldChildren = {
    schemaVersion: '2', artworkId: 'spring-children', contentVersion: 'B-TRIO-001-DIGITAL-LAYERS-2',
    assetVersion: 'DIGITAL-LAYERS-2', phase: 'complete', hotspotSeen: { child: true, lantern: true },
    lineDone: true, confirmedOffsets: [{ x: 0.005, y: -0.005 }, { x: -0.005, y: 0.005 }], paintCounts: [3, 3],
    activeRegion: 2, quizAnswers: { q1: 'q1-opt1', q2: 'q2-opt2' },
  };

  const store = new MemoryStorage({
    [lKey]: JSON.stringify(oldLotus),
    [pKey]: JSON.stringify(oldPeony),
    [cKey]: JSON.stringify(oldChildren),
    'jincai:theme': 'plain',
    'unrelated:audit-marker': 'session-active-alpha',
  });

  const eL = createEngine({ content: lotus, storage: store });
  const eP = createEngine({ content: peony, storage: store });
  const eC = createEngine({ content: children, storage: store });

  assert.equal(eL.snapshot.phase, 'idle');
  assert.equal(eP.snapshot.phase, 'idle');
  assert.equal(eC.snapshot.phase, 'idle');

  assert.equal(eL.notice, '体验内容已更新，请重新开始。');
  assert.equal(eP.notice, '体验内容已更新，请重新开始。');
  assert.equal(eC.notice, '体验内容已更新，请重新开始。');

  assert.equal(store.getItem(lKey), null);
  assert.equal(store.getItem(pKey), null);
  assert.equal(store.getItem(cKey), null);

  assert.equal(store.getItem('jincai:theme'), 'plain');
  assert.equal(store.getItem('unrelated:audit-marker'), 'session-active-alpha');

  return { allThreeReset: true, noticesCorrect: true, themeAndUnrelatedPreserved: true };
});

test('UPG-03', 'upgrade', 'Original-engine 007 fixtures restore partial layers, completion, answers and no fabricated undo history', () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(pkgRoot,'tools/fixtures/B-TRIO-007-progress.json'),'utf8'));
  assert.equal(fixture.sourceBuild,'B-TRIO-007');
  assert.equal(fixture.cases.length,39);
  for (const entry of fixture.cases) {
    const content=artworks.find(work=>work.artworkId===entry.artworkId);
    const store=new MemoryStorage({[entry.storageKey]:JSON.stringify(entry.data)});
    const engine=createEngine({content,storage:store});
    assert.equal(engine.notice,'',entry.artworkId+': '+entry.name);
    assert.equal(engine.snapshot.phase,entry.data.phase);
    assert.deepEqual(engine.snapshot.paintRegions.map(region=>region.baseCount),entry.data.paintCounts);
    assert.deepEqual(engine.snapshot.paintRegions.map(region=>region.confirmed),entry.data.paintCounts.map(count=>count===3));
    assert.ok(engine.snapshot.paintRegions.every(region=>region.mask===''));
    assert.deepEqual(engine.snapshot.confirmedOffsets,entry.data.confirmedOffsets);
    assert.deepEqual(engine.snapshot.quizAnswers,entry.data.quizAnswers);
    assert.equal(engine.paintStatus.canUndo,false);
    if (entry.name==='complete-with-answer') {
      assert.equal(isPaintingComplete(engine.snapshot),true);
      assert.equal(getEntryState(engine.snapshot),'complete');
    } else if (['idle','reading','preparation'].includes(entry.name)) {
      assert.equal(getEntryState(engine.snapshot),'idle');
      assert.equal(engine.dispatch({type:'START'}).ok,true);
      assert.equal(engine.snapshot.phase,'line');
    }
  }
  return {originalEngineFixtures:fixture.cases.length,artworks:3,syntheticBrushHistory:false};
});

test('AUD-01', 'audio', 'Audio module graceful initialization, state probing and zero network request guarantee', async () => {
  const audioModuleUrl = pathToFileURL(path.join(buildDir, 'src', 'app', 'audio.mjs')).href;
  const { getAudioManager } = await import(audioModuleUrl);

  const audio = getAudioManager();
  assert.ok(audio, 'AudioManager instance must exist');
  assert.equal(typeof audio.isEnabled(), 'boolean', 'isEnabled() must return boolean');
  assert.equal(typeof audio.toggle, 'function', 'toggle() must be a function');
  assert.equal(typeof audio.ensureContext, 'function', 'ensureContext() must be a function');
  assert.equal(typeof audio.playCarve, 'function', 'playCarve() must exist');
  assert.equal(typeof audio.playBrushAndPrint, 'function', 'playBrushAndPrint() must exist');
  assert.equal(typeof audio.playConfirmPlate, 'function', 'playConfirmPlate() must exist');
  assert.equal(typeof audio.playAlignmentTick, 'function', 'playAlignmentTick() must exist');
  assert.equal(typeof audio.playPaintBloom, 'function', 'playPaintBloom() must exist');
  assert.equal(typeof audio.playQuizSuccess, 'function', 'playQuizSuccess() must exist');
  assert.equal(typeof audio.playQuizRetry, 'function', 'playQuizRetry() must exist');
  assert.equal(typeof audio.playSealStamp, 'function', 'playSealStamp() must exist');
  assert.equal(typeof audio.getVolume, 'function', 'getVolume() must exist');
  assert.equal(typeof audio.setVolume, 'function', 'setVolume() must exist');
  assert.equal(audio.getVolume(), 50, 'Default initial volume must be 50');
  assert.equal(audio.stateProbe.volume, 50, 'stateProbe.volume must default to 50');

  audio.setVolume(75);
  assert.equal(audio.getVolume(), 75, 'getVolume() must return 75 after setVolume(75)');
  assert.equal(audio.stateProbe.volume, 75, 'stateProbe.volume must be 75');
  audio.setVolume(50); // restore

  // Test state probe
  assert.ok(audio.stateProbe, 'stateProbe must exist');
  assert.equal(audio.stateProbe.externalRequests, 0, 'externalRequests must be strictly 0');
  assert.equal(audio.stateProbe.version, '2.0.0-workshop-deluxe', 'version must be 2.0.0-workshop-deluxe');
  assert.equal(audio.stateProbe.bgmTotalBars, 16, 'bgmTotalBars must be 16 bars');
  assert.equal(Object.keys(audio.stateProbe.tracksActive).length, 4, 'must have 4 active BGM tracks');

  // Test classifyElementSfx semantic mapping
  assert.equal(audio.classifyElementSfx({ tagName: 'button', getAttribute: () => null, className: 'btn' }), 'wood');
  assert.equal(audio.classifyElementSfx({ tagName: 'div', getAttribute: () => null, className: 'gallery-choice' }), 'paper');
  assert.equal(audio.classifyElementSfx({ tagName: 'button', getAttribute: () => null, className: 'audio-switch__btn' }), 'jade');
  assert.equal(audio.classifyElementSfx({ tagName: 'button', getAttribute: (k) => k === 'data-sfx' ? 'paper' : null, className: '' }), 'paper');

  // Test SFX tracker
  audio._trackSfx('brush_print');
  assert.equal(audio.stateProbe.lastSfx, 'brush_print');
  assert.ok(audio.stateProbe.sfxCounts.brush_print >= 1);

  audio._trackSfx('quiz_ok');
  assert.equal(audio.stateProbe.lastSfx, 'quiz_ok');
  assert.ok(audio.stateProbe.sfxCounts.quiz_ok >= 1);

  // In headless Node.js without AudioContext, methods must gracefully not throw
  audio.playCarve();
  audio.playBrushAndPrint();
  audio.playConfirmPlate();
  audio.playAlignmentTick();
  audio.playPaintBloom();
  audio.playQuizSuccess();
  audio.playQuizRetry();
  audio.playSealStamp();
  audio.playUiSfx('wood');
  audio.playUiSfx('paper');
  audio.playUiSfx('jade');
  audio.playUiSfx('hover');

  return { audioInitialized: true, probeAvailable: true, fourTracks: true, zeroExternal: true };
});

await Promise.all(testRuns);
const passedCount = tests.filter(t => t.passed).length;
const failedCount = tests.length - passedCount;
const report = {
  buildId: CURRENT_BUILD_ID,
  executedAt: new Date().toISOString(),
  total: tests.length,
  passed: passedCount,
  failed: failedCount,
  tests,
};

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`Engine tests complete: ${passedCount}/${tests.length} passed. Report written to ${reportPath}`);
if (failedCount > 0) {
  process.exit(1);
}
