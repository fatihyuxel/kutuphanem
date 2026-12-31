// Kütüphanem üretim derlemesi için başsız Chrome duman testi.
// dist/ klasörünü vite preview ile sunar, CDP üzerinden gerçek sayfayı sınar ve temiz kapanır.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PREVIEW_PORT = 4178;
const CDP_PORT = 9333;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}/kutuphanem/`;

const results = [];
let failed = 0;

function check(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass), detail: String(detail) });
  if (!pass) failed += 1;
  const mark = pass ? 'GEÇTİ' : 'KALDI';
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttp(url, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 404) return response;
    } catch {
      // Sunucu henüz hazır değil.
    }
    await sleep(120);
  }
  throw new Error(`Sunucu yanıt vermedi: ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.pageErrors = [];
    this.consoleErrors = [];
    this.logErrors = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP WebSocket açılamadı.')), { once: true });
    });
    this.ws.addEventListener('message', (event) => this.handleMessage(event.data));
    await this.send('Runtime.enable');
    await this.send('Page.enable');
    await this.send('Log.enable');
  }

  handleMessage(raw) {
    const message = JSON.parse(typeof raw === 'string' ? raw : raw.toString());
    if (message.id && this.pending.has(message.id)) {
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      this.pageErrors.push(details?.exception?.description || details?.text || 'Bilinmeyen sayfa hatası');
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      const text = message.params.args
        .map((arg) => arg.value ?? arg.description ?? '')
        .join(' ');
      this.consoleErrors.push(text);
    } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      this.logErrors.push(`${message.params.entry.text} ${message.params.entry.url ?? ''}`.trim());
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
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Değerlendirme hatası');
    }
    return result.result?.value;
  }

  async waitFor(expression, label, timeoutMs = 9000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const value = await this.eval(expression);
      if (value) return value;
      await sleep(110);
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

  async clickByText(scopeSelector, text) {
    const ok = await this.eval(`(() => {
      const scopes = [...document.querySelectorAll(${JSON.stringify(scopeSelector)})];
      for (const scope of scopes) {
        const target = [...scope.querySelectorAll('button')].find((button) => (button.textContent || '').includes(${JSON.stringify(text)}));
        if (target) {
          target.click();
          return true;
        }
      }
      return false;
    })()`);
    if (!ok) throw new Error(`Metinle düğme bulunamadı: ${text} (${scopeSelector})`);
  }

  async setInput(selector, value) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`Girdi bulunamadı: ${selector}`);
  }

  /** Hesaplanmış ekran koordinatlarına fare ile gerçek sürükleme yapar. */
  async mouseDragCoords(coords) {
    await sleep(120);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: coords.x1,
      y: coords.y1,
      button: 'none',
      buttons: 0,
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: coords.x1,
      y: coords.y1,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    const steps = 14;
    for (let step = 1; step <= steps; step += 1) {
      const ratio = step / steps;
      const x = coords.x1 + (coords.x2 - coords.x1) * ratio;
      const y = coords.y1 + (coords.y2 - coords.y1) * ratio;
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x,
        y,
        button: 'left',
        buttons: 1,
      });
      await sleep(28);
    }
    await sleep(260);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: coords.x2,
      y: coords.y2,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
    await sleep(450);
  }

  /** Fare ile gerçek sürükleme: pointerdown, aralıklı taşıma ve bırakma. */
  async mouseDrag(fromSelector, toSelector, offset = { x: 0, y: 0 }) {
    const coords = await this.eval(`(() => {
      const from = document.querySelector(${JSON.stringify(fromSelector)});
      const to = document.querySelector(${JSON.stringify(toSelector)});
      if (!from || !to) return null;
      from.scrollIntoView({ block: 'center', inline: 'center' });
      to.scrollIntoView({ block: 'center', inline: 'center' });
      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      return {
        x1: a.left + a.width / 2,
        y1: a.top + a.height * 0.55,
        x2: b.left + b.width / 2 + ${offset.x},
        y2: b.top + b.height / 2 + ${offset.y},
      };
    })()`);
    if (!coords) throw new Error(`Sürükleme öğeleri bulunamadı: ${fromSelector} -> ${toSelector}`);
    await this.mouseDragCoords(coords);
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
  const createResponse = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' });
  if (createResponse.ok) return createResponse.json();
  const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const page = list.find((entry) => entry.type === 'page');
  if (!page) throw new Error('Chrome sayfa hedefi bulunamadı.');
  return page;
}

async function main() {
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/index.html yok. Önce npm run build çalıştır.');
  }

  const preview = spawn(
    process.execPath,
    [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PREVIEW_PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const profileDir = mkdtempSync(join(tmpdir(), 'kutuphanem-smoke-'));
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
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1280,900',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let client = null;
  try {
    await waitForHttp(PREVIEW_URL, 15000);
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 15000);
    const target = await openTarget();
    client = new CdpClient(target.webSocketDebuggerUrl);
    await client.connect();

    // Mobil görünüm: 390 x 844
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await client.send('Page.navigate', { url: PREVIEW_URL });

    // 1. İlk açılış ve demo veri
    await client.waitFor(
      `document.readyState === 'complete' && document.querySelectorAll('[data-book-id]').length >= 12 && document.querySelectorAll('[data-shelf-drop]').length === 4`,
      'kitaplık ve 12 kitap',
      12000,
    );
    const initial = await client.eval(`(() => ({
      books: document.querySelectorAll('[data-book-id]').length,
      shelves: document.querySelectorAll('[data-shelf-drop]').length,
      decor: document.querySelectorAll('[data-decor-type]').length,
      fairyBulbs: document.querySelectorAll('.fairy-bulb').length,
      title: document.querySelector('h1')?.textContent?.trim(),
      titleFits: (() => {
        const h1 = document.querySelector('h1');
        return Boolean(h1 && h1.scrollWidth <= h1.clientWidth + 1);
      })(),
      pager: document.body.textContent.includes('1. kitaplık'),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }))()`);
    check('12 demo kitap ve 4 raf çizildi', initial.books === 12 && initial.shelves === 4, `kitap=${initial.books}, raf=${initial.shelves}`);
    check('11 süs öğesi ve 2 raf peri ışığı (30 ampul)', initial.decor === 11 && initial.fairyBulbs === 30, `süs=${initial.decor}, ampul=${initial.fairyBulbs}`);
    check('Başlık tam sığar ve sayfalayıcı görünür', initial.title === 'Kütüphanem' && initial.titleFits && initial.pager, JSON.stringify({ title: initial.title, titleFits: initial.titleFits, pager: initial.pager }));
    check('390px mobilde yatay taşma yok', initial.overflow <= 1, `taşma=${initial.overflow}px`);

    // 2. Tema anahtarı: gündüz <-> akşam
    const themeBefore = await client.eval(`document.documentElement.dataset.theme`);
    await client.click('button[aria-label="Gündüz ışığına geç"], button[aria-label="Akşam ışığını aç"]');
    await client.waitFor(`document.documentElement.dataset.theme !== ${JSON.stringify(themeBefore)}`, 'tema değişimi');
    const themeAfter = await client.eval(`document.documentElement.dataset.theme`);
    check('Lamba düğmesi temayı değiştirir', themeAfter !== themeBefore, `${themeBefore} -> ${themeAfter}`);

    // Akşam modunu doğrula
    if (themeAfter !== 'evening') {
      await client.click('button[aria-label="Akşam ışığını aç"]');
      await client.waitFor(`document.documentElement.dataset.theme === 'evening'`, 'akşam modu');
    }
    await sleep(350);
    const eveningState = await client.eval(`(() => {
      const frame = getComputedStyle(document.documentElement).getPropertyValue('--c-frame').trim();
      const flame = document.querySelector('.candle-flame');
      const bulb = document.querySelector('.fairy-bulb');
      const flameOpacity = flame ? Number(getComputedStyle(flame).opacity) : -1;
      const bulbShadow = bulb ? getComputedStyle(bulb).boxShadow : '';
      const glowingBulbs = document.querySelectorAll('.fairy-light').length;
      return { frame, flameOpacity, glowingBulbs, bulbGlow: bulbShadow !== 'none' && bulbShadow.includes('255, 190, 110') };
    })()`);
    check(
      'Akşam modu: koyu çerçeve, yanan mum ve 30 ışıklı ampul',
      eveningState.frame === '#1b2029' && eveningState.flameOpacity > 0.5 && eveningState.bulbGlow && eveningState.glowingBulbs === 30,
      JSON.stringify(eveningState),
    );

    // Gündüz moduna dön ve peri ışıklarının sakinleştiğini doğrula
    await client.click('button[aria-label="Gündüz ışığına geç"]');
    await client.waitFor(`document.documentElement.dataset.theme === 'day'`, 'gündüz modu');
    await sleep(750);
    const dayState = await client.eval(`(() => {
      const frame = getComputedStyle(document.documentElement).getPropertyValue('--c-frame').trim();
      const bulb = document.querySelector('.fairy-bulb');
      return {
        frame,
        bulbShadow: bulb ? getComputedStyle(bulb).boxShadow : '',
        bulbOpacity: bulb ? Number(getComputedStyle(bulb).opacity) : -1,
        twinklingBulbs: document.querySelectorAll('.fairy-light').length,
      };
    })()`);
    check(
      'Gündüz modu: açık çerçeve ve sakin peri ışıkları',
      dayState.frame === '#f4efe6' && dayState.bulbShadow === 'none' && dayState.bulbOpacity < 0.9 && dayState.twinklingBulbs === 0,
      JSON.stringify(dayState),
    );

    // Akşam moduna geri dön (görsel testler için)
    await client.click('button[aria-label="Akşam ışığını aç"]');
    await client.waitFor(`document.documentElement.dataset.theme === 'evening'`, 'akşam modu 2');

    // 2b. Sağ boşluğa sürükleme: öğe sağa park eder ve sayfa yenilenince yerinde kalır
    const rightDragCoords = await client.eval(`(() => {
      const shelf = document.querySelector('[data-shelf-scroll="0"]');
      const item = document.querySelector('[data-item-id="decor-bc1-s0-candle"]');
      if (!shelf || !item) return null;
      shelf.scrollLeft = 0;
      const style = getComputedStyle(shelf);
      const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
      const paddingRight = Number.parseFloat(style.paddingRight) || 0;
      const innerWidth = shelf.clientWidth - paddingLeft - paddingRight;
      const shelfRect = shelf.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const y = itemRect.top + itemRect.height * 0.55;
      return {
        x1: itemRect.left + itemRect.width / 2,
        y1: y,
        x2: shelfRect.left + paddingLeft + innerWidth - itemRect.width / 2,
        y2: y,
      };
    })()`);
    if (!rightDragCoords) throw new Error('Sağ sürükleme koordinatları hesaplanamadı.');
    await client.mouseDragCoords(rightDragCoords);
    await client.waitFor(
      `(() => {
        const shelf = document.querySelector('[data-shelf-scroll="0"]');
        if (!shelf) return false;
        const items = [...shelf.querySelectorAll('[data-item-id]')];
        const last = items[items.length - 1];
        if (!last || last.getAttribute('data-item-id') !== 'decor-bc1-s0-candle') return false;
        return (Number.parseFloat(last.style.marginLeft) || 0) > 0;
      })()`,
      'mum sağ kenara park edildi',
      5000,
    );
    const rightSnapshotExpr = `(() => {
      const shelf = document.querySelector('[data-shelf-scroll="0"]');
      if (!shelf) return null;
      const style = getComputedStyle(shelf);
      const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
      const paddingRight = Number.parseFloat(style.paddingRight) || 0;
      const innerWidth = shelf.clientWidth - paddingLeft - paddingRight;
      const shelfRect = shelf.getBoundingClientRect();
      const contentRight = shelfRect.left + paddingLeft + innerWidth - shelf.scrollLeft;
      const items = [...shelf.querySelectorAll('[data-item-id]')];
      const last = items[items.length - 1];
      if (!last) return null;
      const itemRect = last.getBoundingClientRect();
      const gap = Number.parseFloat(last.style.marginLeft) || 0;
      return {
        order: items.map((el) => el.getAttribute('data-item-id')),
        id: last.getAttribute('data-item-id'),
        gap: Math.round(gap * 10) / 10,
        rightDistance: Math.round((contentRight - itemRect.right) * 10) / 10,
        left: Math.round(itemRect.left * 10) / 10,
        contentRight: Math.round(contentRight * 10) / 10,
        dropX: ${rightDragCoords.x2},
      };
    })()`;
    const rightBeforeReload = await client.eval(rightSnapshotExpr);
    check(
      'Sürükle-bırak: mum sağ boşluğa park edilir (gapBefore > 0, sağ duvara yaslı)',
      rightBeforeReload?.id === 'decor-bc1-s0-candle' &&
        rightBeforeReload.gap > 0 &&
        Math.abs(rightBeforeReload.rightDistance) <= 2.5,
      JSON.stringify(rightBeforeReload),
    );
    await client.send('Page.reload', { ignoreCache: true });
    await client.waitFor(
      `document.readyState === 'complete' &&
        document.querySelectorAll('[data-book-id]').length === 12 &&
        Boolean(document.querySelector('[data-item-id="decor-bc1-s0-candle"]'))`,
      'sağ park sonrası sayfa yenileme',
      12000,
    );
    await sleep(350);
    const rightAfterReload = await client.eval(rightSnapshotExpr);
    check(
      'Sayfa yenilenince sağa park eden öğe yerinde kalır',
      rightAfterReload?.id === 'decor-bc1-s0-candle' &&
        rightAfterReload.gap > 0 &&
        Math.abs(rightAfterReload.rightDistance) <= 2.5 &&
        Math.abs(rightAfterReload.gap - (rightBeforeReload?.gap ?? -1)) <= 1,
      JSON.stringify({ before: rightBeforeReload, after: rightAfterReload }),
    );

    // 3. Kitap kartı (pull-out)
    await client.click('[data-book-id="book-tutunamayanlar"]');
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label*="kitap kartı"]'))`, 'kitap kartı');
    await sleep(700);
    const pullout = await client.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"][aria-label*="kitap kartı"]');
      const rect = dialog.getBoundingClientRect();
      return {
        hasTitle: dialog.textContent.includes('Tutunamayanlar'),
        hasAuthor: dialog.textContent.includes('Oğuz Atay'),
        hasSummary: dialog.textContent.includes('Selim Işık'),
        hasDetail: dialog.textContent.includes('Detay ve Notlar'),
        hasClose: dialog.textContent.includes('Kapat'),
        fits: rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.bottom <= window.innerHeight + 1,
        rect: { left: Math.round(rect.left), right: Math.round(rect.right), bottom: Math.round(rect.bottom) },
      };
    })()`);
    check('Kitap kartı açılır ve 390px içine sığar', pullout.hasTitle && pullout.hasAuthor && pullout.hasSummary && pullout.hasDetail && pullout.hasClose && pullout.fits, JSON.stringify(pullout.rect));

    // Kitap sırtı öne çekildi mi? (motion transform)
    await sleep(500);
    const spineLift = await client.eval(`(() => {
      const root = document.querySelector('[data-book-id="book-tutunamayanlar"]');
      const motionEl = root?.children?.[1];
      if (!motionEl) return '';
      return getComputedStyle(motionEl).transform;
    })()`);
    check('Seçilen kitap sırtı 3B öne çekilir', typeof spineLift === 'string' && spineLift !== 'none' && /matrix3d/.test(spineLift), spineLift.slice(0, 48));

    // 4. Detay sayfası
    await client.clickByText('[role="dialog"][aria-label*="kitap kartı"]', 'Detay ve Notlar');
    await client.waitFor(
      `[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitap detayı') && d.textContent.includes('Değişiklikleri kaydet'))`,
      'kitap detay sayfası',
    );
    const detail = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitap detayı'));
      const swatches = dialog.querySelectorAll('button[aria-label="Bordo"], button[aria-label="Gece mavisi"]').length;
      return {
        swatches: dialog.querySelectorAll('button[aria-pressed]').length >= 8,
        hasCoverButton: dialog.textContent.includes('Kapağı değiştir'),
        hasSave: dialog.textContent.includes('Değişiklikleri kaydet'),
        hasQuotes: dialog.textContent.includes('Sevdiğin alıntılar'),
        hasDelete: dialog.textContent.includes('Kitabı sil'),
        hasFileInput: Boolean(dialog.querySelector('input[type="file"][capture="environment"]')),
        overflow: dialog.scrollWidth - dialog.clientWidth,
        swatchCount: swatches,
      };
    })()`);
    check(
      'Detay sayfası: kapak, alanlar, alıntılar, renk seçici ve silme',
      detail.hasCoverButton && detail.hasSave && detail.hasQuotes && detail.hasDelete && detail.hasFileInput && detail.swatches && detail.overflow <= 1,
      JSON.stringify({ swatchCount: detail.swatchCount, overflow: detail.overflow }),
    );

    // 4b. Open Library'den gerçek kapak indirme (ağ varsa)
    let downloadedCover = false;
    const online = await fetch('https://openlibrary.org/search.json?q=test&fields=key&limit=1', { signal: AbortSignal.timeout(8000) })
      .then((response) => response.ok)
      .catch(() => false);
    if (online) {
      await client.clickByText('[role="dialog"]', 'Open Library’den kapak bul');
      await client.waitFor(
        `(() => {
          const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitap detayı'));
          const img = dialog?.querySelector('img[alt*="kapak görseli"]');
          return Boolean(img && img.src.startsWith('blob:') && img.complete && img.naturalWidth > 50);
        })()`,
        'Open Library kapak indirme',
        20000,
      );
      const coverState = await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitap detayı'));
        const img = dialog.querySelector('img[alt*="kapak görseli"]');
        return {
          blobUrl: img.src.startsWith('blob:'),
          naturalWidth: img.naturalWidth,
          notice: dialog.textContent.includes('Kapak Open Library’den eklendi'),
          spineCoverEdge: Boolean(document.querySelector('[data-book-id="book-tutunamayanlar"] [data-cover-edge]')),
        };
      })()`);
      downloadedCover = Boolean(coverState.blobUrl && coverState.naturalWidth > 50 && coverState.spineCoverEdge);
      check('Open Library kapağı indirilir, Dexie’ye yazılır ve sırta yansır', downloadedCover && coverState.notice, JSON.stringify(coverState));
    } else {
      console.log('Bilgi: ağ bağlantısı yok, Open Library kapak kontrolü atlandı.');
    }

    // Alıntı ekle ve kaydet
    await client.setInput('[role="dialog"] input[aria-label="Yeni alıntı"]', 'Deneme alıntısı');
    await client.clickByText('[role="dialog"]', 'Ekle');
    await sleep(150);
    const quoteAdded = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitap detayı'));
      return dialog.textContent.includes('Deneme alıntısı');
    })()`);
    await client.clickByText('[role="dialog"]', 'Değişiklikleri kaydet');
    await client.waitFor(
      `[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Değişiklikler kaydedildi'))`,
      'kayıt bildirimi',
    );
    check('Alıntı eklenir ve değişiklikler kaydedilir', quoteAdded, `alıntı=${quoteAdded}`);

    // Detay ve kart kapanır
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitap detayı'));
      const closeBtn = dialog.querySelector('button[aria-label="Kapat"]');
      closeBtn.click();
    })()`);
    await client.waitFor(`![...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitap detayı'))`, 'detay kapanışı');
    await sleep(300);
    await client.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"][aria-label*="kitap kartı"]');
      const closeBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Kapat');
      closeBtn.click();
    })()`);
    await client.waitFor(`!document.querySelector('[role="dialog"][aria-label*="kitap kartı"]')`, 'kart kapanışı');
    check('Detay ve kitap kartı düzgün kapanır', true);

    // 5. Yağmur sesi (pikap)
    await client.click('button[data-decor-type="turntable"]');
    await client.waitFor(`document.body.textContent.includes('Yağmur sesi açık')`, 'yağmur çubuğu');
    const rainOn = await client.eval(`(() => {
      const disc = document.querySelector('.vinyl-disc');
      return {
        bar: Boolean([...document.querySelectorAll('[role="status"]')].find((el) => el.textContent.includes('Yağmur sesi açık'))),
        spinning: disc ? !disc.classList.contains('is-paused') : false,
        knobRing: Boolean(document.querySelector('button[data-decor-type="turntable"]')?.getAttribute('aria-pressed') === 'true'),
      };
    })()`);
    check('Pikap yağmur sesini açar, plak döner ve alt çubuk görünür', rainOn.bar && rainOn.spinning && rainOn.knobRing, JSON.stringify(rainOn));

    await client.click('button[aria-label="Yağmur sesini kapat"]');
    await client.waitFor(`!document.body.textContent.includes('Yağmur sesi açık')`, 'yağmur kapanışı');
    const rainOff = await client.eval(`(() => {
      const disc = document.querySelector('.vinyl-disc');
      return { paused: disc ? disc.classList.contains('is-paused') : false };
    })()`);
    check('Yağmur sesi kapanır ve plak durur', rainOff.paused, JSON.stringify(rainOff));

    // 6. Mum aç/kapa (akşam modunda bile söndürülebilir)
    const candleBefore = await client.eval(`document.querySelector('button[data-decor-type="candle"]')?.getAttribute('aria-pressed')`);
    await client.click('button[data-decor-type="candle"]');
    await sleep(650);
    const candleOff = await client.eval(`(() => {
      const flame = document.querySelector('.candle-flame');
      return {
        pressed: document.querySelector('button[data-decor-type="candle"]')?.getAttribute('aria-pressed'),
        flameOpacity: flame ? Number(getComputedStyle(flame).opacity) : -1,
      };
    })()`);
    check('Muma dokununca söner', candleBefore === 'true' && candleOff.pressed === 'false' && candleOff.flameOpacity < 0.15, JSON.stringify(candleOff));
    await sleep(200);
    await client.click('button[data-decor-type="candle"]');
    await sleep(650);
    const candleOn = await client.eval(`(() => {
      const flame = document.querySelector('.candle-flame');
      return {
        pressed: document.querySelector('button[data-decor-type="candle"]')?.getAttribute('aria-pressed'),
        flameOpacity: flame ? Number(getComputedStyle(flame).opacity) : -1,
      };
    })()`);
    check('Muma tekrar dokununca yanar', candleOn.pressed === 'true' && candleOn.flameOpacity > 0.5, JSON.stringify(candleOn));

    // 7. Arama ve filtre
    await client.click('button[aria-label="Ara ve filtrele"]');
    await client.waitFor(`Boolean(document.querySelector('#library-search-panel input[type="search"]'))`, 'arama paneli');
    await client.clickByText('#library-search-panel', '5★');
    await sleep(900);
    const filterState = await client.eval(`(() => {
      const match = document.querySelector('[data-book-id="book-nutuk"]')?.children?.[1];
      const dim = document.querySelector('[data-book-id="book-simyaci"]')?.children?.[1];
      const matchOpacity = match ? Number(getComputedStyle(match).opacity) : -1;
      const dimOpacity = dim ? Number(getComputedStyle(dim).opacity) : -1;
      const pressed = [...document.querySelectorAll('#library-search-panel button[aria-pressed="true"]')].map((b) => b.textContent.trim());
      return { matchOpacity, dimOpacity, pressed };
    })()`);
    check('5★ filtresi eşleşenleri parlatır, diğerlerini soldurur', filterState.matchOpacity > 0.9 && filterState.dimOpacity < 0.5 && filterState.pressed.includes('5★'), JSON.stringify(filterState));
    await client.clickByText('#library-search-panel', 'Temizle');
    await client.click('button[aria-label="Aramayı kapat"]');
    await sleep(350);

    // 8. Kitaplık sayfalayıcı
    await client.click('button[aria-label="Sonraki kitaplık"]');
    await client.waitFor(`document.body.textContent.includes('2. kitaplık')`, '2. kitaplık');
    await sleep(300);
    const secondBookcase = await client.eval(`(() => ({
      books: document.querySelectorAll('[data-book-id]').length,
      decor: document.querySelectorAll('[data-decor-type]').length,
      pager: document.body.textContent.includes('2. kitaplık'),
    }))()`);
    check('Sayfalayıcı ikinci kitaplığa geçer', secondBookcase.books === 0 && secondBookcase.decor === 1 && secondBookcase.pager, JSON.stringify(secondBookcase));
    await client.click('button[aria-label="Önceki kitaplık"]');
    await client.waitFor(`document.querySelectorAll('[data-book-id]').length === 12`, 'ilk kitaplığa dönüş');
    await sleep(250);

    // 8b. Sürükle-bırak: aynı rafta sıralama ve raflar arası taşıma
    await client.mouseDrag('[data-book-id="book-nutuk"]', '[data-book-id="book-kurk-mantolu-madonna"]', { x: 16, y: 0 });
    await client.waitFor(
      `(() => {
        const ids = [...document.querySelectorAll('[data-shelf-drop="0"] [data-book-id]')].map((el) => el.getAttribute('data-book-id'));
        return ids.length === 3 && ids[2] === 'book-nutuk' && ids[0] === 'book-ince-memed-1';
      })()`,
      'aynı raf sıralaması',
      5000,
    );
    const reordered = await client.eval(`[...document.querySelectorAll('[data-shelf-drop="0"] [data-book-id]')].map((el) => el.getAttribute('data-book-id'))`);
    check('Sürükle-bırak aynı rafta sırayı değiştirir', JSON.stringify(reordered) === JSON.stringify(['book-ince-memed-1', 'book-kurk-mantolu-madonna', 'book-nutuk']), JSON.stringify(reordered));

    await client.mouseDrag('[data-book-id="book-nutuk"]', '[data-shelf-drop="1"]', { x: -40, y: -10 });
    await client.waitFor(
      `Boolean(document.querySelector('[data-shelf-drop="1"] [data-book-id="book-nutuk"]'))`,
      'raflar arası taşıma',
      5000,
    );
    const moved = await client.eval(`(() => ({
      shelf0: document.querySelectorAll('[data-shelf-drop="0"] [data-book-id]').length,
      shelf1: document.querySelectorAll('[data-shelf-drop="1"] [data-book-id]').length,
      dialogOpen: Boolean(document.querySelector('[role="dialog"][aria-label*="kitap kartı"]')),
    }))()`);
    check('Sürükle-bırak kitabı başka rafa taşır', moved.shelf0 === 2 && moved.shelf1 === 4 && !moved.dialogOpen, JSON.stringify(moved));

    // 9. Üst çubuk sayfaları
    const openSheetCheck = async (buttonLabel, expectedTexts, closeCheckText) => {
      await client.click(`button[aria-label="${buttonLabel}"]`);
      await client.waitFor(
        `[...document.querySelectorAll('[role="dialog"]')].some((d) => ${JSON.stringify(expectedTexts)}.every((t) => d.textContent.includes(t)))`,
        `${buttonLabel} sayfası`,
      );
      const info = await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => ${JSON.stringify(expectedTexts)}.every((t) => d.textContent.includes(t)));
        const rect = dialog.getBoundingClientRect();
        return {
          overflow: dialog.scrollWidth - dialog.clientWidth,
          fitsWidth: rect.left >= -1 && rect.right <= window.innerWidth + 1,
          text: dialog.textContent.length,
        };
      })()`);
      check(`${buttonLabel} sayfası açılır ve taşmaz`, info.overflow <= 1 && info.fitsWidth && info.text > 20, JSON.stringify(info));
      if (closeCheckText) {
        const exists = await client.eval(`([...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes(${JSON.stringify(closeCheckText)})))`);
        check(`${buttonLabel}: beklenen içerik var`, exists, closeCheckText);
      }
      await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => ${JSON.stringify(expectedTexts)}.every((t) => d.textContent.includes(t)));
        dialog.querySelector('button[aria-label="Kapat"]').click();
      })()`);
      await client.waitFor(
        `![...document.querySelectorAll('[role="dialog"]')].some((d) => ${JSON.stringify(expectedTexts)}.every((t) => d.textContent.includes(t)))`,
        `${buttonLabel} kapanışı`,
        3000,
      );
      await sleep(120);
    };

    await openSheetCheck('Okuma istatistikleri', ['Okuma istatistikleri', 'Aylık okuma', 'En çok okunan yazarlar', 'Yıllık hedef ilerlemesi'], '12 / 24');

    // Rafları süsle: katalog, süs ekleme ve kaldırma
    await client.click('button[aria-label="Rafları süsle"]');
    await client.waitFor(`[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Rafları süsle'))`, 'süs sayfası');
    const decorSheet = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Rafları süsle'));
      const rect = dialog.getBoundingClientRect();
      return {
        catalog: dialog.querySelectorAll('button[title]').length,
        placed: dialog.querySelectorAll('ul li').length,
        overflow: dialog.scrollWidth - dialog.clientWidth,
        fits: rect.left >= -1 && rect.right <= window.innerWidth + 1,
      };
    })()`);
    check('Süs sayfası: 11 görsel öğe ve yerleşik süs listesi', decorSheet.catalog === 11 && decorSheet.placed === 11 && decorSheet.overflow <= 1 && decorSheet.fits, JSON.stringify(decorSheet));
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Rafları süsle'));
      const kum = [...dialog.querySelectorAll('button[title]')].find((b) => (b.getAttribute('title') || '').includes('Pirinç çerçeveli'));
      kum.click();
      const shelf2 = [...dialog.querySelectorAll('button[aria-label="2. raf"]')].find((b) => b.textContent.includes('2. raf'));
      shelf2.click();
    })()`);
    await sleep(200);
    await client.clickByText('[role="dialog"]', 'Kum saati ekle');
    await client.waitFor(`[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kum saati 2. rafa eklendi'))`, 'süs ekleme');
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Rafları süsle'));
      dialog.querySelector('button[aria-label="Kapat"]').click();
    })()`);
    await client.waitFor(`!document.querySelectorAll('[role="dialog"]').length`, 'süs sayfası kapanışı', 3000);
    await client.waitFor(`document.querySelectorAll('[data-decor-type="hourglass"]').length === 2`, 'yeni süs rafta', 4000);
    check('Süs seçilip rafa eklenir', true, 'Kum saati → 2. raf');

    await client.click('button[aria-label="Rafları süsle"]');
    await client.waitFor(`[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Rafları süsle'))`, 'süs sayfası 2');
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Rafları süsle'));
      const row = [...dialog.querySelectorAll('ul li')].find((li) => li.textContent.includes('Kum saati') && li.textContent.includes('2. raf'));
      row.querySelector('button').click();
    })()`);
    await client.waitFor(`[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kum saati kaldırıldı'))`, 'süs kaldırma');
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Rafları süsle'));
      dialog.querySelector('button[aria-label="Kapat"]').click();
    })()`);
    await client.waitFor(`!document.querySelectorAll('[role="dialog"]').length`, 'süs sayfası kapanışı 2', 3000);
    await client.waitFor(`document.querySelectorAll('[data-decor-type="hourglass"]').length === 1`, 'süs kaldırıldı rafta', 4000);
    check('Süs listeden kaldırılır', true, 'Kum saati kaldırıldı');

    // Ayarlar: içerik ve örnek kapak indirme (ağ varsa)
    await client.click('button[aria-label="Ayarlar"]');
    await client.waitFor(
      `[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Yedekten geri yükle') && d.textContent.includes('Örnek kitap kapaklarını indir') && d.textContent.includes('Otomatik'))`,
      'ayarlar sayfası',
    );
    const settingsInfo = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Yedekten geri yükle'));
      const rect = dialog.getBoundingClientRect();
      return {
        overflow: dialog.scrollWidth - dialog.clientWidth,
        fits: rect.left >= -1 && rect.right <= window.innerWidth + 1,
        hasTheme: dialog.textContent.includes('Otomatik') && dialog.textContent.includes('Gündüz') && dialog.textContent.includes('Akşam'),
        hasBackup: dialog.textContent.includes('Yedeği indir (JSON)') && dialog.textContent.includes('Yedekten geri yükle'),
        hasDemoClean: dialog.textContent.includes('Örnek kitapları temizle'),
      };
    })()`);
    check('Ayarlar sayfası: tema, yedek ve demo temizliği görünür', settingsInfo.overflow <= 1 && settingsInfo.fits && settingsInfo.hasTheme && settingsInfo.hasBackup && settingsInfo.hasDemoClean, JSON.stringify(settingsInfo));

    if (online) {
      await client.clickByText('[role="dialog"]', 'Örnek kitap kapaklarını indir');
      await client.waitFor(
        `(() => {
          const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Yedekten geri yükle'));
          if (!dialog) return false;
          const finished = [...dialog.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Örnek kitap kapaklarını indir');
          const text = dialog.textContent;
          const hasResult = text.includes('kapak indirildi') || text.includes('kapak bulunamadı') || text.includes('zaten indirilmiş') || text.includes('Örnek kitap bulunmuyor');
          return finished && hasResult;
        })()`,
        'örnek kapak indirme',
        90000,
      );
      const coverStatus = await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Yedekten geri yükle'));
        return [...dialog.querySelectorAll('p')].map((p) => p.textContent.trim()).find((t) => t.includes('kapak indirildi') || t.includes('kapak bulunamadı') || t.includes('zaten indirilmiş')) || '';
      })()`);
      await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Yedekten geri yükle'));
        dialog.querySelector('button[aria-label="Kapat"]').click();
      })()`);
      await client.waitFor(`!document.querySelectorAll('[role="dialog"]').length`, 'ayarlar kapanışı', 3000);
      await sleep(700);
      const edgeCount = await client.eval(`document.querySelectorAll('[data-cover-edge]').length`);
      check('Örnek kitap kapakları indirilir ve raflara yansır', edgeCount >= 2, `${coverStatus}; kapak izi=${edgeCount}`);
    } else {
      await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Yedekten geri yükle'));
        dialog.querySelector('button[aria-label="Kapat"]').click();
      })()`);
      await client.waitFor(`!document.querySelectorAll('[role="dialog"]').length`, 'ayarlar kapanışı', 3000);
      console.log('Bilgi: ağ bağlantısı yok, örnek kapak indirme kontrolü atlandı.');
    }
    await sleep(150);

    // 10. Kitap ekle sayfası: sekmeler, arama, kamera yedeği ve elle ekleme
    await client.click('button[aria-label="Kitap ekle"]');
    await client.waitFor(`[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitaba ekle'))`, 'kitap ekle sayfası');
    const addTabs = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
      return [...dialog.querySelectorAll('[role="tab"]')].map((t) => t.textContent.trim());
    })()`);
    check('Kitap ekle: üç sekme görünür', addTabs.join('|') === 'Ara|Barkod|Elle Ekle', addTabs.join(', '));

    // Open Library araması (ağ varsa): mevcut kitap rozeti + yeni kitap önizlemesi
    if (online) {
      await client.setInput('[role="dialog"] input[type="search"]', 'Tutunamayanlar');
      await client.waitFor(
        `(() => {
          const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
          return Boolean(
            dialog?.querySelector('ul[aria-label="Arama sonuçları"] button') &&
            dialog.querySelector('[data-duplicate-badge="search"]'),
          );
        })()`,
        'Open Library mevcut kitap rozeti',
        15000,
      );
      const duplicateSearch = await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
        const badge = dialog.querySelector('[data-duplicate-badge="search"]');
        return {
          badge: badge?.textContent?.trim() ?? '',
          count: dialog.querySelectorAll('ul[aria-label="Arama sonuçları"] li').length,
        };
      })()`);
      await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
        dialog.querySelector('ul[aria-label="Arama sonuçları"] button').click();
      })()`);
      await client.waitFor(
        `Boolean(document.querySelector('[role="dialog"][aria-label*="Tutunamayanlar kitap kartı"]')) &&
          ![...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitaba ekle'))`,
        'mevcut kitaba git',
        6000,
      );
      const openedExisting = await client.eval(`(() => ({
        addClosed: ![...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitaba ekle')),
        pullout: Boolean(document.querySelector('[role="dialog"][aria-label*="Tutunamayanlar kitap kartı"]')),
      }))()`);
      check(
        'Open Library aramasında mevcut kitap rozetlenir ve tıklayınca mevcut kitap açılır',
        duplicateSearch.badge.includes('Kitaplığında var') &&
          duplicateSearch.badge.includes('1. Kitaplık · 2. raf') &&
          openedExisting.addClosed &&
          openedExisting.pullout,
        JSON.stringify({ ...duplicateSearch, ...openedExisting }),
      );
      await client.eval(`(() => {
        document.querySelector('[role="dialog"][aria-label*="Tutunamayanlar kitap kartı"] button[aria-label="Kitap kartını kapat"]').click();
      })()`);
      await client.waitFor(
        `!document.querySelector('[role="dialog"][aria-label*="kitap kartı"]')`,
        'mevcut kitap kartı kapanışı',
      );
      await client.click('button[aria-label="Kitap ekle"]');
      await client.waitFor(
        `[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitaba ekle'))`,
        'kitap ekle yeniden açıldı',
      );
      await client.setInput('[role="dialog"] input[type="search"]', 'The Hobbit');
      await client.waitFor(
        `(() => {
          const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
          return Boolean(dialog?.querySelector('ul[aria-label="Arama sonuçları"] button'));
        })()`,
        'Open Library yeni kitap sonuçları',
        15000,
      );
      await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
        const first = [...dialog.querySelectorAll('ul[aria-label="Arama sonuçları"] li')].find(
          (li) => !li.querySelector('[data-duplicate-badge="search"]'),
        );
        (first?.querySelector('button') ?? dialog.querySelector('ul[aria-label="Arama sonuçları"] button')).click();
      })()`);
      await client.waitFor(
        `(() => {
          const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
          if (!dialog || !dialog.textContent.includes('Aramaya dön')) return false;
          const title = dialog.querySelector('input[type="text"]');
          return Boolean(title && title.value.toLocaleLowerCase('tr-TR').includes('hobbit'));
        })()`,
        'arama önizlemesi',
        25000,
      );
      const pickedInfo = await client.eval(`(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
        const addButton = [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('Rafa ekle'));
        return {
          hasAdd: dialog.textContent.includes('Rafa ekle'),
          addEnabled: Boolean(addButton && !addButton.disabled),
          hasDuplicateWarning: Boolean(dialog.querySelector('[data-duplicate-warning="add"]')),
          summaryLength: (dialog.querySelector('textarea')?.value ?? '').length,
          hasCover: Boolean(dialog.querySelector('img[alt="Seçilen kapak önizlemesi"]')),
        };
      })()`);
      check(
        'Open Library araması yeni kitabı önizler ve rafa ekilebilir tutar',
        pickedInfo.hasAdd && pickedInfo.addEnabled && !pickedInfo.hasDuplicateWarning && pickedInfo.hasCover,
        JSON.stringify({ count: duplicateSearch.count, ...pickedInfo }),
      );
      await client.clickByText('[role="dialog"]', 'Aramaya dön');
      await sleep(350);
    } else {
      console.log('Bilgi: ağ bağlantısı yok, Open Library arama kontrolü atlandı.');
    }

    // Barkod sekmesi: kamera yoksa nazik geri bildirim + ISBN girişi
    await client.clickByText('[role="dialog"]', 'Barkod');
    await sleep(1200);
    const isbnTab = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
      return {
        hasIsbnButton: dialog.textContent.includes('ISBN ile getir'),
        hasFallback: dialog.textContent.includes('Kamera') || dialog.textContent.includes('ISBN’i elle yaz') || dialog.textContent.includes('kamera'),
        hasVideo: Boolean(dialog.querySelector('video')),
        hasInput: Boolean(dialog.querySelector('input[placeholder="978..."]')),
      };
    })()`);
    check('Barkod sekmesi: ISBN girişi ve kamera yedeği hazır', isbnTab.hasIsbnButton && isbnTab.hasFallback && isbnTab.hasInput, JSON.stringify(isbnTab));

    // Elle ekle sekmesi: yeni kitap kaydet
    await client.clickByText('[role="dialog"]', 'Elle Ekle');
    await sleep(300);
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
      const inputs = [...dialog.querySelectorAll('input[type="text"]')];
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const fill = (el, value) => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
      fill(inputs[0], 'Deneme Kitabı');
      fill(inputs[1], 'Sınav Yazarı');
      const numberInputs = [...dialog.querySelectorAll('input[type="number"]')];
      fill(numberInputs[0], '248');
      fill(numberInputs[1], '2024');
    })()`);
    await sleep(200);
    const manualFilled = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
      return dialog.textContent.includes('Deneme Kitabı');
    })()`);
    await client.clickByText('[role="dialog"]', 'Rafa ekle');
    await client.waitFor(`document.querySelectorAll('[data-book-id]').length === 13`, 'yeni kitap rafa eklendi', 8000);
    await sleep(400);
    const added = await client.eval(`(() => ({
      books: document.querySelectorAll('[data-book-id]').length,
      hasNew: document.body.textContent.includes('Deneme Kitabı'),
      sheetClosed: ![...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitaba ekle')),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }))()`);
    check('Elle eklenen kitap rafa düşer ve sayfa kapanır', manualFilled && added.books === 13 && added.hasNew && added.sheetClosed && added.overflow <= 1, JSON.stringify(added));

    // 10b. Elle ekle: mevcut kitabı tekrar ekleme engeli
    await client.click('button[aria-label="Kitap ekle"]');
    await client.waitFor(`[...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitaba ekle'))`, 'kitap ekle tekrar açıldı');
    await client.clickByText('[role="dialog"]', 'Elle Ekle');
    await sleep(250);
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
      const inputs = [...dialog.querySelectorAll('input[type="text"]')];
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const fill = (el, value) => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
      fill(inputs[0], 'Nutuk');
      fill(inputs[1], 'Mustafa Kemal Atatürk');
    })()`);
    await client.waitFor(
      `Boolean([...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'))?.querySelector('[data-duplicate-warning="add"]'))`,
      'elle ekle mükerrer uyarısı',
      4000,
    );
    await sleep(200);
    const duplicateManual = await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
      const warning = dialog?.querySelector('[data-duplicate-warning="add"]');
      const addButton = [...(dialog?.querySelectorAll('button') ?? [])].find((b) => b.textContent.includes('Rafa ekle'));
      const goButton = [...(warning?.querySelectorAll('button') ?? [])].find((b) => b.textContent.includes('Mevcut kitaba git'));
      return {
        warning: warning?.textContent?.trim() ?? '',
        hasGo: Boolean(goButton),
        addDisabled: Boolean(addButton?.disabled),
        books: document.querySelectorAll('[data-book-id]').length,
        sheetOpen: Boolean(dialog),
      };
    })()`);
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
      const addButton = [...(dialog?.querySelectorAll('button') ?? [])].find((b) => b.textContent.includes('Rafa ekle'));
      addButton?.click();
    })()`);
    await sleep(300);
    const afterDuplicateAttempt = await client.eval(`(() => ({
      books: document.querySelectorAll('[data-book-id]').length,
      sheetOpen: [...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent.includes('Kitaba ekle')),
    }))()`);
    check(
      'Elle ekle: mevcut kitap uyarılır, ekleme kapanır ve toplam kitap sayısı değişmez',
      duplicateManual.warning.includes('Bu kitap zaten 1. Kitaplık ·') &&
        duplicateManual.warning.includes('raf konumunda var.') &&
        duplicateManual.hasGo &&
        duplicateManual.addDisabled &&
        duplicateManual.books === 13 &&
        duplicateManual.sheetOpen &&
        afterDuplicateAttempt.books === 13 &&
        afterDuplicateAttempt.sheetOpen,
      JSON.stringify({ ...duplicateManual, after: afterDuplicateAttempt }),
    );
    await client.eval(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Kitaba ekle'));
      dialog.querySelector('button[aria-label="Kapat"]').click();
    })()`);
    await client.waitFor(`!document.querySelectorAll('[role="dialog"]').length`, 'mükerrer uyarı sonrası kapanış', 3000);

    // 11. Masaüstü görünüm
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(500);
    const desktop = await client.eval(`(() => {
      const shell = document.querySelector('.app-shell');
      const style = shell ? getComputedStyle(shell) : null;
      const bookcase = document.querySelector('section[aria-label*="kitaplığı"]');
      const rect = bookcase?.getBoundingClientRect();
      return {
        shellRadius: style?.borderTopLeftRadius,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        bookcaseWidth: rect ? Math.round(rect.width) : 0,
        bookcaseVisible: rect ? rect.width > 600 && rect.left >= 0 && rect.right <= window.innerWidth + 1 : false,
      };
    })()`);
    check(
      'Masaüstü: koyu tuval üzerinde yuvarlak parşömen kabuk',
      desktop.shellRadius === '34px' && desktop.bodyBg === 'rgb(17, 22, 31)' && desktop.overflow <= 1 && desktop.bookcaseVisible,
      JSON.stringify(desktop),
    );

    // Masaüstünde kitap kartı açılışı
    await client.click('[data-book-id="book-nutuk"]');
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label*="kitap kartı"]'))`, 'masaüstü kitap kartı');
    await sleep(450);
    const desktopCard = await client.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"][aria-label*="kitap kartı"]');
      const rect = dialog.getBoundingClientRect();
      return {
        fits: rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.top >= -1 && rect.bottom <= window.innerHeight + 1,
        width: Math.round(rect.width),
      };
    })()`);
    check('Masaüstünde kitap kartı ekrana sığar', desktopCard.fits && desktopCard.width > 400, JSON.stringify(desktopCard));
    await client.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"][aria-label*="kitap kartı"]');
      const closeBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Kapat');
      closeBtn.click();
    })()`);
    await client.waitFor(`!document.querySelector('[role="dialog"][aria-label*="kitap kartı"]')`, 'masaüstü kart kapanışı');

    // 11b. 360px dar ekran denetimi
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 360,
      height: 800,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(450);
    const narrow = await client.eval(`(() => {
      const bookcase = document.querySelector('section[aria-label*="kitaplığı"]');
      const rect = bookcase?.getBoundingClientRect();
      const h1 = document.querySelector('h1');
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        bookcaseFits: rect ? rect.left >= -1 && rect.right <= window.innerWidth + 1 : false,
        titleFits: Boolean(h1 && h1.scrollWidth <= h1.clientWidth + 1),
        headerHeight: Math.round(document.querySelector('header')?.getBoundingClientRect().height ?? 0),
      };
    })()`);
    check('360px dar ekranda taşma yok ve başlık tam sığar', narrow.overflow <= 1 && narrow.bookcaseFits && narrow.titleFits && narrow.headerHeight < 110, JSON.stringify(narrow));
    await client.click('[data-book-id="book-tutunamayanlar"]');
    await client.waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label*="kitap kartı"]'))`, '360px kitap kartı');
    await sleep(650);
    const narrowCard = await client.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"][aria-label*="kitap kartı"]');
      const rect = dialog.getBoundingClientRect();
      const cover = dialog.querySelector('img[alt*="kapak görseli"]');
      return {
        fits: rect.left >= -1 && rect.right <= window.innerWidth + 1 && rect.bottom <= window.innerHeight + 1,
        width: Math.round(rect.width),
        coverVisible: Boolean(cover && cover.naturalWidth > 0),
      };
    })()`);
    check(
      '360px ekranda kitap kartı ve gerçek kapak sığar',
      narrowCard.fits && narrowCard.width <= 340 && (!downloadedCover || narrowCard.coverVisible),
      JSON.stringify(narrowCard),
    );

    // 12. Konsol ve sayfa hatası denetimi
    await sleep(300);
    check('Sıfır yakalanmamış sayfa hatası', client.pageErrors.length === 0, client.pageErrors.slice(0, 3).join(' | '));
    check('Sıfır konsol hatası', client.consoleErrors.length === 0, client.consoleErrors.slice(0, 3).join(' | '));

    if (client.logErrors.length > 0) {
      console.log(`Bilgi: ${client.logErrors.length} ağ/günlük hatası kaydedildi (kritik değil):`);
      for (const line of client.logErrors.slice(0, 5)) console.log(`  - ${line.slice(0, 160)}`);
    }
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
    await sleep(500);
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

  console.log(`\nDuman testi özeti: ${results.length - failed} / ${results.length} kontrol geçti.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error('Duman testi çöktü:', error.message);
  process.exitCode = 1;
});
