// Kütüphanem için gerçek mobil ekran görüntülerini ve OG/X kartını üretir.
// dist/ derlemesini 4179 portunda sunar, başsız Chrome ile yakalar ve kapanır.
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PREVIEW_PORT = 4179;
const CDP_PORT = 9335;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}/kutuphanem/`;
const DOCS_DIR = join(ROOT, 'docs');
const PUBLIC_DIR = join(ROOT, 'public');

const PREFERRED_BOOK_IDS = [
  'book-ince-memed-1',
  'book-fareler-ve-insanlar',
  'book-kurk-mantolu-madonna',
  'book-nutuk',
  'book-suc-ve-ceza',
  'book-1984',
  'book-kucuk-prens',
  'book-sefiller',
  'book-donusum',
  'book-simyaci',
  'book-tutunamayanlar',
  'book-saatleri-ayarlama-enstitusu',
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttp(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (response.ok) return response;
    } catch {
      // Sunucu henüz hazır değil.
    }
    await sleep(150);
  }
  throw new Error(`Sunucu yanıt vermedi: ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP WebSocket açılamadı.')), {
        once: true,
      });
    });
    this.ws.addEventListener('message', (event) => this.handleMessage(event.data));
    await this.send('Runtime.enable');
    await this.send('Page.enable');
  }

  handleMessage(raw) {
    const message = JSON.parse(typeof raw === 'string' ? raw : raw.toString());
    if (message.id && this.pending.has(message.id)) {
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`));
      else resolve(message.result);
    }
  }

  send(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text ||
          'Değerlendirme hatası',
      );
    }
    return result.result?.value;
  }

  async waitFor(expression, label, timeoutMs = 10000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const value = await this.eval(expression);
      if (value) return value;
      await sleep(120);
    }
    throw new Error(`Zaman aşımı: ${label}`);
  }

  async click(selector) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`Tıklanacak öğe bulunamadı: ${selector}`);
  }

  async capturePng(filePath) {
    const result = await this.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    const buffer = Buffer.from(result.data, 'base64');
    writeFileSync(filePath, buffer);
    return buffer;
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // Bağlantı zaten kapanmış olabilir.
    }
  }
}

async function openTarget() {
  const createResponse = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, {
    method: 'PUT',
  });
  if (createResponse.ok) return createResponse.json();
  const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const page = list.find((entry) => entry.type === 'page');
  if (!page) throw new Error('Chrome sayfa hedefi bulunamadı.');
  return page;
}

function readPngSize(buffer) {
  const signature = '89504e470d0a1a0a';
  if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== signature) {
    throw new Error('Geçersiz PNG verisi.');
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function assertPngSize(buffer, expectedWidth, expectedHeight, label) {
  const size = readPngSize(buffer);
  if (size.width !== expectedWidth || size.height !== expectedHeight) {
    throw new Error(
      `${label} boyutu yanlış: ${size.width}x${size.height} (beklenen ${expectedWidth}x${expectedHeight}).`,
    );
  }
  return size;
}

async function waitForFonts(client, timeoutMs = 3000) {
  await client.eval(`(async () => {
    if (document.fonts && document.fonts.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, ${timeoutMs})),
      ]);
    }
    return true;
  })()`);
}

function buildOgHtml(eveningPng, pulloutPng) {
  const eveningData = eveningPng.toString('base64');
  const pulloutData = pulloutPng.toString('base64');

  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Lora:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1200px; height: 630px; overflow: hidden; }
  body {
    font-family: 'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
    background: #11161F;
    color: #F4EBDD;
  }
  .card {
    position: relative;
    width: 1200px;
    height: 630px;
    overflow: hidden;
    background:
      radial-gradient(46% 78% at 82% 48%, rgba(232, 163, 86, 0.36) 0%, rgba(232, 163, 86, 0.16) 36%, rgba(17, 22, 31, 0) 72%),
      radial-gradient(36% 52% at 92% 88%, rgba(255, 190, 110, 0.14) 0%, rgba(17, 22, 31, 0) 70%),
      linear-gradient(135deg, #141B26 0%, #11161F 52%, #0D1219 100%);
  }
  .card::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(255, 255, 255, 0.06) 1px, transparent 1px);
    background-size: 5px 5px;
    opacity: 0.32;
    pointer-events: none;
  }
  .card::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(232, 183, 108, 0.55), transparent);
  }
  .left {
    position: absolute;
    left: 72px;
    top: 60px;
    width: 510px;
    z-index: 3;
  }
  .emblem {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    border: 1px solid rgba(230, 184, 122, 0.46);
    background: linear-gradient(145deg, rgba(214, 154, 78, 0.24), rgba(17, 22, 31, 0.56));
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 12px 30px -12px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.14);
    margin-bottom: 28px;
  }
  h1 {
    font-family: 'Lora', Georgia, 'Times New Roman', serif;
    font-size: 78px;
    line-height: 1.02;
    font-weight: 600;
    letter-spacing: -0.028em;
    color: #F7EFE3;
    text-shadow: 0 2px 22px rgba(0, 0, 0, 0.35);
  }
  .subtitle {
    margin-top: 18px;
    font-size: 25px;
    line-height: 1.35;
    font-weight: 500;
    letter-spacing: -0.005em;
    color: #CBBDA9;
  }
  .pills {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 32px;
    white-space: nowrap;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 14px;
    border-radius: 999px;
    border: 1px solid rgba(232, 183, 108, 0.36);
    background: rgba(248, 236, 218, 0.06);
    color: #F0D7B0;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.005em;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.07);
  }
  .pill i {
    display: block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #F0B467;
    box-shadow: 0 0 10px 2px rgba(240, 180, 103, 0.65);
  }
  .site {
    margin-top: 38px;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.075em;
    text-transform: uppercase;
    color: rgba(203, 189, 169, 0.56);
  }
  .right {
    position: absolute;
    right: 24px;
    top: 44px;
    width: 590px;
    height: 548px;
    z-index: 2;
  }
  .glow {
    position: absolute;
    inset: 14px 24px 28px;
    background: radial-gradient(ellipse at center, rgba(255, 183, 94, 0.3) 0%, rgba(255, 183, 94, 0) 68%);
    filter: blur(10px);
  }
  .phone {
    position: absolute;
    width: 238px;
    height: 499px;
    padding: 7px;
    border-radius: 34px;
    background: linear-gradient(160deg, #2A3342 0%, #121822 42%, #0A0E14 100%);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow:
      0 44px 72px -22px rgba(0, 0, 0, 0.92),
      0 14px 26px -10px rgba(0, 0, 0, 0.7),
      inset 0 1px 0 rgba(255, 255, 255, 0.18);
  }
  .phone img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 27px;
    background: #0B0F16;
  }
  .phone-left {
    left: 14px;
    top: 28px;
    transform: rotate(-4.2deg);
  }
  .phone-right {
    right: 10px;
    top: 12px;
    transform: rotate(3.4deg);
  }
</style>
</head>
<body>
<div class="card">
  <div class="left">
    <div class="emblem" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
        <path d="M12 6.2C10.3 5 8.2 4.5 5.8 4.8V17.6C8.2 17.3 10.3 17.8 12 19C13.7 17.8 15.8 17.3 18.2 17.6V4.8C15.8 4.5 13.7 5 12 6.2Z" stroke="#F0BD74" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M12 6.2V19" stroke="#F0BD74" stroke-width="1.4"/>
        <path d="M8.2 8.7C9.2 8.6 10.1 8.8 10.9 9.2" stroke="#FFD99B" stroke-width="1.1" stroke-linecap="round"/>
        <path d="M8.2 11.7C9.2 11.6 10.1 11.8 10.9 12.2" stroke="#FFD99B" stroke-width="1.1" stroke-linecap="round"/>
        <circle cx="17.2" cy="6.4" r="1.5" fill="#FFB45E"/>
      </svg>
    </div>
    <h1>Kütüphanem</h1>
    <p class="subtitle">Okuduğun kitaplar, kendi rafında.</p>
    <div class="pills">
      <span class="pill"><i></i>Çevrimdışı PWA</span>
      <span class="pill"><i></i>Barkodla Ekle</span>
      <span class="pill"><i></i>Yağmur Sesi</span>
    </div>
    <p class="site">fatihyuxel.github.io/kutuphanem</p>
  </div>

  <div class="right">
    <div class="glow" aria-hidden="true"></div>
    <div class="phone phone-left">
      <img src="data:image/png;base64,${eveningData}" alt="" />
    </div>
    <div class="phone phone-right">
      <img src="data:image/png;base64,${pulloutData}" alt="" />
    </div>
  </div>
</div>
</body>
</html>`;
}

async function main() {
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/index.html yok. Önce npm run build çalıştır.');
  }

  mkdirSync(DOCS_DIR, { recursive: true });
  mkdirSync(PUBLIC_DIR, { recursive: true });

  const preview = spawn(
    process.execPath,
    [
      join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
      'preview',
      '--host',
      '127.0.0.1',
      '--port',
      String(PREVIEW_PORT),
      '--strictPort',
      '--bypass-lock',
    ],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const profileDir = mkdtempSync(join(tmpdir(), 'kutuphanem-capture-'));
  const chrome = spawn(
    'google-chrome',
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-extensions',
      '--mute-audio',
      '--hide-scrollbars',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1200,900',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let client = null;
  try {
    await waitForHttp(PREVIEW_URL, 20000);
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 20000);
    const target = await openTarget();
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();

    // Mobil görünüm: 390 x 844, 2x yoğunluk.
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await client.send('Page.navigate', { url: PREVIEW_URL });

    await client.waitFor(
      `document.readyState === 'complete' && document.querySelectorAll('[data-book-id]').length >= 12`,
      'kitaplık yüklendi',
      15000,
    );
    await waitForFonts(client);

    // Akşam moduna geç.
    const initialTheme = await client.eval(`document.documentElement.dataset.theme`);
    if (initialTheme !== 'evening') {
      await client.click('button[aria-label="Akşam ışığını aç"]');
      await client.waitFor(`document.documentElement.dataset.theme === 'evening'`, 'akşam modu');
    }
    await sleep(500);

    // Ayarlar üzerinden Open Library kapaklarını indirmeyi dene.
    await client.click('button[aria-label="Ayarlar"]');
    await client.waitFor(
      `[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Örnek kitap kapaklarını indir'))`,
      'ayarlar sayfası',
    );
    await sleep(450);

    const downloadClicked = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')]
        .find((d) => d.textContent.includes('Örnek kitap kapaklarını indir'));
      if (!dialog) return false;
      const button = [...dialog.querySelectorAll('button')]
        .find((b) => (b.textContent || '').includes('Örnek kitap kapaklarını indir'));
      if (!button || button.disabled) return false;
      button.click();
      return true;
    })()`);

    let coveredIds = [];
    if (downloadClicked) {
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        const state = await client.eval(`(() => {
          const dialog = [...document.querySelectorAll('[role="dialog"]')]
            .find((d) => d.textContent.includes('Yedekten geri yükle'));
          const text = dialog ? dialog.textContent : '';
          const finished = text.includes('kapak indirildi') ||
            text.includes('kapak bulunamadı') ||
            text.includes('zaten indirilmiş') ||
            text.includes('Örnek kitap bulunmuyor');
          const covered = [...document.querySelectorAll('[data-book-id]')]
            .filter((el) => el.querySelector('[data-cover-edge]'))
            .map((el) => el.getAttribute('data-book-id'))
            .filter(Boolean);
          return { finished, covered };
        })()`);
        if (Array.isArray(state?.covered)) coveredIds = state.covered;
        if (state?.finished) break;
        await sleep(350);
      }
    }

    const selectedBookId =
      PREFERRED_BOOK_IDS.find((id) => coveredIds.includes(id)) ?? 'book-ince-memed-1';
    const hasRealCover = coveredIds.includes(selectedBookId);
    console.log(
      `[kapak] indirilen=${coveredIds.length}, seçilen=${selectedBookId}, gerçekKapak=${hasRealCover}`,
    );

    // Ayarlar sayfasını kapat.
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')]
        .find((d) => d.textContent.includes('Yedekten geri yükle'));
      const closeButton = dialog?.querySelector('button[aria-label="Kapat"]');
      if (closeButton) closeButton.click();
      return true;
    })()`);
    await client.waitFor(
      `!document.querySelectorAll('[role="dialog"]').length`,
      'ayarlar kapanışı',
      5000,
    );

    await client.eval(`window.scrollTo(0, 0); true`);
    await sleep(900);
    await waitForFonts(client);

    // 1) Akşam kitaplığı ekran görüntüsü.
    const eveningPath = join(DOCS_DIR, 'screenshot-evening.png');
    const eveningPng = await client.capturePng(eveningPath);
    assertPngSize(eveningPng, 780, 1688, 'screenshot-evening.png');
    console.log('[görsel] docs/screenshot-evening.png (780x1688)');

    // 2) Raftan çekilen kitap kartı ekran görüntüsü.
    const opened = await client.eval(`(() => {
      const el = document.querySelector('[data-book-id=${JSON.stringify(selectedBookId)}]');
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!opened) throw new Error(`Kitap bulunamadı: ${selectedBookId}`);
    await client.waitFor(
      `Boolean(document.querySelector('[role="dialog"][aria-label*="kitap kartı"]'))`,
      'kitap kartı',
      6000,
    );
    if (hasRealCover) {
      try {
        await client.waitFor(
          `(() => {
            const dialog = document.querySelector('[role="dialog"][aria-label*="kitap kartı"]');
            const img = dialog?.querySelector('img[alt*="kapak görseli"]');
            return Boolean(img && img.complete && img.naturalWidth > 50);
          })()`,
          'gerçek kapak yüklendi',
          6000,
        );
      } catch {
        console.warn('[kapak] Kart içindeki kapak görseli zamanında yüklenmedi.');
      }
    }
    await sleep(950);

    const pulloutPath = join(DOCS_DIR, 'screenshot-pullout.png');
    const pulloutPng = await client.capturePng(pulloutPath);
    assertPngSize(pulloutPng, 780, 1688, 'screenshot-pullout.png');
    console.log('[görsel] docs/screenshot-pullout.png (780x1688)');

    // 3) 1200 x 630 OG/X önizleme kartı.
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1200,
      height: 630,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await client.send('Page.navigate', { url: 'about:blank' });
    await sleep(250);
    const { frameTree } = await client.send('Page.getFrameTree');
    const html = buildOgHtml(eveningPng, pulloutPng);
    await client.send('Page.setDocumentContent', {
      frameId: frameTree.frame.id,
      html,
    });
    await client.eval(`(async () => {
      await Promise.race([
        document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
      await Promise.all([...document.images].map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
        });
      }));
      return true;
    })()`);
    await sleep(350);

    const ogPath = join(PUBLIC_DIR, 'og-preview.png');
    const ogPng = await client.capturePng(ogPath);
    assertPngSize(ogPng, 1200, 630, 'og-preview.png');
    console.log('[görsel] public/og-preview.png (1200x630)');
    console.log(
      `[bitti] ${readFileSync(eveningPath).length} bayt akşam, ${readFileSync(pulloutPath).length} bayt kart, ${ogPng.length} bayt OG.`,
    );
  } finally {
    client?.close();
    try {
      chrome.kill('SIGTERM');
    } catch {
      // Süreç zaten kapanmış olabilir.
    }
    try {
      preview.kill('SIGTERM');
    } catch {
      // Sunucu zaten kapanmış olabilir.
    }
    await sleep(450);
    try {
      chrome.kill('SIGKILL');
    } catch {
      // Süreç kapanmış olabilir.
    }
    try {
      preview.kill('SIGKILL');
    } catch {
      // Sunucu kapanmış olabilir.
    }
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // Geçici profil silinemedi. Sorun değil.
    }
  }
}

main().catch((error) => {
  console.error('Önizleme üretimi başarısız:', error.message);
  process.exitCode = 1;
});
