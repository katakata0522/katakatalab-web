const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const logic = require('../screenshot-crop/core.js');
const imageOps = require('../screenshot-crop/image.js');
const preview = require('../screenshot-crop/preview.js');
const zip = require('../screenshot-crop/zip.js');
const deviceProfiles = require('../screenshot-crop/device-profiles.js');
const cropPresets = require('../screenshot-crop/crop-presets.js');
const redaction = require('../screenshot-crop/redaction.js');

test('デフォルトの処理辺は上だけ', () => {
  assert.deepEqual(logic.defaultEdges(), {
    top: true,
    bottom: false,
    left: false,
    right: false,
  });
});

test('選んだ辺だけに自動クロップ値を適用する', () => {
  const crop = { top: 90, bottom: 100, left: 20, right: 30 };
  assert.deepEqual(
    logic.applyEdgeSelection(crop, { top: true, bottom: false, left: false, right: false }),
    { top: 90, bottom: 0, left: 0, right: 0 },
  );
  assert.deepEqual(
    logic.applyEdgeSelection(crop, { top: true, bottom: true, left: true, right: true }),
    crop,
  );
});

test('選択辺に推定値がない場合は小さいフォールバックを使う', () => {
  const result = logic.buildSelectedCrop(
    { top: 0, bottom: 0, left: 0, right: 0 },
    { top: false, bottom: false, left: true, right: true },
    1080,
    2400,
  );
  assert.ok(result.left > 0 && result.left <= 48);
  assert.ok(result.right > 0 && result.right <= 48);
  assert.equal(result.top, 0);
  assert.equal(result.bottom, 0);
});

test('対応するラスタ画像形式だけを許可する', () => {
  assert.equal(logic.isAllowedMimeType('image/png'), true);
  assert.equal(logic.isAllowedMimeType('image/jpeg'), true);
  assert.equal(logic.isAllowedMimeType('image/webp'), true);
  assert.equal(logic.isAllowedMimeType('image/svg+xml'), false);
  assert.equal(logic.isAllowedMimeType('image/gif'), false);
});

test('極端に大きい画像寸法を拒否する', () => {
  assert.equal(logic.validateImageDimensions(3840, 2160), '');
  assert.equal(logic.validateImageDimensions(12001, 1000), 'too-large-dimension');
  assert.equal(logic.validateImageDimensions(8000, 6000), 'too-many-pixels');
  assert.equal(logic.validateImageDimensions(0, 1000), 'invalid-size');
});

test('スマホ縦長・PC横長・一般画像を保守的に分類する', () => {
  assert.equal(logic.detectDeviceType(1080, 2400), 'phone-portrait');
  assert.equal(logic.detectDeviceType(1920, 1080), 'desktop-landscape');
  assert.equal(logic.detectDeviceType(800, 800), 'generic');
});

test('スマホ縦長の推定は上下候補を持つ', () => {
  const crop = logic.getNominalCrop(1080, 2400, 'phone-portrait', true);
  assert.ok(crop.top > 70 && crop.top < 130);
  assert.ok(crop.bottom > 80 && crop.bottom < 140);
  assert.equal(crop.left, 0);
  assert.equal(crop.right, 0);
});

test('PC自動判定は境界がなければ勝手に下を切らない', () => {
  const result = logic.estimateCrop(1920, 1080, 'auto', true, {});
  assert.equal(result.detected, 'desktop-landscape');
  assert.equal(result.crop.bottom, 0);
});

test('PCを明示指定するとタスクバー相当の候補を出す', () => {
  const result = logic.estimateCrop(1920, 1080, 'desktop', true, {});
  assert.ok(result.crop.bottom >= 50);
});

test('境界候補がある場合はスマホ自動判定へ反映する', () => {
  const result = logic.estimateCrop(1080, 2400, 'auto', true, {
    top: 82,
    bottom: 74,
  });
  assert.ok(result.crop.top > 82);
  assert.ok(result.crop.bottom > 74);
});

test('通常画面は端カットを主役にし、任意の隠す操作は折りたたむ', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');

  assert.match(html, /id="edgeTop"[^>]*checked/);
  assert.match(html, /id="edgeBottom"/);
  assert.match(html, /id="edgeLeft"/);
  assert.match(html, /id="edgeRight"/);
  assert.match(html, /id="saveButton"/);
  assert.match(html, /id="compareButton"/);
  assert.match(html, /class="advanced-panel"/);
  assert.match(html, /id="autoAgainButton"/);
  assert.match(html, /id="safeMargin"/);
  assert.match(html, /id="cropTop"/);

  assert.doesNotMatch(html, /data-edge-preset=/);
  assert.doesNotMatch(html, /data-effect=/);
  assert.doesNotMatch(html, /rememberSettings/);
  assert.doesNotMatch(html, /おすすめ/);
  assert.match(html, /id="redactionPanel"/);
  assert.match(html, /data-redaction-tool="black"/);
  assert.match(html, /data-redaction-tool="blur"/);
  assert.doesNotMatch(html, /id="redactionPanel"[^>]*open/);
});

test('通常UIは説明の重複を減らし、判定詳細を詳細設定へ退避する', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'style.css'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');

  assert.doesNotMatch(html, /スクショのプライバシー対策/);
  assert.doesNotMatch(html, /まずここから/);
  assert.doesNotMatch(html, />STEP 2</);
  assert.doesNotMatch(html, />STEP 3</);
  assert.doesNotMatch(html, /WHY THIS TOOL/);
  assert.match(html, /こんな時に便利/);
  assert.match(html, /元画像と比較/);
  assert.match(html, /class="detected-inline"/);
  assert.match(html, /id="batchProgress"[^>]*hidden/);
  assert.match(html, /画像ごとに合う辺を自動で選びます/);

  const edgeBlock = html.match(/<fieldset class="edge-fieldset[\s\S]*?<\/fieldset>/)?.[0] || '';
  assert.doesNotMatch(edgeBlock, /<small>/);

  assert.match(css, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(min-width: 821px\) and \(min-height: 651px\)/);
  assert.match(css, /\.control-column \{\s*position: sticky;/);
  assert.match(css, /body\.has-editor \.export-card > #saveButton/);
  assert.match(script, /classList\.toggle\('has-batch', count > 1\)/);
  assert.match(script, /els\.batchProgress\.hidden = count <= 1/);
});

test('高速アクションUIは通常画面を増やしすぎず、対応時だけ使える', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  const imageSource = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'image.js'), 'utf8');

  assert.match(html, /id="readyHint"/);
  assert.match(html, /id="copyButton"[^>]*hidden/);
  assert.match(html, /id="quickActionDock"[^>]*hidden/);
  assert.match(html, /id="quickSaveButton"/);
  assert.match(html, /id="quickCopyButton"[^>]*hidden/);
  assert.match(html, /id="quickShareButton"[^>]*hidden/);
  assert.match(html, /id="saveAllIndividualButton"[^>]*hidden/);
  assert.match(html, /id="batchAutoNote"[^>]*hidden/);

  assert.match(script, /navigator\.clipboard\?\.write/);
  assert.match(script, /new window\.ClipboardItem\(\{ 'image\/png': blobPromise \}\)/);
  assert.match(script, /document\.body\.classList\.toggle\('has-editor'/);
  assert.match(script, /切り取り位置を確認して保存/);
  assert.match(script, /枚を個別保存/);
  assert.match(script, /枚を1つにまとめる（ZIP）/);
  assert.match(imageSource, /options\.mime \|\| outputMime\(file\)/);
});

test('複数枚選択と一括ZIP保存のUIを持つ', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const coreSource = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'core.js'), 'utf8');
  const zipSource = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'zip.js'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');

  assert.match(html, /id="fileInput"[^>]*multiple/);
  assert.match(html, /id="batchStrip"/);
  assert.match(html, /id="batchList"/);
  assert.match(html, /id="saveAllIndividualButton"/);
  assert.match(html, /id="saveAllButton"/);
  assert.match(html, /id="removeCurrentButton"/);
  assert.match(html, /1〜8枚/);

  assert.match(coreSource, /maxBatchCount:\s*8/);
  assert.match(coreSource, /maxBatchBytes:\s*50 \* 1024 \* 1024/);
  assert.match(script, /saveAllIndividually/);
  assert.match(script, /downloads\.forEach\(\(\{ blob, name \}\) => triggerDownload\(blob, name\)\)/);
  assert.match(script, /createStoredZip/);
  assert.match(zipSource, /application\/zip/);
  assert.match(zipSource, /crc32/);
  assert.doesNotMatch(html, /jszip/i);
  assert.doesNotMatch(script, /JSZip/);
});

test('隠す範囲は逆向きドラッグと画像外を安全に正規化する', () => {
  assert.deepEqual(
    redaction.normalizeRedaction({ x: 90, y: 80 }, { x: -10, y: 20 }, 100, 100, 'blur'),
    { x: 0, y: 20, width: 90, height: 60, mode: 'blur' },
  );
  assert.equal(
    redaction.normalizeRedaction({ x: 10, y: 10 }, { x: 12, y: 12 }, 100, 100, 'black'),
    null,
  );
});

test('隠す範囲はクロップ後の出力座標へクリップして投影する', () => {
  assert.deepEqual(
    redaction.projectRedaction(
      { x: 0, y: 40, width: 100, height: 80, mode: 'black' },
      { top: 50, right: 0, bottom: 0, left: 20 },
      200,
      200,
      180,
      150,
    ),
    { x: 0, y: 0, width: 80, height: 70, mode: 'black' },
  );
});

test('CRC32は既知値を返す', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(zip.crc32(bytes), 0xcbf43926);
});

test('デコードキャッシュは同じ画像の同時デコードを1回にまとめる', async () => {
  let decodeCount = 0;
  const cache = imageOps.createDecodeCache({
    maxEntries: 2,
    maxPixels: 1_000_000,
    decode: async () => {
      decodeCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { naturalWidth: 100, naturalHeight: 100, src: 'decoded' };
    },
  });

  const [a, b] = await Promise.all([
    cache.get(1, 'blob:a'),
    cache.get(1, 'blob:a'),
  ]);
  assert.equal(a, b);
  assert.equal(decodeCount, 1);
  assert.equal(cache.stats().entries, 1);
  assert.equal(cache.stats().pending, 0);
});

test('削除された保留中デコードはキャッシュへ復活しない', async () => {
  let resolveDecode;
  const cache = imageOps.createDecodeCache({
    maxEntries: 2,
    maxPixels: 1_000_000,
    decode: () => new Promise((resolve) => { resolveDecode = resolve; }),
  });

  const pending = cache.get(7, 'blob:pending');
  cache.remove(7);
  resolveDecode({ naturalWidth: 100, naturalHeight: 100, src: 'decoded' });
  await assert.rejects(pending, /decode-cancelled/);
  assert.equal(cache.stats().entries, 0);
});

test('デコードキャッシュは件数上限を守り、利用中Imageを破壊しない', async () => {
  const images = new Map();
  const cache = imageOps.createDecodeCache({
    maxEntries: 2,
    maxPixels: 1_000_000,
    decode: async (url) => {
      const image = { naturalWidth: 100, naturalHeight: 100, src: url };
      images.set(url, image);
      return image;
    },
  });

  await cache.get(1, 'blob:1');
  await cache.get(2, 'blob:2');
  await cache.get(3, 'blob:3');
  assert.equal(cache.stats().entries, 2);
  assert.equal(images.get('blob:1').src, 'blob:1');
  cache.clear();
  assert.equal(cache.stats().entries, 0);
});

test('プレビュー計算は表示サイズと選択辺を純粋ロジックとして扱う', () => {
  const layout = preview.computeLayout(1080, 2400, 500, 850, logic.CONFIG);
  assert.ok(layout.scale > 0 && layout.scale < 1);
  assert.ok(layout.drawW <= 500);

  const edge = preview.closestEdge({
    position: { x: layout.drawW / 2, y: 20 },
    canvasWidth: layout.drawW,
    canvasHeight: layout.drawH,
    imageWidth: 1080,
    imageHeight: 2400,
    crop: { top: 80, bottom: 0, left: 0, right: 0 },
    enabledEdges: { top: true, bottom: false, left: false, right: false },
  });
  assert.equal(edge, 'top');
});

test('ZIP生成器は複数エントリを正しいローカルZIPへまとめる', async () => {
  const blob = await zip.createStoredZip([
    { name: '01-a.txt', blob: new Blob(['alpha']) },
    { name: '02-b.txt', blob: new Blob(['beta']) },
  ]);
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  assert.ok(bytes.includes(Buffer.from('01-a.txt')));
  assert.ok(bytes.includes(Buffer.from('02-b.txt')));
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
});

test('PWA manifestはスクショ端カット専用scopeとstandalone起動を持つ', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'manifest.webmanifest'), 'utf8')
  );

  assert.equal(manifest.id, '/screenshot-crop/');
  assert.equal(manifest.start_url, '/screenshot-crop/');
  assert.equal(manifest.scope, '/screenshot-crop/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.name, 'スクショ端カット');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
  assert.ok(manifest.icons.some((icon) => /192x192/.test(icon.sizes)));
  assert.ok(manifest.icons.some((icon) => /512x512/.test(icon.sizes)));
  assert.ok(manifest.icons.some((icon) => /maskable/.test(icon.purpose || '')));
});

test('PWA Service Workerはツール本体をプリキャッシュし、scope外を横取りしない', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'sw.js'), 'utf8');

  assert.match(sw, /screenshot-crop-static-[^']+/);
  assert.match(sw, /APP_SCOPE_PATH = '\/screenshot-crop\/'/);
  assert.match(sw, /'\.\/index\.html'/);
  assert.match(sw, /'\.\/style\.css'/);
  assert.match(sw, /'\.\/core\.js'/);
  assert.match(sw, /'\.\/device-profiles\.js'/);
  assert.match(sw, /'\.\/crop-presets\.js'/);
  assert.match(sw, /'\.\/redaction\.js'/);
  assert.match(sw, /'\.\/image\.js'/);
  assert.match(sw, /'\.\/preview\.js'/);
  assert.match(sw, /'\.\/zip\.js'/);
  assert.match(sw, /'\.\/script\.js'/);
  assert.match(sw, /'\.\/pwa\.js'/);
  assert.match(sw, /'\.\/manifest\.webmanifest'/);
  assert.match(sw, /'\.\/pwa-icon\.svg'/);
  assert.match(sw, /url\.pathname\.startsWith\(APP_SCOPE_PATH\)/);
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /SKIP_WAITING/);
});

test('PWA登録はインストール・iOS案内・更新フローを持つ', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const pwa = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'pwa.js'), 'utf8');

  assert.match(html, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /apple-mobile-web-app-title/);
  assert.match(html, /id="pwaInstallButton"[^>]*hidden/);
  assert.match(html, /\.\/pwa\.js\?v=/);

  assert.match(pwa, /beforeinstallprompt/);
  assert.match(pwa, /appinstalled/);
  assert.match(pwa, /registerToolUpdates\('\.\/sw\.js', '\.\/'/);
  assert.match(pwa, /ホーム画面に追加/);
  assert.match(pwa, /screenshot-crop-before-update/);
  assert.doesNotMatch(pwa, /SKIP_WAITING|更新する/);
  assert.doesNotMatch(pwa, /localStorage|sessionStorage|indexedDB/);
});

test('公開HTMLはプライバシー・SEO・アクセシビリティ契約を持つ', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');

  assert.match(html, /画像はこの端末から外へ送りません/);
  assert.match(html, /ブラウザ内だけで処理します/);
  assert.match(html, /画像本体をサーバーや外部AIへ送りません/);
  assert.match(html, /位置情報や撮影日時は引き継ぎません/);
  assert.match(html, /meta name="referrer" content="no-referrer"/);
  assert.match(html, /og:locale/);
  assert.match(html, /og:image:alt/);
  assert.match(html, /twitter:image:alt/);
  assert.match(html, /<input\b[^>]*\bid="fileInput"[^>]*\btype="file"[^>]*>/);
  assert.match(html, /accept="\.png,\.jpg,\.jpeg,\.webp,image\/png,image\/jpeg,image\/webp"[^>]*\bmultiple\b/);
  assert.match(html, /aria-labelledby="upload-label"[^>]*>\s*<label\b[^>]*\bfor="fileInput"/);
  assert.match(html, /"@type": "WebApplication"/);
  assert.match(html, /"price": "0"/);
  assert.match(html, /"@type": "BreadcrumbList"/);
});

test('画像本体は通信・永続保存せず、切り取り位置だけ端末内に保存する', () => {
  const processingFiles = ['core.js', 'redaction.js', 'image.js', 'preview.js', 'zip.js', 'script.js'].map((name) =>
    fs.readFileSync(path.join(ROOT, 'screenshot-crop', name), 'utf8')
  );
  const source = processingFiles.join('\n');
  const profileSource = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'device-profiles.js'), 'utf8');
  const presetSource = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'crop-presets.js'), 'utf8');

  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /XMLHttpRequest/);
  assert.doesNotMatch(source, /localStorage/);
  assert.doesNotMatch(source, /sessionStorage/);
  assert.doesNotMatch(source, /indexedDB/);
  assert.doesNotMatch(source, /sendBeacon/);
  assert.doesNotMatch(source, /WebSocket/);
  assert.match(source, /canvas\.toBlob/);
  assert.match(source, /EXIF\/GPS\/camera metadata is not inherited/);
  assert.match(source, /pagehide/);

  assert.match(profileSource, /localStorage/);
  assert.doesNotMatch(profileSource, /FileReader|createObjectURL|thumbnail|EXIF|fileName|filename|imageData/);
  assert.match(presetSource, /localStorage/);
  assert.doesNotMatch(presetSource, /FileReader|createObjectURL|thumbnail|EXIF|fileName|filename|imageData/);
});

test('ロジック・ZIP・UIを分離して読み込む', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  const zipSource = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'zip.js'), 'utf8');

  assert.match(html, /\.\/core\.js/);
  assert.match(html, /\.\/device-profiles\.js/);
  assert.match(html, /\.\/crop-presets\.js/);
  assert.match(html, /\.\/redaction\.js/);
  assert.match(html, /\.\/image\.js/);
  assert.match(html, /\.\/preview\.js/);
  assert.match(html, /\.\/zip\.js/);
  assert.match(html, /\.\/script\.js/);
  assert.ok(html.indexOf('./core.js') < html.indexOf('./device-profiles.js'));
  assert.ok(html.indexOf('./device-profiles.js') < html.indexOf('./crop-presets.js'));
  assert.ok(html.indexOf('./crop-presets.js') < html.indexOf('./redaction.js'));
  assert.ok(html.indexOf('./redaction.js') < html.indexOf('./image.js'));
  assert.ok(html.indexOf('./image.js') < html.indexOf('./preview.js'));
  assert.ok(html.indexOf('./preview.js') < html.indexOf('./zip.js'));
  assert.ok(html.indexOf('./zip.js') < html.indexOf('./script.js'));
  assert.match(script, /window\.ScreenshotCropCore/);
  assert.match(script, /window\.ScreenshotCropDeviceProfiles/);
  assert.match(script, /window\.ScreenshotCropPresets/);
  assert.match(script, /window\.ScreenshotCropRedaction/);
  assert.match(script, /window\.ScreenshotCropImage/);
  assert.match(script, /window\.ScreenshotCropPreview/);
  assert.match(script, /window\.ScreenshotCropZip/);
  assert.doesNotMatch(script, /function crc32\(/);
  assert.doesNotMatch(script, /function estimateCrop\(/);
  assert.doesNotMatch(script, /function analyzeImageEdges\(/);
  assert.doesNotMatch(script, /function exportCroppedBlob\(/);
  assert.doesNotMatch(script, /function drawActiveBoundaries\(/);
  assert.doesNotMatch(script, /function closestEdge\(/);
  assert.match(zipSource, /localParts\.push\(localHeader, nameBytes, entry\.blob\)/);
});

test('クリップボード向け書き出しはPNGを指定できる', () => {
  const source = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'image.js'), 'utf8');
  assert.match(source, /options = \{\}/);
  assert.match(source, /options\.mime \|\| outputMime\(file\)/);
});

test('画像処理モジュールは縮小サムネイルとCanvas書き出しを担当する', () => {
  const source = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'image.js'), 'utf8');
  assert.match(source, /createThumbnailBlob/);
  assert.match(source, /thumbnailSize/);
  assert.match(source, /exportCroppedBlob/);
  assert.match(source, /analyzeImageEdges/);
});

test('UIコントローラはLRUを操作用デコードに限定する', () => {
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  assert.match(script, /decodeCache\.get\(item\.id, item\.objectUrl\)/);
  assert.match(script, /decodedImage \|\| await decodeObjectUrl\(item\.objectUrl\)/);
  assert.match(script, /decodeCache\.remove\(item\.id\)/);
  assert.match(script, /decodeCache\.clear\(\)/);
});

test('バッチ一覧はイベント委譲し、項目ごとのclick listenerを作らない', () => {
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  assert.match(script, /batchList\.addEventListener\('click', onBatchListClick\)/);
  const createBlock = script.match(/function createBatchButton[\s\S]*?\n  \}/)?.[0] || '';
  assert.doesNotMatch(createBlock, /addEventListener/);
});

test('次画像はアイドル時間に先読みして自動判定する', () => {
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  assert.match(script, /scheduleNextItemPreparation/);
  assert.match(script, /requestIdleCallback/);
  assert.match(script, /decodeItem\(nextItem\)/);
  assert.match(script, /computeAutoForItem\(nextItem, image\)/);
  assert.match(script, /nextPreparationToken/);
  assert.match(script, /state\.items\[state\.currentIndex \+ 1\] !== nextItem/);
});

test('高頻度のプレビュー更新はrequestAnimationFrameで集約する', () => {
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  assert.match(script, /scheduleInteractiveRender/);
  assert.match(script, /requestAnimationFrame/);
  assert.match(script, /flushInteractiveRender/);
});

test('複数枚サムネイルは元画像URLを直接imgへ差し込まない', () => {
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  assert.match(script, /thumbnailUrl/);
  assert.match(script, /thumbnailFailed/);
  assert.match(script, /createThumbnailBlob/);
  assert.match(script, /requestIdleCallback/);
  assert.match(script, /getPreviewBase/);
  assert.match(script, /previewCache/);
  assert.doesNotMatch(script, /image\.src = item\.objectUrl;\s*image\.alt = ''/);
});

test('ツールはローカルCSS・JSだけで成立し、外部画像処理ライブラリを読み込まない', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  assert.match(html, /\.\/style\.css/);
  assert.match(html, /\.\/core\.js/);
  assert.match(html, /\.\/device-profiles\.js/);
  assert.match(html, /\.\/crop-presets\.js/);
  assert.match(html, /\.\/image\.js/);
  assert.match(html, /\.\/preview\.js/);
  assert.match(html, /\.\/zip\.js/);
  assert.match(html, /\.\/script\.js/);
  assert.match(html, /\.\/pwa\.js/);
  assert.doesNotMatch(html, /<script[^>]+https?:\/\//i);
});

test('短い画面ではクイック操作を固定表示できる', () => {
  const css = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'style.css'), 'utf8');
  assert.match(css, /@media \(max-height: 650px\) and \(min-width: 700px\)/);
  assert.match(css, /body\.has-editor \.quick-action-dock:not\(\[hidden\]\)/);
  assert.match(css, /body\.has-editor \.tools-link/);
});




test('初見の2340×1080はPCへ決め打ちせず、保存済み端末設定を優先できる', () => {
  assert.equal(logic.detectDeviceType(2340, 1080), 'generic');
  assert.equal(logic.detectDeviceType(1920, 1080), 'desktop-landscape');

  const landscape = logic.estimateCrop(2340, 1080, 'phone-landscape', true, {});
  assert.ok(landscape.crop.top > 0);
  assert.equal(landscape.crop.bottom, 0);
  assert.equal(landscape.crop.left, 0);
  assert.equal(landscape.crop.right, 0);
});

test('1080×2340で覚えた278pxは1080×5000でも高さ比例せず278pxのまま', () => {
  const first = deviceProfiles.upsertProfile([], {
    width: 1080,
    height: 2340,
    detected: 'phone-portrait',
    edge: 'top',
    cropPx: 278,
  });
  assert.equal(first.changed, true);
  assert.equal(first.created, true);

  const match = deviceProfiles.resolveProfile(first.profiles, 1080, 5000);
  assert.equal(match.matchType, 'profile');
  assert.equal(match.detected, 'phone-portrait');
  assert.equal(match.profile.cropPx, 278);
  assert.equal(match.profile.baseWidth, 1080);
  assert.equal(match.profile.baseHeight, 2340);
});

test('ロングスクショで300pxへ変更すると同じ縦プロフィールだけを更新する', () => {
  const first = deviceProfiles.upsertProfile([], {
    width: 1080,
    height: 2340,
    detected: 'phone-portrait',
    edge: 'top',
    cropPx: 278,
  });
  const updated = deviceProfiles.upsertProfile(first.profiles, {
    width: 1080,
    height: 5000,
    detected: 'phone-portrait',
    edge: 'top',
    cropPx: 300,
  });

  assert.equal(updated.changed, true);
  assert.equal(updated.created, false);
  assert.equal(updated.profiles.length, 1);
  assert.equal(updated.profile.cropPx, 300);
  assert.equal(updated.profile.baseWidth, 1080);
  assert.equal(updated.profile.baseHeight, 2340);

  const same = deviceProfiles.upsertProfile(updated.profiles, {
    width: 1080,
    height: 5000,
    detected: 'phone-portrait',
    edge: 'top',
    cropPx: 300,
  });
  assert.equal(same.changed, false);
});

test('縦プロフィールがある2340×1080は同じスマホ横向き候補になり、別設定を持てる', () => {
  const portrait = deviceProfiles.upsertProfile([], {
    width: 1080,
    height: 2340,
    detected: 'phone-portrait',
    edge: 'top',
    cropPx: 278,
  });
  const rotated = deviceProfiles.resolveProfile(portrait.profiles, 2340, 1080);

  assert.equal(rotated.matchType, 'rotated-device');
  assert.equal(rotated.detected, 'phone-landscape');
  assert.equal(rotated.suggestedEdge, 'top');
  assert.equal(rotated.profile, null);

  const landscape = deviceProfiles.upsertProfile(portrait.profiles, {
    width: 2340,
    height: 1080,
    detected: 'phone-landscape',
    edge: 'top',
    cropPx: 64,
  });
  assert.equal(landscape.profiles.length, 2);
  assert.equal(landscape.profile.deviceKey, portrait.profile.deviceKey);

  const resolved = deviceProfiles.resolveProfile(landscape.profiles, 2340, 1080);
  assert.equal(resolved.matchType, 'profile');
  assert.equal(resolved.profile.cropPx, 64);
  assert.equal(resolved.profile.edge, 'top');
});

test('PCは下側のpxを別プロフィールとして記憶できる', () => {
  const pc = deviceProfiles.upsertProfile([], {
    width: 1920,
    height: 1080,
    detected: 'desktop-landscape',
    edge: 'bottom',
    cropPx: 48,
  });
  const resolved = deviceProfiles.resolveProfile(pc.profiles, 1920, 1080);
  assert.equal(resolved.detected, 'desktop-landscape');
  assert.equal(resolved.profile.edge, 'bottom');
  assert.equal(resolved.profile.cropPx, 48);
});

test('端末設定の永続化には画像・ファイル名・EXIFを含めない', () => {
  const memory = new Map();
  const storage = {
    getItem(key) { return memory.get(key) || null; },
    setItem(key, value) { memory.set(key, value); },
  };
  const result = deviceProfiles.upsertProfile([], {
    width: 1080,
    height: 2340,
    detected: 'phone-portrait',
    edge: 'top',
    cropPx: 278,
  });

  assert.equal(deviceProfiles.saveProfiles(result.profiles, storage), true);
  const raw = memory.get(deviceProfiles.STORAGE_KEY);
  assert.match(raw, /"cropPx":278/);
  assert.doesNotMatch(raw, /"(?:file|fileName|filename|exif|thumbnail)"|data:image|blob:/i);

  const loaded = deviceProfiles.loadProfiles(storage);
  assert.equal(loaded.length, 1);
  assert.deepEqual(Object.keys(loaded[0]).sort(), [
    'baseHeight',
    'baseWidth',
    'cropPx',
    'deviceClass',
    'deviceKey',
    'edge',
    'orientation',
    'version',
  ]);
});

test('保存・コピー・共有・ZIPの成功後にだけ端末設定を確定し、通知は非モーダル', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'style.css'), 'utf8');

  assert.match(html, /id="profileToast"[^>]*role="status"/);
  assert.doesNotMatch(html, /覚えますか/);
  assert.match(script, /rememberSuccessfulItems\(\[item\]\)/);
  assert.match(script, /rememberSuccessfulItems\(items\)/);
  assert.match(script, /const items = \[\.\.\.state\.items\]/);
  assert.match(script, /items\.every\(\(item, index\) => item === state\.items\[index\]\)/);
  assert.match(script, /9000/);
  assert.match(script, /この切り取り位置を覚えました/);
  assert.match(css, /\.profile-toast/);
  assert.match(css, /pointer-events:\s*none/);
});

test('複数画像は各itemが個別の切る辺と端末照合結果を保持する', () => {
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  assert.match(script, /enabledEdges:\s*null/);
  assert.match(script, /profileMatch:\s*null/);
  assert.match(script, /resolveProfile\(state\.profiles, width, height\)/);
  assert.match(script, /item\.enabledEdges = edgesForAutoType/);
  assert.match(script, /prepareItemForExport\(item\)/);
});


test('辺のON/OFFは現在画像だけに適用し、他画像の自動判定を上書きしない', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  const handler = script.match(/els\.edgeInputs\.forEach\(\(input\) => \{[\s\S]*?els\.modeButtons\.forEach/)?.[0] || '';

  assert.match(html, /いま表示している画像だけに反映します/);
  assert.match(handler, /const item = currentItem\(\)/);
  assert.match(handler, /item\.enabledEdges = cloneEdges\(state\.enabledEdges\)/);
  assert.match(handler, /state\.manualTouched = true/);
  assert.match(handler, /item\.manualTouched = true/);
  assert.match(handler, /item\.inheritedBatchAdjustment = false/);
  assert.match(handler, /state\.lastManualBatchAdjustment = null/);
  assert.doesNotMatch(handler, /state\.items\.forEach/);
});

test('黄色ガイドは中央ハンドルなしの均一な細線にする', () => {
  const previewSource = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'preview.js'), 'utf8');
  assert.match(previewSource, /strokeStyle = '#f6c344'/);
  assert.match(previewSource, /lineWidth = 1\.5/);
  assert.doesNotMatch(previewSource, /drawHandle|roundRect/);
});

test('同一バッチでは直近の手動調整値を同系統の次画像へ引き継ぐ', () => {
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');

  assert.match(script, /lastManualBatchAdjustment:\s*null/);
  assert.match(script, /function recordManualBatchAdjustment\(edge\)/);
  assert.match(script, /function canApplyManualBatchAdjustment\(item, adjustment\)/);
  assert.match(script, /function applyManualBatchAdjustment\(item\)/);
  assert.match(script, /item\.detected !== adjustment\.detected/);
  assert.match(script, /item\.manualTouched \|\| item\.saved/);
  assert.match(script, /recordManualBatchAdjustment\(state\.draggingEdge\)/);
  assert.match(script, /recordManualBatchAdjustment\(edge\)/);
});

test('複数画像はZIPと通常画像の個別保存を選べる', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');

  assert.match(html, /id="saveAllIndividualButton"/);
  assert.match(html, /未確認の画像も自動候補のまま処理できます/);
  assert.match(script, /async function saveAllIndividually\(event\)/);
  assert.match(script, /複数ダウンロードの確認/);
  assert.match(script, /rememberSuccessfulItems\(items\)/);
  assert.match(script, /const items = \[\.\.\.state\.items\]/);
  assert.match(script, /items\.every\(\(item, index\) => item === state\.items\[index\]\)/);
});


test('プリセットは3枠だけを持ち、上下左右のON/OFFとpxだけを保存する', () => {
  const initial = cropPresets.emptyPresets();
  assert.equal(initial.length, 3);
  assert.deepEqual(initial, [null, null, null]);

  const saved = cropPresets.setPreset(
    initial,
    1,
    { top: true, bottom: true, left: false, right: false },
    { top: 278, bottom: 40, left: 12, right: 14 },
  );
  assert.equal(saved.changed, true);
  assert.deepEqual(saved.preset, {
    version: 1,
    slot: 1,
    enabledEdges: { top: true, bottom: true, left: false, right: false },
    crop: { top: 278, bottom: 40, left: 0, right: 0 },
  });
  assert.equal(saved.presets[1], null);
  assert.equal(saved.presets[2], null);
});

test('プリセットのpx値はロングスクショでも割合変換せずそのまま保持する', () => {
  const saved = cropPresets.setPreset(
    cropPresets.emptyPresets(),
    1,
    { top: true, bottom: false, left: false, right: false },
    { top: 278, bottom: 0, left: 0, right: 0 },
  );

  const preset = cropPresets.getPreset(saved.presets, 1);
  assert.equal(preset.crop.top, 278);
  assert.equal(logic.normalizeCrop(preset.crop, 1080, 5000).top, 278);
});

test('プリセットは明示保存・明示上書き・明示削除だけで変わる', () => {
  const first = cropPresets.setPreset(
    cropPresets.emptyPresets(),
    2,
    { top: true, bottom: false, left: false, right: false },
    { top: 278, bottom: 0, left: 0, right: 0 },
  );
  assert.equal(cropPresets.getPreset(first.presets, 2).crop.top, 278);

  const overwritten = cropPresets.setPreset(
    first.presets,
    2,
    { top: true, bottom: false, left: false, right: false },
    { top: 282, bottom: 0, left: 0, right: 0 },
  );
  assert.equal(cropPresets.getPreset(overwritten.presets, 2).crop.top, 282);

  const deleted = cropPresets.deletePreset(overwritten.presets, 2);
  assert.equal(deleted.deleted, true);
  assert.equal(cropPresets.getPreset(deleted.presets, 2), null);
});

test('プリセット永続化に画像・ファイル名・解像度を含めない', () => {
  const memory = new Map();
  const storage = {
    getItem(key) { return memory.get(key) || null; },
    setItem(key, value) { memory.set(key, value); },
  };
  const result = cropPresets.setPreset(
    cropPresets.emptyPresets(),
    3,
    { top: true, bottom: true, left: false, right: false },
    { top: 278, bottom: 42, left: 0, right: 0 },
  );

  assert.equal(cropPresets.savePresets(result.presets, storage), true);
  const raw = memory.get(cropPresets.STORAGE_KEY);
  assert.match(raw, /"slot":3/);
  assert.match(raw, /"top":278/);
  assert.doesNotMatch(raw, /file|filename|thumbnail|exif|width|height|data:image|blob:/i);

  const loaded = cropPresets.loadPresets(storage);
  assert.equal(loaded.length, 3);
  assert.equal(loaded[2].crop.bottom, 42);
});

test('プリセットUIは画像より後の操作欄に置き、保存・上書き・削除を明示操作にする', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');

  assert.equal((html.match(/data-preset-slot="/g) || []).length, 3);
  assert.match(html, /id="presetSlot1"/);
  assert.match(html, /id="presetSlot2"/);
  assert.match(html, /id="presetSlot3"/);
  assert.match(html, /id="presetSaveButton"/);
  assert.match(html, /id="presetDeleteButton"[^>]*hidden/);
  assert.ok(html.indexOf('id="presetBar"') > html.indexOf('id="edge-control-title"'));
  assert.ok(html.indexOf('id="presetBar"') < html.indexOf('class="export-card"'));

  assert.match(script, /applyPresetToCurrentImage/);
  assert.match(script, /現在の切り方で上書き/);
  assert.match(script, /現在の切り方を保存/);
  assert.match(script, /deleteSelectedPreset/);
  assert.doesNotMatch(script, /recordManualBatchAdjustment\([^)]*preset/i);
});


test('スマホ版は画像を主役にしつつ主要操作を44px以上で押しやすくする', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'style.css'), 'utf8');

  assert.match(html, /id="removeCurrentButton"[^>]*aria-label="現在の画像を一覧から外す"[^>]*>画像を外す<\/button>/);
  assert.match(css, /@media \(max-width: 560px\)[\s\S]*grid-template-columns: minmax\(0, 1fr\) auto/);
  assert.match(css, /#replaceButton[\s\S]*min-height: 44px/);
  assert.match(css, /#removeCurrentButton[\s\S]*min-height: 44px/);
  assert.match(css, /preview-toolbar-simple \.compare-button[\s\S]*min-height: 44px/);
  assert.match(css, /grid-template-columns: repeat\(3, 44px\)/);
  assert.match(css, /\.preset-slot \{[\s\S]*min-height: 44px/);
  assert.match(css, /\.batch-arrow \{[\s\S]*width: 44px;[\s\S]*height: 44px/);
  assert.match(css, /\.quick-action-dock \.quick-action \{[\s\S]*min-height: 44px/);
});


test('複数枚は未確認・自動・調整済・保存済の状態を見分けて次の未確認へ移動できる', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'style.css'), 'utf8');

  assert.match(html, /id="batchReview"[^>]*hidden/);
  assert.match(html, /id="batchReviewText"/);
  assert.match(html, /id="reviewNextButton"[^>]*hidden>未確認を見る<\/button>/);
  assert.match(script, /visited:\s*false/);
  assert.match(script, /item\.visited = true/);
  assert.match(script, /function batchStatus\(item\)/);
  assert.match(script, /未確認/);
  assert.match(script, /調整済/);
  assert.match(script, /保存済/);
  assert.match(script, /function activateNextUnreviewed\(\)/);
  assert.match(script, /state\.items\.findIndex\(\(item\) => !item\.visited\)/);
  assert.match(css, /batch-item\[data-status="unreviewed"\]/);
  assert.match(css, /batch-item\[data-status="auto"\]/);
  assert.match(css, /batch-item\[data-status="adjusted"\]/);
  assert.match(css, /batch-item\[data-status="saved"\]/);
});

test('編集開始後は説明コンテンツを退避し、プライバシー説明を一行に絞る', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'style.css'), 'utf8');

  assert.match(html, /class="privacy-inline-note">🔒 画像本体をサーバーや外部AIへ送りません<\/p>/);
  assert.doesNotMatch(html, /class="privacy-note"/);
  assert.match(html, /id="exportPrivacy">位置情報や撮影日時は引き継ぎません。<\/p>/);
  assert.match(css, /body\.has-editor \.tool-start/);
  assert.match(css, /body\.has-editor \.explain-section/);
  assert.match(css, /body\.has-editor \.faq-section/);
});

test('複数枚の一括保存はZIPの意味が分かる文言にする', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');

  assert.match(html, /1つにまとめる（ZIP）/);
  assert.match(script, /枚を1つにまとめる（ZIP）/);
  assert.match(html, /「1つにまとめる（ZIP）」ならすべてを1つのファイルにまとめられます/);
});


test('利用規約はブラウザツールの出力確認・権利・ローカル保存データを明記する', () => {
  const terms = fs.readFileSync(path.join(ROOT, 'terms.html'), 'utf8');

  assert.match(terms, /保存、共有、公開その他の利用を行う前に、自ら出力内容を確認/);
  assert.match(terms, /コピー、共有、複数ファイルのダウンロード、PWA、オフライン利用/);
  assert.match(terms, /利用、加工、保存、公開等に必要な権利または許可/);
  assert.match(terms, /ブラウザ内処理およびローカル保存データ/);
  assert.match(terms, /ブラウザのサイトデータやストレージの削除/);
  assert.match(terms, /バックアップ、復元、端末間同期または別ブラウザへの移行を保証しません/);
  assert.match(terms, /サービスの変更、提供終了、仕様変更/);
  assert.match(terms, /最終更新：2026年10月2日/);
});

test('FAQは個別保存・ZIP保存とプリセット消失条件を現在仕様どおり説明する', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'index.html'), 'utf8');

  assert.match(html, /「個別保存」なら加工後の画像を通常の画像ファイルとして順に保存/);
  assert.match(html, /「1つにまとめる（ZIP）」ならすべてを1つのファイルにまとめられます/);
  assert.match(html, /複数ファイルのダウンロード許可を求められる場合があります/);
  assert.match(html, /プリセットや前回の切り取り位置はどこに保存されますか？/);
  assert.match(html, /アカウントやクラウドへ同期しません/);
  assert.match(html, /ブラウザのサイトデータやストレージを削除した場合/);
  assert.match(html, /ブラウザや端末を変更・初期化した場合/);
  assert.match(html, /バックアップ・復元・端末間同期には対応していません/);
});


function redactionCanvas(width, height, withFilter = true) {
  const calls = [];
  const context = {
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    fillRect(...args) { calls.push(['fill', ...args]); },
    drawImage(...args) { calls.push(['draw', this.filter, ...args]); },
  };
  if (withFilter) context.filter = 'none';
  const ownerDocument = { createElement() {
    return { getContext: () => ({ drawImage() {} }) };
  } };
  return { width, height, ownerDocument, getContext: () => context, calls };
}

test('ぼかしは表示倍率によらず元画像上の同じ半径になる', () => {
  for (const size of [8, 60, 160, 400]) {
    const mask = { x: 200, y: 300, width: 400, height: size, mode: 'blur' };
    const expected = Math.max(12, Math.min(28, Math.round(size / 5)));
    for (const scale of [0.1, 0.25, 0.5, 1, 2]) {
      const canvas = redactionCanvas(1080 * scale, 2400 * scale);
      redaction.applyRedactions(canvas, [mask], { sourceWidth: 1080, sourceHeight: 2400 });
      assert.equal(canvas.calls[0][1], `blur(${expected * scale}px)`);
    }
  }
});

test('クロップ境界でマスクが細片になってもぼかし半径を弱めない', () => {
  const canvas = redactionCanvas(1080, 1960);
  redaction.applyRedactions(canvas, [
    { x: 200, y: 300, width: 400, height: 160, mode: 'blur' },
  ], { sourceWidth: 1080, sourceHeight: 2400, crop: { top: 440, bottom: 0, left: 0, right: 0 } });
  assert.equal(canvas.calls[0][1], 'blur(28px)');
});

test('ぼかし非対応時のモザイクも表示倍率によらず同じ分割数を保つ', () => {
  for (const scale of [0.1, 0.25, 0.5, 1, 2]) {
    const canvas = redactionCanvas(1080 * scale, 2400 * scale, false);
    redaction.applyRedactions(canvas, [
      { x: 200, y: 300, width: 400, height: 160, mode: 'blur' },
    ], { sourceWidth: 1080, sourceHeight: 2400 });
    const draw = canvas.calls[0];
    assert.equal(draw[5], 25);
    assert.equal(draw[6], 10);
  }
});

test('黒塗りはフィルターを使わず投影領域を不透明色で塗る', () => {
  const canvas = redactionCanvas(270, 600);
  redaction.applyRedactions(canvas, [{ x: 200, y: 300, width: 400, height: 160, mode: 'black' }],
    { sourceWidth: 1080, sourceHeight: 2400 });
  assert.deepEqual(canvas.calls, [['fill', 50, 75, 100, 40]]);
  assert.equal(canvas.getContext().fillStyle, '#111827');
});


test('空または不正なキャンバス寸法では無限大のモザイクを作らない', () => {
  for (const [width, height] of [[0, 100], [100, 0], [0, 0], [-1, 100], [NaN, 100], [100, Infinity]]) {
    for (const mode of ['black', 'blur']) {
      const canvas = redactionCanvas(width, height, false);
      assert.equal(redaction.applyRedactions(canvas, [
        { x: 0, y: 0, width: 100, height: 100, mode },
      ]), canvas);
      assert.deepEqual(canvas.calls, []);
    }
  }
});

test('元寸法・クロップが非有限でも描画引数を有限値に保つ', () => {
  const canvas = redactionCanvas(270, 600);
  redaction.applyRedactions(canvas, [{ x: 0, y: 0, width: 400, height: 160, mode: 'blur' }], {
    sourceWidth: NaN, sourceHeight: Infinity,
    crop: { top: NaN, right: Infinity, bottom: -Infinity, left: 0 },
  });
  assert.equal(canvas.calls[0][1], 'blur(28px)');
  for (const value of canvas.calls[0].slice(3)) assert.ok(Number.isFinite(value));
});

// 実アプリの保存関数を実行し、画像処理とブラウザI/Oだけを差し替える。
function saveFeedbackHarness(exporter, activationWait, browserIO) {
  const vm = require('node:vm');
  const script = fs.readFileSync(path.join(ROOT, 'screenshot-crop/script.js'), 'utf8');
  const window = {
    activationWait,
    ClipboardItem: class { constructor(items) { this.items = items; } },
    ScreenshotCropCore: logic,
    ScreenshotCropImage: { createDecodeCache: () => ({}), exportCroppedBlob: exporter },
    ScreenshotCropPreview: {}, ScreenshotCropZip: {createStoredZip: async entries => entries}, ScreenshotCropRedaction: {},
    ScreenshotCropDeviceProfiles: { loadProfiles: () => [] },
    ScreenshotCropPresets: { loadPresets: () => [] },
  };
  const context = vm.createContext({ window, navigator: browserIO || {}, File, document: { addEventListener() {} }, console: { error() {}, warn() {} } });
  vm.runInContext(script.replace(/\}\)\(\);\s*$/, `
    storeCurrentItemState = () => {};
    rememberSuccessfulItems = () => { window.remembered = (window.remembered || 0) + 1; };
    updateBatchUI = () => {};
    triggerDownload = () => { window.downloads = (window.downloads || 0) + 1; };
    activateItem = async (index) => { state.activationToken++; state.currentIndex = index; setMessage(els.exportMessage, ''); await window.activationWait?.(); };
    prepareItemForExport = async item => ({image: item, crop: {}, redactions: []});
    window.testApi = { state, els, saveImage, saveAllIndividually, saveAllAsZip, copyImageToClipboard, shareImage, updateEditState, setMessage };
  })();`), context);
  const api = window.testApi;
  function element(text = '') {
    return { textContent: text, dataset: {}, hidden: false, disabled: false, attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; }, hasAttribute(name) { return Object.hasOwn(this.attributes, name); } };
  }
  Object.assign(api.els, {
    saveButton: element('画像を保存'), quickSaveButton: element('保存'),
    exportMessage: element(), quickSaveMessage: element(), readyHint: element(), editState: element(),
    saveAllButton: element(), saveAllIndividualButton: element(), copyButton: element(), quickCopyButton: element(), shareButton: element(), quickShareButton: element(),
  });
  api.state.items = [{ file: {} }];
  api.state.currentIndex = 0;
  api.state.image = {};
  return { ...api, window };
}

test('調整方法によらず保存前に切り取り位置の確認を促す', () => {
  const h = saveFeedbackHarness();
  for (const scenario of [
    { manualTouched: true }, { detected: 'generic' }, { detected: 'phone-portrait' },
    { profileMatch: { matchType: 'profile' } }, { inheritedBatchAdjustment: true },
  ]) {
    h.state.manualTouched = Boolean(scenario.manualTouched);
    h.state.detected = scenario.detected || 'phone-portrait';
    Object.assign(h.state.items[0], { profileMatch: null, inheritedBatchAdjustment: false }, scenario);
    h.updateEditState();
    assert.match(h.els.readyHint.textContent, /位置.*確認.*保存/);
    assert.doesNotMatch(h.els.readyHint.textContent, /このまま|そのまま/);
  }
  h.state.image = null;
  h.updateEditState();
  assert.match(h.els.readyHint.textContent, /調整中/);
});

test('保存中は両ボタンを無効化し連打を防ぎ、完了をドックへ反映する', async () => {
  let finish;
  let calls = 0;
  const h = saveFeedbackHarness(() => { calls++; return new Promise(resolve => { finish = resolve; }); });
  const first = h.saveImage();
  assert.equal(h.els.quickSaveMessage.dataset.tone, 'info');
  assert.equal(h.els.quickSaveMessage.hidden, false);
  for (const b of [h.els.saveButton, h.els.quickSaveButton]) {
    assert.equal(b.disabled, true);
    assert.equal(b.attributes['aria-busy'], 'true');
  }
  await h.saveImage();
  assert.equal(calls, 1);
  finish({ blob: {}, name: 'crop.png' });
  await first;
  assert.equal(h.window.downloads, 1);
  assert.equal(h.els.quickSaveMessage.dataset.tone, 'success');
  assert.equal(h.els.quickSaveButton.textContent, '保存');
  assert.equal(h.els.saveButton.textContent, '画像を保存');
  assert.equal(h.els.quickSaveButton.disabled, false);
  assert.equal(h.els.quickSaveButton.attributes['aria-busy'], undefined);
  h.setMessage(h.els.exportMessage, '');
  assert.equal(h.els.quickSaveMessage.hidden, true);
  assert.equal(h.els.quickSaveMessage.textContent, '');
});

test('保存失敗を表示し再試行でき、別操作で古い保存結果を消す', async () => {
  let fail = true;
  const h = saveFeedbackHarness(async () => { if (fail) throw new Error('export'); return { blob: {}, name: 'crop.png' }; });
  await h.saveImage();
  assert.equal(h.els.quickSaveMessage.dataset.tone, 'error');
  assert.match(h.els.quickSaveMessage.textContent, /失敗/);
  assert.equal(h.els.quickSaveButton.disabled, false);
  fail = false;
  await h.saveImage();
  assert.equal(h.els.quickSaveMessage.dataset.tone, 'success');
  h.setMessage(h.els.exportMessage, 'コピー中', 'info');
  assert.equal(h.els.quickSaveMessage.hidden, true);
});

test('次画像へ進んだ後も直前の保存結果を表示する', async () => {
  const h = saveFeedbackHarness(async () => ({ blob: {}, name: 'crop.png' }));
  h.state.items.push({ file: {} });
  await h.saveImage();
  assert.equal(h.state.currentIndex, 1);
  assert.equal(h.els.quickSaveMessage.dataset.tone, 'success');
  assert.match(h.els.quickSaveMessage.textContent, /1枚目.*次の画像/);
});

test('ドックの保存表示は読み上げを重複させず高さを抑える', () => {
  const html = fs.readFileSync(path.join(ROOT, 'screenshot-crop/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'screenshot-crop/style.css'), 'utf8');
  const tag = html.match(/<p[^>]*id="quickSaveMessage"[^>]*>/)[0];
  assert.match(tag, /aria-hidden="true"/);
  assert.doesNotMatch(tag, /role=|aria-live=/);
  assert.match(html, /id="exportMessage"[^>]*role="status"/);
  const rule = css.match(/\.quick-save-message\s*\{([^}]+)\}/)[1];
  assert.match(rule, /white-space: nowrap/);
  assert.match(rule, /text-overflow: ellipsis/);
  assert.match(css, /padding-bottom: calc\(120px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /padding-bottom: 112px/);
});

test('保存途中の画像切替・編集後に古い成功や失敗を表示しない', async () => {
  for (const switchImage of [false, true]) {
    for (const fail of [false, true]) {
      let finish, reject;
      const h = saveFeedbackHarness(() => new Promise((resolve, rejectPromise) => { finish = resolve; reject = rejectPromise; }));
      h.state.items.push({ file: {} });
      const pending = h.saveImage();
      if (switchImage) {
        h.state.currentIndex = 1;
        h.state.activationToken++;
      }
      h.setMessage(h.els.exportMessage, '');
      if (fail) reject(new Error('export'));
      else finish({ blob: {}, name: 'crop.png' });
      await pending;
      assert.equal(h.els.quickSaveMessage.hidden, true);
      assert.equal(h.els.exportMessage.textContent, '');
      assert.equal(h.els.quickSaveButton.disabled, false);
      assert.equal(h.state.currentIndex, switchImage ? 1 : 0);
      assert.equal(h.state.items[0].saved, undefined);
    }
  }
});

test('次画像の読み込み待ち中も新しい案内を保存完了で上書きしない', async () => {
  let finishActivation, started;
  const activationStarted = new Promise(resolve => { started = resolve; });
  const h = saveFeedbackHarness(
    async () => ({ blob: {}, name: 'crop.png' }),
    () => new Promise(resolve => { finishActivation = resolve; started(); }),
  );
  h.state.items.push({ file: {} });
  const pending = h.saveImage();
  await activationStarted;
  assert.equal(h.state.currentIndex, 1);
  h.setMessage(h.els.exportMessage, 'コピー中', 'info');
  finishActivation();
  await pending;
  assert.equal(h.els.exportMessage.textContent, 'コピー中');
  assert.equal(h.els.quickSaveMessage.hidden, true);
  assert.equal(h.els.quickSaveButton.disabled, false);
});

for (const mode of ['saveAllIndividually','saveAllAsZip']) {
  test(mode + ': cancel stale batch after list or editor change, then retry', async () => {
    for (const action of ['add','remove','redaction']) {
      let unblock, started, pause = true;
      const ready = new Promise(resolve=>{started=resolve});
      const h = saveFeedbackHarness(async () => {
        if (pause) {pause=false; await new Promise(resolve=>{unblock=resolve;started()});}
        return {blob:{}, name:'crop.png', mime:'image/png'};
      });
      const a={file:{name:'a.png'}},b={file:{name:'b.png'}};
      h.state.items=[a,b];
      const pending=h[mode]();
      await ready;
      if(action==='add') h.state.items.push({file:{name:'c.png'}});
      if(action==='remove') h.state.items.splice(0,1);
      if(action==='redaction') h.setMessage(h.els.exportMessage,'');
      unblock();
      await pending;
      assert.equal(h.window.downloads||0,0);
      assert.equal(a.saved,undefined);
      assert.equal(b.saved,undefined);
      assert.equal(h.els.saveAllButton.disabled,false);
      if(h.state.items.length===1) h.state.items.push({file:{name:'d.png'}});
      await h[mode]();
      assert.equal(h.window.downloads,mode==='saveAllAsZip'?1:h.state.items.length);
      assert.ok(h.state.items.every(item=>item.saved));
    }
  });
}

test('image decode settles with timer and owned event handlers released', async () => {
  const timers=new Map();let id=0;
  const context={setTimeout(fn){const i=++id;timers.set(i,fn);return i},clearTimeout(i){timers.delete(i)}};
  const source=fs.readFileSync(path.join(ROOT,'screenshot-crop','image.js'),'utf8');
  const start=source.indexOf('  function waitForImageDecode('),end=source.indexOf('  async function decodeObjectUrl',start);
  require('node:vm').runInNewContext(source.slice(start,end)+'globalThis.wait=waitForImageDecode;',context);
  for(let i=0;i<100;i++) await context.wait({decode:async()=>i},8000);
  assert.equal(timers.size,0);
  await assert.rejects(context.wait({decode:()=>Promise.reject(new Error('failed'))},8000),/failed/);
  assert.equal(timers.size,0);
  for(const result of ['load','error','timeout','replace']){
    const img={},pending=context.wait(img,8000),ownLoad=img.onload,ownError=img.onerror;
    if(result==='load')ownLoad();
    if(result==='error')ownError(new Error('failed'));
    if(result==='timeout'){const [id,fire]=timers.entries().next().value;timers.delete(id);fire();}
    const external=()=>{};if(result==='replace'){img.onload=external;ownLoad();}
    if(result==='error'||result==='timeout')await assert.rejects(pending,/failed|decode-timeout/);else await pending;
    assert.equal(timers.size,0);assert.equal(img.onload,result==='replace'?external:null);assert.equal(img.onerror,null);
  }
});


test('image activation never assigns a previous image or its edits to a pending item', async () => {
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  const block = (start, end) => {
    const a = source.indexOf('  ' + start), b = source.indexOf('  ' + end, a + 1);
    assert.ok(a >= 0 && b > a, start);
    return source.slice(a, b);
  };
  const deferred = [];
  const pictures = [320, 360, 400].map((width, i) => ({naturalWidth: width, naturalHeight: 500 + i * 40}));
  const items = pictures.map((image, id) => ({
    id, image, file: {name: id + '.png'}, crop: id ? null : {top: 17},
    width: id ? 0 : image.naturalWidth, height: id ? 0 : image.naturalHeight, redactions: id ? [] : [{x: 21}],
  }));
  const state = {
    items, currentIndex: 0, activationToken: 0, image: pictures[0], crop: {top: 17},
    redactions: [{x:21}], manualTouched: true, enabledEdges: {top:true}, detected: 'generic',
    draggingEdge: 'top', redactionDraft: {start:{x:1}}, previewCache: {itemId:0,canvas:{}},
  };
  const noop = () => {};
  const mockControl = edge => ({dataset:{edge}, disabled:false, checked:false, closest:()=>({classList:{toggle:noop}})});
  const edges = ['top','bottom','left','right'];
  const edgeInputs=edges.map(mockControl);
  const ranges=edges.map(mockControl);
  let editReady=true;
  const context = {state, console, els:{editorSection:{hidden:false},detectedLabel:{},fileInput:{focus:noop},
    edgeInputs, cropTop:ranges[0],cropBottom:ranges[1],cropLeft:ranges[2],cropRight:ranges[3]},
    document:{body:{classList:{add:noop}},getElementById:()=>null}, requestAnimationFrame:noop,
    decodeItem: item => new Promise(resolve => deferred.push({item,resolve})),
    computeAutoForItem(item,image){item.crop={top:2};item.width=image.naturalWidth;item.height=image.naturalHeight;},
    cloneCrop: x=>({...x}), cloneEdges:x=>({...x}), cloneRedactions:x=>x.map(r=>({...r})),
    defaultEdges:()=>({top:true}), deviceLabel:()=>'', updateBatchUI:noop,
    updateCompareState:noop, setMessage:noop, applyManualBatchAdjustment:noop, ensureThumbnail:noop,
    configureRanges:noop, updateModeButtons:noop, updateEditState(){editReady=Boolean(state.image);},
    syncControls:noop, drawPreview:noop, updatePresetUI:noop, updateRedactionUI:noop,
    updateQuickActions:noop, scheduleThumbnailHydration:noop, scheduleNextItemPreparation:noop,
    scrollEditorIntoView:noop, removeItemAt:noop, markCurrentItemUnsaved:noop,
    saveImage(){if(state.image)throw Error('pending save uses stale image');},
  };
  vm.createContext(context);
  vm.runInContext([
    block('function currentItem()', 'function createItem('),
    block('function updateEdgeControls()', 'function isFrameActive()'),
    block('async function activateItem(', 'function storeCurrentItemState('),
    block('function storeCurrentItemState(', 'function syncStateFromCurrentItem('),
    block('function invalidatePreviewCache(', 'function getPreviewBase('),
    block('function resetEditor(', 'function decodeItem('),
    block('function undoRedaction(', 'function onPointerDown('),
    block('function onEditorKeyDown(', 'function updateCompareState('),
    block('async function prepareItemForExport(', 'function triggerDownload('),
  ].join('\n'),context);
  const pending = context.activateItem(1);
  assert.equal(state.image,null);
  assert.equal(editReady,false);
  assert.ok(edgeInputs.every(input=>input.disabled));
  assert.ok(ranges.every(input=>input.disabled));
  assert.equal(state.draggingEdge,'');
  assert.equal(state.redactionDraft,null);
  assert.equal(state.previewCache.canvas,null);
  context.undoRedaction(); context.clearRedactions();
  assert.equal(state.redactions.length,1);
  let prevented=false;
  context.onEditorKeyDown({key:'s',ctrlKey:true,preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  const exportPending=context.prepareItemForExport(items[1]);
  assert.equal(deferred.length,2);
  const next=context.activateItem(2);
  assert.equal(items[1].crop,null);
  assert.equal(items[1].width,0);
  assert.deepEqual(items[1].redactions,[]);
  deferred[1].resolve(pictures[1]);
  const prepared=await exportPending;
  assert.equal(prepared.image,pictures[1]);
  assert.equal(prepared.crop.top,2);
  assert.equal(prepared.redactions.length,0);
  deferred[2].resolve(pictures[2]); await next;
  deferred[0].resolve(pictures[1]); await pending;
  assert.equal(state.image,pictures[2]);
  assert.equal(state.currentIndex,2);
  assert.equal(editReady,true);
  assert.ok(edgeInputs.every(input=>!input.disabled));
  assert.equal(ranges[0].disabled,false);
  assert.ok(ranges.slice(1).every(input=>input.disabled));
  const last=context.activateItem(1);
  context.resetEditor();
  deferred[3].resolve(pictures[1]); await last;
  assert.equal(state.image,null);
  assert.equal(state.currentIndex,-1);
  assert.equal(context.els.editorSection.hidden,true);
});

test('BFCache pagehide keeps active image resources, final pagehide releases them', () => {
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(ROOT, 'screenshot-crop', 'script.js'), 'utf8');
  const start = source.indexOf("    window.addEventListener('pagehide',");
  const end = source.indexOf('\n  }\n\n  function currentItem()', start);
  const releaseStart = source.indexOf('  function releaseAllObjectUrls()');
  const releaseEnd = source.indexOf('  function totalBatchBytes()', releaseStart);
  assert.ok(start >= 0 && end > start && releaseStart >= 0 && releaseEnd > releaseStart);
  for (const count of [0, 1, 3, 8]) {
    const items = Array.from({length: count}, (_,i) => ({objectUrl:'blob:image'+i, thumbnailUrl:'blob:thumb'+i}));
    const revoked = [], cancelled = [];
    let clearCount = 0, invalidations = 0, handler, once;
    const sandbox = {state:{items}, interactiveFrameId:9, interactiveNeedsControls:true,
      decodeCache:{clear(){clearCount++;}}, invalidatePreviewCache(){invalidations++;},
      URL:{revokeObjectURL(url){revoked.push(url);}},
      window:{addEventListener(name, fn, opts){assert.equal(name,'pagehide');handler=fn;once=Boolean(opts?.once);},cancelAnimationFrame(id){cancelled.push(id);}}
    };
    vm.runInNewContext(source.slice(releaseStart,releaseEnd)+source.slice(start,end),sandbox);
    const dispatch = persisted => {const fn=handler;if(once)handler=null;fn?.({persisted});};
    for (let i=0;i<2;i++) {
      dispatch(true);
      assert.equal(revoked.length,0);
      assert.equal(clearCount,0);
      assert.equal(invalidations,0);
      assert.equal(sandbox.interactiveFrameId,9);
      assert.equal(sandbox.interactiveNeedsControls,true);
      assert.ok(items.every(item=>item.objectUrl&&item.thumbnailUrl));
    }
    dispatch(false);
    assert.equal(revoked.length,count*2);
    assert.equal(clearCount,1);
    assert.equal(invalidations,1);
    assert.deepEqual(cancelled,[9]);
    assert.equal(sandbox.interactiveFrameId,0);
    assert.equal(sandbox.interactiveNeedsControls,false);
    assert.ok(items.every(item=>!item.objectUrl&&!item.thumbnailUrl));
  }
});

test('copy/share completion cannot overwrite newer image feedback or learn stale crop settings', async () => {
  for (const mode of ['copy','share']) {
    for (const change of ['none','switch','edit','other','remove']) {
      for (const outcome of mode==='share'?['success','failure','abort']:['success','failure']) {
        let finish,fail,startedResolve;
        const started=new Promise(resolve=>{startedResolve=resolve;});
        const pending=()=>{startedResolve();return new Promise((resolve,reject)=>{finish=resolve;fail=reject;});};
        const h=saveFeedbackHarness(async()=>({blob:new Blob(['png'],{type:'image/png'}),mime:'image/png',name:'qa.png'}),undefined,{clipboard:{write:pending},share:pending,canShare:()=>true});
        const run=mode==='copy'?h.copyImageToClipboard():h.shareImage();
        await started;
        if(change==='switch'){h.state.items.push({file:{}});h.state.currentIndex=1;}
        if(change==='remove'){h.state.items=[];h.state.currentIndex=-1;}
        if(change!=='none')h.setMessage(h.els.exportMessage,change==='other'?'new operation':'',change==='other'?'info':'');
        const prior=h.els.exportMessage.textContent;
        if(outcome==='success')finish();else fail(outcome==='abort'?{name:'AbortError'}:Error('synthetic failure'));
        await run;
        if(change==='none'){
          assert.equal(h.window.remembered||0,outcome==='success'?1:0);
          assert.equal(h.els.exportMessage.dataset.tone || '',outcome==='success'?'success':outcome==='failure'?'error':'');
        }else{
          assert.equal(h.els.exportMessage.textContent,prior,mode+' '+change+' '+outcome);
          assert.equal(h.window.remembered||0,0);
        }
        const buttons=mode==='copy'?[h.els.copyButton,h.els.quickCopyButton]:[h.els.shareButton,h.els.quickShareButton];
        assert(buttons.every(button=>!button.disabled));
      }
    }
  }
});


test('thumbnail retries invalid output as PNG and rejects invalid fallback', async () => {
  const prior=global.document;const src={naturalWidth:320,naturalHeight:500};
  const cases=[
    ['normal',new Blob(['webp'],{type:'image/webp'}),null,'image/webp'],
    ['browser fallback',new Blob(['png'],{type:'image/png'}),null,'image/png'],
    ['empty',new Blob([],{type:'image/webp'}),new Blob(['png'],{type:'image/png'}),'image/png'],
    ['wrong type',new Blob(['bad'],{type:'text/plain'}),new Blob(['png'],{type:'image/png'}),'image/png'],
    ['null',null,new Blob(['png'],{type:'image/png'}),'image/png'],
    ['both invalid',new Blob([],{type:'image/webp'}),new Blob([],{type:'image/png'}),null],
    ['wrong fallback',null,new Blob(['bad'],{type:'text/plain'}),null],
  ];
  try{
    for(const [label,first,second,type] of cases){let calls=[];global.document={createElement(){return {getContext(){return {fillRect(){},drawImage(){}}},toBlob(cb,mime){calls.push(mime);cb(calls.length===1?first:second)}}}};
      if(type)assert.equal((await imageOps.createThumbnailBlob(src)).type,type,label);
      else await assert.rejects(imageOps.createThumbnailBlob(src),/thumbnail-blob/,label);
      assert.deepEqual(calls,first?.size&&['image/webp','image/png'].includes(first.type)?['image/webp']:['image/webp','image/png'],label);
    }
  }finally{if(prior===undefined)delete global.document;else global.document=prior}
});

test('batch and copy/share completion preserve the other active operation lock', async () => {
  for (const batch of ['saveAllIndividually','saveAllAsZip']) {
    for (const mode of ['copyImageToClipboard','shareImage']) {
      for (const first of ['batch','single']) {
        let finishIO, ioReady, finishBatch, batchReady, holdBatch=false, ioCalls=0;
        const ioStarted=new Promise(resolve=>{ioReady=resolve});
        const batchStarted=new Promise(resolve=>{batchReady=resolve});
        const io=()=>{ioCalls++; ioReady();return new Promise(resolve=>{finishIO=resolve});};
        const h=saveFeedbackHarness(async()=>{
          if(holdBatch){holdBatch=false;await new Promise(resolve=>{finishBatch=resolve;batchReady();});}
          return {blob:new Blob(['qa'],{type:'image/png'}),name:'qa.png',mime:'image/png'};
        },undefined,{clipboard:{write:io},share:io,canShare:()=>true});
        h.state.items=[{file:{name:'a.png'}},{file:{name:'b.png'}}];
        const single=h[mode]();await ioStarted;
        holdBatch=true;
        const running=h[batch]();await batchStarted;
        const buttons=mode==='copyImageToClipboard'?[h.els.copyButton,h.els.quickCopyButton]:[h.els.shareButton,h.els.quickShareButton];
        assert(buttons.every(b=>b.disabled));
        await h[mode]();assert.equal(ioCalls,1);
        if(first==='batch'){
          finishBatch();await running;
          assert(buttons.every(b=>b.disabled&&b.hasAttribute('aria-busy')));
          finishIO();await single;
        }else{
          finishIO();await single;
          assert(buttons.every(b=>b.disabled&&!b.hasAttribute('aria-busy')));
          finishBatch();await running;
        }
        assert(buttons.every(b=>!b.disabled&&!b.hasAttribute('aria-busy')));
        assert.equal(h.window.downloads,batch==='saveAllAsZip'?1:2);
        assert.ok(h.state.items.every(i=>i.saved));
      }
    }
  }
});
