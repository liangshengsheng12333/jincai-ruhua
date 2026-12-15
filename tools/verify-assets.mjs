import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { CURRENT_BUILD_ID, sha256 } from './build-files.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const value = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const reportDir = path.resolve(pkgRoot, value('--output-dir', '验证记录'));
const buildDir = path.join(pkgRoot, 'builds', CURRENT_BUILD_ID);
const reportPath = path.join(reportDir, 'asset-results.json');

const bTrio001Dir = process.env.BASELINE_B_TRIO_001 || path.resolve(pkgRoot, '..', '..', '..', 'B-TRIO-001', 'package', '津彩入画_B-TRIO-001', 'builds', 'B-TRIO-001');
const bTrio002Dir = process.env.BASELINE_B_TRIO_002 || path.resolve(pkgRoot, '..', '..', '..', 'B-TRIO-002', 'package', '津彩入画_B-TRIO-002', 'builds', 'B-TRIO-002');
const hasB001 = fs.existsSync(bTrio001Dir);
const hasB002 = fs.existsSync(bTrio002Dir);

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngRgba(buf) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(buf.subarray(0, 8).equals(sig), true, 'Invalid PNG signature');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  assert.equal(bitDepth, 8, `Unsupported PNG bitDepth: ${bitDepth}`);
  assert.ok(colorType === 6 || colorType === 2, `Unsupported PNG colorType: ${colorType}`);
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  assert.equal(raw.length, height * (stride + 1));

  const unfilter = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    const prevOut = (y - 1) * stride;
    for (let x = 0; x < stride; x += 1) {
      const byte = raw[rowIn + x];
      const a = x >= bpp ? unfilter[rowOut + x - bpp] : 0;
      const b = y > 0 ? unfilter[prevOut + x] : 0;
      const c = x >= bpp && y > 0 ? unfilter[prevOut + x - bpp] : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (byte + paethPredictor(a, b, c)) & 0xff;
      unfilter[rowOut + x] = val;
    }
  }

  if (bpp === 4) {
    return { width, height, rgba: unfilter };
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < unfilter.length; i += 3, j += 4) {
    rgba[j] = unfilter[i];
    rgba[j + 1] = unfilter[i + 1];
    rgba[j + 2] = unfilter[i + 2];
    rgba[j + 3] = 255;
  }
  return { width, height, rgba };
}

const buildManifest = JSON.parse(fs.readFileSync(path.join(buildDir, 'BUILD.json'), 'utf8'));
const buildHashMap = new Map(buildManifest.files.map(f => [f.path, f]));

const artworkIds = ['lotus-and-carp', 'peony-and-bird', 'spring-children'];
const dynamicLayerNames = [
  'plate-1.png',
  'plate-2.png',
  'paint-1-1.png',
  'paint-1-2.png',
  'paint-1-3.png',
  'paint-2-1.png',
  'paint-2-2.png',
  'paint-2-3.png',
];

// The source separations remain disjoint. The working print deliberately
// overlaps a colored underprint and each fixed translucent brush layer.
function verifyRegisteredPrint(artDir, manifest, decoded) {
  const profile = manifest.registeredPrint || manifest.workbenchRegistration;
  const metadata = JSON.parse(fs.readFileSync(path.join(artDir, 'art.json'), 'utf8'));
  const directory = '/assets/artworks/' + manifest.artworkId + '/';
  assert.deepEqual(metadata.plates, profile.plates.map(name => directory + name));
  assert.deepEqual(metadata.paint, profile.paint.map(region => region.map(name => directory + name)));
  const names = [...profile.plates, ...profile.paint.flat()];
  const layers = names.map(name => {
    const bytes = fs.readFileSync(path.join(artDir, name));
    assert.equal(sha256(bytes), manifest.files.find(file => file.file === name)?.sha256);
    const image = decodePngRgba(bytes);
    assert.deepEqual([image.width, image.height], manifest.canvas);
    return image.rgba;
  });
  const [cool, warm, ...strokes] = layers;
  const originalCool = decoded.get('plate-1.png').rgba;
  const originalWarm = decoded.get('plate-2.png').rgba;
  const target = decoded.get('overview.png').rgba;
  const line = decoded.get('line.png').rgba;
  const blend = (front, back, a) => Math.round((front * a + back * (255 - a)) / 255);
  const paintMask = new Uint8Array(warm.length / 4);
  const visibleStrokes = [];
  let maxChannelDifference = 0;
  strokes.forEach((stroke, index) => {
    const original = decoded.get(path.basename(profile.paint.flat()[index])).rgba;
    let visiblePixels = 0;
    for (let i = 0; i < stroke.length; i += 4) {
      const alpha = stroke[i + 3];
      assert.equal(alpha > 0, original[i + 3] > 0, 'paint coverage changed');
      if (!alpha) continue;
      paintMask[i / 4] = 1;
      if (manifest.registeredPrint) assert.equal(warm[i + 3], 255, 'hole in registered warm underprint');
      let difference = 0;
      for (let c = 0; c < 3; c++) {
        const cooled = blend(cool[i + c], line[i + c], cool[i + 3]);
        const underprint = blend(warm[i + c], cooled, warm[i + 3]);
        const value = blend(stroke[i + c], underprint, alpha);
        maxChannelDifference = Math.max(maxChannelDifference, Math.abs(value - target[i + c]));
        difference = Math.max(difference, Math.abs(value - underprint));
      }
      if (difference >= 6) visiblePixels++;
    }
    assert.ok(visiblePixels > 0, 'brush layer has no visible pigment');
    visibleStrokes.push(visiblePixels);
  });
  for (let p = 0; p < paintMask.length; p++) {
    if (paintMask[p]) continue;
    for (let c = 0; c < 4; c++) {
      assert.equal(cool[p * 4 + c], originalCool[p * 4 + c]);
      assert.equal(warm[p * 4 + c], originalWarm[p * 4 + c]);
    }
  }
  assert.ok(maxChannelDifference <= 1, 'zero-offset print differs from reference');
  return {maxChannelDifference, visibleStrokePixelsByAtLeast6: visibleStrokes, identicalHitMasks: true};
}

const artworkReports = [];
let totalArtworkFiles = 0;
let matchedB001Count = 0;
let matchedB002Count = 0;

for (const artworkId of artworkIds) {
  const artDir = path.join(buildDir, 'assets', 'artworks', artworkId);
  const manifest = JSON.parse(fs.readFileSync(path.join(artDir, 'manifest.json'), 'utf8'));
  const fileNames = [
    'overview.png',
    'thumbnail.png',
    'line.png',
    'trace.png',
    'carve.png',
    ...dynamicLayerNames,
  ];

  const fileEntries = [];
  const decoded = new Map();

  for (const name of fileNames) {
    const relPath = `assets/artworks/${artworkId}/${name}`;
    const fullPath = path.join(buildDir, relPath);
    const buf = fs.readFileSync(fullPath);
    const hash = sha256(buf);
    const bytes = buf.length;

    const buildEntry = buildHashMap.get(relPath);
    assert.ok(buildEntry, `Missing ${relPath} in BUILD.json`);
    assert.equal(hash, buildEntry.sha256, `SHA-256 mismatch with BUILD.json for ${relPath}`);
    assert.equal(bytes, buildEntry.bytes, `Byte size mismatch with BUILD.json for ${relPath}`);

    const manifestExpected = manifest.files.find(f => f.file === name);
    assert.ok(manifestExpected, `Missing ${name} in ${artworkId}/manifest.json`);
    assert.equal(hash, manifestExpected.sha256, `SHA-256 mismatch with manifest.json for ${relPath}`);
    assert.equal(bytes, manifestExpected.bytes, `Byte size mismatch with manifest.json for ${relPath}`);
    if (name === 'overview.png') {
      assert.equal(hash, manifest.source.sha256, `overview.png SHA-256 mismatch with manifest.source.sha256`);
    }

    let sameAsB001 = null;
    if (fs.existsSync(path.join(bTrio001Dir, relPath))) {
      sameAsB001 = sha256(fs.readFileSync(path.join(bTrio001Dir, relPath))) === hash;
      assert.equal(sameAsB001, true, `${relPath} differs from B-TRIO-001`);
      if (sameAsB001) matchedB001Count += 1;
    }

    let sameAsB002 = null;
    if (fs.existsSync(path.join(bTrio002Dir, relPath))) {
      sameAsB002 = sha256(fs.readFileSync(path.join(bTrio002Dir, relPath))) === hash;
      assert.equal(sameAsB002, true, `${relPath} differs from B-TRIO-002`);
      if (sameAsB002) matchedB002Count += 1;
    }

    const img = decodePngRgba(buf);
    if (name === 'thumbnail.png') {
      assert.equal(img.width, 400);
      assert.equal(img.height, 320);
    } else {
      assert.equal(img.width, 1402);
      assert.equal(img.height, 1122);
    }
    decoded.set(name, img);
    totalArtworkFiles += 1;
    fileEntries.push({
      name,
      relPath,
      bytes,
      sha256: hash,
      width: img.width,
      height: img.height,
      sameAsBTrio001: sameAsB001,
      sameAsBTrio002: sameAsB002,
    });
  }

  // Verify 0 overlap among 8 dynamic layers and binary alpha (0 or 255)
  const totalPixels = 1402 * 1122;
  const seenMask = new Uint8Array(totalPixels);
  let overlapPixels = 0;
  let semiTransparentDynamicPixels = 0;
  const layerPixelCounts = {};

  for (const layerName of dynamicLayerNames) {
    const { rgba } = decoded.get(layerName);
    let activeCount = 0;
    for (let p = 0; p < totalPixels; p += 1) {
      const a = rgba[p * 4 + 3];
      if (a > 0) {
        activeCount += 1;
        if (a !== 255) semiTransparentDynamicPixels += 1;
        if (seenMask[p] !== 0) overlapPixels += 1;
        seenMask[p] = 1;
      }
    }
    layerPixelCounts[layerName] = activeCount;
  }
  assert.equal(overlapPixels, 0, `${artworkId} has overlapping pixels across dynamic layers`);
  assert.equal(semiTransparentDynamicPixels, 0, `${artworkId} has semi-transparent pixels in dynamic layers`);

  // Verify 9-layer zero-offset composite against overview.png
  // Paper background #fbe8cc = RGB(251, 232, 204)
  const comp = new Uint8Array(totalPixels * 4);
  for (let p = 0; p < totalPixels; p += 1) {
    comp[p * 4] = 251;
    comp[p * 4 + 1] = 232;
    comp[p * 4 + 2] = 204;
    comp[p * 4 + 3] = 255;
  }

  const orderedLayers = ['line.png', ...dynamicLayerNames];
  for (const layerName of orderedLayers) {
    const { rgba } = decoded.get(layerName);
    for (let p = 0; p < totalPixels; p += 1) {
      const idx = p * 4;
      const sa = rgba[idx + 3];
      if (sa === 255) {
        comp[idx] = rgba[idx];
        comp[idx + 1] = rgba[idx + 1];
        comp[idx + 2] = rgba[idx + 2];
        comp[idx + 3] = 255;
      } else if (sa > 0) {
        const inv = 255 - sa;
        comp[idx] = Math.round((rgba[idx] * sa + comp[idx] * inv) / 255);
        comp[idx + 1] = Math.round((rgba[idx + 1] * sa + comp[idx + 1] * inv) / 255);
        comp[idx + 2] = Math.round((rgba[idx + 2] * sa + comp[idx + 2] * inv) / 255);
        comp[idx + 3] = 255;
      }
    }
  }

  const overviewRgba = decoded.get('overview.png').rgba;
  let diffPixels = 0;
  for (let p = 0; p < totalPixels; p += 1) {
    const idx = p * 4;
    if (
      comp[idx] !== overviewRgba[idx] ||
      comp[idx + 1] !== overviewRgba[idx + 1] ||
      comp[idx + 2] !== overviewRgba[idx + 2] ||
      comp[idx + 3] !== overviewRgba[idx + 3]
    ) {
      diffPixels += 1;
    }
  }
  assert.equal(diffPixels, 0, `${artworkId} 9-layer composite differs from overview.png by ${diffPixels} pixels`);

  artworkReports.push({
    artworkId,
    dimensions: { width: 1402, height: 1122 },
    totalPixels,
    compositeDiffPixels: diffPixels,
    registeredPrint: verifyRegisteredPrint(artDir, manifest, decoded),
    dynamicOverlapPixels: overlapPixels,
    semiTransparentDynamicPixels,
    layerPixelCounts,
    files: fileEntries,
  });
}

// Verify 13 theme assets in assets/theme
const themeDir = path.join(buildDir, 'assets', 'theme');
const themeFiles = fs.readdirSync(themeDir).sort();
const themeEntries = [];
let matchedThemeB002Count = 0;

for (const name of themeFiles) {
  const relPath = `assets/theme/${name}`;
  const fullPath = path.join(buildDir, relPath);
  const buf = fs.readFileSync(fullPath);
  const hash = sha256(buf);
  const bytes = buf.length;
  const buildEntry = buildHashMap.get(relPath);
  assert.ok(buildEntry, `Missing ${relPath} in BUILD.json`);
  assert.equal(hash, buildEntry.sha256);
  assert.equal(bytes, buildEntry.bytes);

  let sameAsB002 = null;
  if (fs.existsSync(path.join(bTrio002Dir, relPath))) {
    sameAsB002 = sha256(fs.readFileSync(path.join(bTrio002Dir, relPath))) === hash;
    assert.equal(sameAsB002, true, `${relPath} differs from B-TRIO-002`);
    if (sameAsB002) matchedThemeB002Count += 1;
  }
  themeEntries.push({ name, relPath, bytes, sha256: hash, sameAsBTrio002: sameAsB002 });
}

const report = {
  buildId: CURRENT_BUILD_ID,
  executedAt: new Date().toISOString(),
  summary: {
    totalArtworkFiles,
    baselineBTrio001: hasB001 ? bTrio001Dir : 'not found; comparison skipped (set BASELINE_B_TRIO_001)',
    baselineBTrio002: hasB002 ? bTrio002Dir : 'not found; comparison skipped (set BASELINE_B_TRIO_002)',
    matchedBTrio001ArtworkFiles: hasB001 ? matchedB001Count : null,
    matchedBTrio002ArtworkFiles: hasB002 ? matchedB002Count : null,
    totalThemeFiles: themeEntries.length,
    matchedBTrio002ThemeFiles: hasB002 ? matchedThemeB002Count : null,
    allCompositeZeroDiff: artworkReports.every(r => r.compositeDiffPixels === 0),
    allDynamicZeroOverlap: artworkReports.every(r => r.dynamicOverlapPixels === 0),
  },
  artworks: artworkReports,
  themeAssets: themeEntries,
};

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
const cmp = (has, n, total, name) => (has ? `${n}/${total} match ${name}` : `${name} baseline not found, comparison skipped`);
console.log(
  `Asset verification complete: ${totalArtworkFiles} artwork files (0 diff pixels across 3 composites, ${cmp(hasB001, matchedB001Count, 39, 'B-TRIO-001')}, ${cmp(hasB002, matchedB002Count, 39, 'B-TRIO-002')}) + ${themeEntries.length} theme files (${cmp(hasB002, matchedThemeB002Count, 13, 'B-TRIO-002')}). Report written to ${reportPath}`,
);
