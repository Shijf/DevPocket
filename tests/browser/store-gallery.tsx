// Screenshot-only route, served by the existing Vite preview:
// /tests/browser/store-gallery.html?tool=headers|proxy|json|url|qr&lang=en|zh-CN
// Capture #store-gallery-canvas at 1280 x 800, deviceScaleFactor 1, after
// html[data-store-gallery-ready="true"]. No browser/server is launched here.
import { createRoot } from 'react-dom/client';
import { Wrench } from 'lucide-react';
import type { AppState, HeaderRule } from '../../src/lib/model';
import type { Language } from '../../src/lib/locale';
import '../../src/styles.css';
import '../../src/quick-popup.css';
import './store-gallery.css';

const galleryTools = ['headers', 'proxy', 'json', 'url', 'qr'] as const;
type GalleryTool = typeof galleryTools[number];
const params = new URLSearchParams(location.search);
const requestedTool = params.get('tool') ?? 'headers';
const tool: GalleryTool = galleryTools.find(id => id === requestedTool) ?? 'headers';
const lang: Language = params.get('lang') === 'zh-CN' ? 'zh-CN' : 'en';

interface GalleryStatus {
  ready: boolean;
  tool: GalleryTool;
  lang: Language;
  width: 1280;
  height: 800;
  storage: 'tab-memory';
  storageWrites: number;
  popupScale?: number;
  error?: string;
}
declare global { interface Window { __STORE_GALLERY__: GalleryStatus } }
window.__STORE_GALLERY__ = { ready: false, tool, lang, width: 1280, height: 800, storage: 'tab-memory', storageWrites: 0 };

// Match the other fixtures' Storage-prototype adapter, including enumeration
// and clear. Neither localStorage nor sessionStorage ever reaches disk here.
const memory = new Map<string, string>();
const stores = new WeakMap<Storage, Map<string, string>>([
  [localStorage, memory], [sessionStorage, new Map<string, string>()],
]);
function memoryFor(storage: Storage) {
  const found = stores.get(storage);
  if (!found) throw new Error('Unexpected Storage instance');
  return found;
}
let writes = 0;
Storage.prototype.getItem = function (key: string) { return memoryFor(this).get(String(key)) ?? null; };
Storage.prototype.setItem = function (key: string, value: string) { memoryFor(this).set(String(key), String(value)); writes++; };
Storage.prototype.removeItem = function (key: string) { memoryFor(this).delete(String(key)); writes++; };
Storage.prototype.clear = function () { memoryFor(this).clear(); writes++; };
Storage.prototype.key = function (index: number) { return [...memoryFor(this).keys()][index] ?? null; };
Object.defineProperty(Storage.prototype, 'length', { configurable: true, get(this: Storage) { return memoryFor(this).size; } });

function header(id: string, name: string, value: string, enabled = true, pattern = 'https://api.example.com/*'): HeaderRule {
  return {
    id: `gallery-${id}`, name, description: '', enabled, patterns: [pattern], methods: [], scope: 'all', updatedAt: 0,
    headers: [{ id: `gallery-entry-${id}`, name, value, operation: 'set' }],
  };
}
const state: AppState = {
  version: 1, revision: 0, enabled: true,
  rules: [
    header('lane', 'x-swimlane', 'feature-cart'),
    header('alternate', 'x-swimlane', 'staging', false),
    header('debug', 'x-debug', 'true'),
    header('client', 'x-client', 'web-demo', true, 'https://example.com/*'),
    header('trace', 'x-trace-id', 'demo-0001'),
    header('preview', 'x-preview', 'enabled', true, 'https://example.com/preview/*'),
  ],
  proxyEnabled: true,
  proxies: [
    ['js', 'dev'], ['css', 'cdn'], ['api', 'api'], ['img', 'img'],
  ].map(([path, host], index) => ({
    id: `gallery-proxy-${path}`, source: `https://example.com/${path}/*`, target: `https://${host}.example.com/*`,
    enabled: index !== 3, methods: [],
    resourceTypes: ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'],
  })),
  blocks: [], blockEnabled: false, mocks: [], mockEnabled: false,
};
const drafts = {
  json: '{\n  "env": "dev",\n  "retry": 2,\n  "cache": true\n}',
  'json-right': '{\n  "env": "test",\n  "retry": 2,\n  "trace": "on"\n}',
  url: 'https://example.com/search?q=devtools&tag=web&tag=api#results',
  qr: 'https://github.com/Shijf/DevPocket',
};
// Seed before importing any production runtime. No restored dirty network drafts
// means mounting does not enqueue a Header/Proxy save or fabricate a saved status.
memory.set('devpocket-tools-preview-v1', JSON.stringify(state));
memory.set('preview-devpocket-language', lang);
memory.set('preview-devpocket-tools-more-tool-order', JSON.stringify(galleryTools));
for (const [key, value] of Object.entries(drafts)) memory.set(`preview-devpocket-${key}-text-draft`, value);

const copy = {
  en: {
    demo: 'Demo data',
    headers: { label: 'HEADER EDITOR', headline: 'Your headers.\nYour rules.', subline: 'Match URLs. Toggle headers. Autosave.' },
    proxy: { label: 'RESOURCE PROXY', headline: 'Give resources\na new route.', subline: 'Point scripts, styles, and APIs to a new URL.' },
    json: { label: 'JSON COMPARE', headline: 'Spot the change\nin your JSON.', subline: 'See added, removed, and modified fields side by side.' },
    url: { label: 'URL EDITOR', headline: 'Every parameter.\nReady to edit.', subline: 'Edit query parameters, including repeated keys.' },
    qr: { label: 'QR CODE', headline: 'Turn a link\ninto a QR code.', subline: 'Generate locally. Preview and download a PNG.' },
  },
  'zh-CN': {
    demo: '示例数据',
    headers: { label: '请求头编辑', headline: '请求头，\n按需定制。', subline: '按网址配置请求头，独立开关，自动保存。' },
    proxy: { label: '资源代理', headline: '资源代理，\n灵活指向。', subline: '为脚本、样式和接口配置目标地址。' },
    json: { label: 'JSON 对比', headline: 'JSON 差异，\n一眼看清。', subline: '左右对比，清晰标记新增、删除与修改。' },
    url: { label: 'URL 编辑', headline: 'URL 参数，\n清楚可编辑。', subline: '逐项编辑查询参数，保留重复项与片段。' },
    qr: { label: '二维码生成', headline: '分享链接，\n扫一扫就好。', subline: '本地生成二维码，预览并下载 PNG。' },
  },
} as const;

function select<T extends Element = HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing gallery element: ${selector}`);
  return node;
}
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function until(predicate: () => unknown, description: string) {
  const deadline = performance.now() + 10000;
  while (!predicate()) {
    if (performance.now() > deadline) throw new Error(`Gallery timed out: ${description}`);
    await pause(25);
  }
}
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

async function prepare() {
  if (requestedTool !== tool || (params.has('lang') && !['en', 'zh-CN'].includes(params.get('lang')!))) {
    throw new Error('Use ?tool=headers|proxy|json|url|qr&lang=en|zh-CN');
  }
  const validateState: typeof import('../../src/lib/rules').validateState = (await import('../../src/lib/rules')).validateState;
  validateState(state);
  const { PopupTools } = await import('../../src/PopupTools');
  const { initializeLanguage, useLanguage, t } = await import('../../src/lib/i18n');
  const { flushPendingWrites } = await import('../../src/lib/pendingWrites');
  await initializeLanguage();

  function Gallery() {
    const { language } = useLanguage();
    const text = copy[language][tool];
    return <div id="store-gallery-canvas" lang={language} data-tool={tool}>
      <div className="store-gallery-backdrop" aria-hidden="true" />
      <div className="store-gallery-brand"><span className="store-gallery-brand-icon" aria-hidden="true"><Wrench size={23} /></span><span>DevPocket</span></div>
      <section className="store-gallery-copy" aria-labelledby="store-gallery-headline">
        <p className="store-gallery-eyebrow">{text.label}</p>
        <h1 id="store-gallery-headline">{text.headline}</h1>
        <p className="store-gallery-subline">{text.subline}</p>
      </section>
      <span className="store-gallery-number">0{galleryTools.indexOf(tool) + 1} / 05</span>
      <span className="store-gallery-demo">{copy[language].demo}</span>
      <div className="store-gallery-stage">
        <div className="store-gallery-popup-frame"><div className="store-gallery-popup"><PopupTools /></div></div>
      </div>
    </div>;
  }
  createRoot(select('#root')).render(<Gallery />);
  await until(() => {
    const headerInput = document.querySelector<HTMLInputElement>('.header-fields input');
    const proxyInput = [...document.querySelectorAll<HTMLInputElement>('.quick-row > input')].find(input => input.value === state.proxies![0].source);
    return headerInput?.value === 'x-swimlane' && !headerInput.disabled && proxyInput && !proxyInput.disabled
      && ['json', 'url', 'qr'].every(id => {
        const input = document.querySelector<HTMLTextAreaElement>(`#${id}-text`);
        return input && !input.disabled && input.value === drafts[id as keyof typeof drafts];
      });
  }, 'real configuration and drafts');

  select<HTMLButtonElement>(`[data-tool-id="${tool}"]`).click();
  await until(() => document.querySelector(`[data-tool-id="${tool}"][aria-pressed="true"]`), 'selected tool');
  if (tool === 'headers') {
    // Real disclosure buttons expose URL matching without changing a rule.
    const disclosures = document.querySelectorAll<HTMLButtonElement>('.header-fields .quick-row-disclosure');
    for (const index of [0, 5]) disclosures[index].click();
    await until(() => document.querySelectorAll('.header-fields .quick-row-disclosure[aria-expanded="true"]').length === 2, 'Header URL disclosures');
  }
  if (tool === 'json') {
    const compare = [...document.querySelectorAll<HTMLButtonElement>('.json-view-tabs button')].find(button => button.textContent === t('对比'));
    if (!compare) throw new Error('Missing actual JSON comparison control');
    compare.click();
    await until(() => document.querySelectorAll('.json-tree-split .json-tree').length === 2 && document.querySelector('.json-diff-added'), 'JSON comparison');
  }
  // QrTool is mounted even in the other scenes. Wait for its real local PNG so
  // no deferred rendering is left after readiness; never request the encoded URL.
  await until(() => document.querySelector<HTMLImageElement>('.qr-preview img')?.complete, 'local QR generation');
  await select<HTMLImageElement>('.qr-preview img').decode();
  await document.fonts.ready;
  await flushPendingWrites();
  await pause(200); // Allow existing 120ms production transitions to settle.
  await flushPendingWrites();

  // Scale the entire unmodified 600px UI, fitting its natural height into the
  // frame. Nothing inside the popup is hidden, restyled, or replaced for capture.
  const popup = select('.store-gallery-popup');
  const frame = select('.store-gallery-popup-frame');
  const scale = Math.min(598 / 600, 648 / popup.offsetHeight);
  frame.style.width = `${600 * scale}px`;
  frame.style.height = `${popup.offsetHeight * scale}px`;
  popup.style.setProperty('--store-gallery-scale', String(scale));
  await nextFrame(); await nextFrame();
  const canvasBounds = select('#store-gallery-canvas').getBoundingClientRect();
  const popupBounds = popup.getBoundingClientRect();
  if (canvasBounds.width !== 1280 || canvasBounds.height !== 800 || popup.offsetWidth !== 600
      || popupBounds.left < canvasBounds.left || popupBounds.right > canvasBounds.right
      || popupBounds.top < canvasBounds.top || popupBounds.bottom > canvasBounds.bottom) {
    throw new Error('Gallery canvas or popup does not fit');
  }
  const errors = [...document.querySelectorAll<HTMLElement>('.store-gallery-popup [role="alert"]')].filter(node => node.textContent?.trim());
  if (errors.length) throw new Error(errors.map(node => node.textContent).join('\n'));
  if (writes !== 0) throw new Error(`Gallery setup unexpectedly wrote storage ${writes} times`);
  window.__STORE_GALLERY__ = { ...window.__STORE_GALLERY__, ready: true, popupScale: scale, storageWrites: writes };
  document.documentElement.dataset.storeGalleryReady = 'true';
  window.dispatchEvent(new CustomEvent('store-gallery-ready', { detail: window.__STORE_GALLERY__ }));
}

void prepare().catch(error => {
  window.__STORE_GALLERY__.error = error instanceof Error ? error.message : String(error);
  const output = select('#store-gallery-error');
  output.textContent = window.__STORE_GALLERY__.error;
  output.hidden = false;
  document.documentElement.dataset.storeGalleryError = 'true';
});
