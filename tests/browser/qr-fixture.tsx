// Standalone, in-memory fixture: no registry/PopupTools integration and no real
// preview settings, tab queries, network generation or file downloads.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import jsQR from 'jsqr';
import { QrTool } from '../../src/QrTool';
import { setLanguage } from '../../src/lib/i18n';
import { flushPendingWrites } from '../../src/lib/pendingWrites';
import '../../src/styles.css';
import '../../src/quick-popup.css';

const key = 'preview-devpocket-qr-text-draft';
const memory = new Map<string, string>();
let writes = 0, failWrites = false;
Storage.prototype.getItem = function (key: string) { return memory.get(key) ?? null; };
Storage.prototype.setItem = function (key: string, value: string) {
  if (key === 'preview-devpocket-qr-text-draft') { if (failWrites) throw new Error('Fixture storage failure'); writes++; }
  memory.set(key, value);
};
Storage.prototype.removeItem = function (key: string) { writes++; memory.delete(key); };

void setLanguage('zh-CN');
let siteCalls = 0;
let siteReader: () => Promise<string | undefined> = async () => undefined;
const root = createRoot(document.getElementById('root')!);
function mount() { flushSync(() => root.render(<StrictMode><QrTool readCurrentSite={() => { siteCalls++; return siteReader(); }} /></StrictMode>)); }
function select<T extends Element = HTMLElement>(selector: string) {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}
const pause = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate: () => unknown) {
  for (let count = 0; count < 100; count++) { if (predicate()) return; await pause(); }
  throw new Error('Timed out waiting for fixture state');
}
function button(text: string) {
  const found = [...document.querySelectorAll<HTMLButtonElement>('#root button')].find(node => node.textContent === text || node.getAttribute('aria-label') === text);
  if (!found) throw new Error(`Missing button: ${text}`);
  return found;
}
function click(text: string) { flushSync(() => button(text).click()); }
function fill(value: string) {
  flushSync(() => {
    const input = select<HTMLTextAreaElement>('#qr-text');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function png() { return document.querySelector<HTMLImageElement>('.qr-preview img'); }
async function decodedPng() {
  await until(png);
  const img = png()!; await img.decode();
  const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const context = canvas.getContext('2d')!; context.drawImage(img, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height);
  const decoded = jsQR(data.data, data.width, data.height, { inversionAttempts: 'dontInvert' });
  if (!decoded) throw new Error('Generated PNG did not decode');
  return { text: decoded.data, data, src: img.src };
}
mount();

function Controls() {
  const [result, setResult] = useState('Ready'), [running, setRunning] = useState(false);
  async function run() {
    setRunning(true);
    const passed: string[] = [];
    const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); passed.push(message); };
    const originalPng = HTMLCanvasElement.prototype.toDataURL;
    const originalClick = HTMLAnchorElement.prototype.click;
    try {
      await until(() => !select<HTMLTextAreaElement>('#qr-text').disabled);
      check(select<HTMLTextAreaElement>('#qr-text').value === '' && !png() && button('下载 PNG').disabled, 'starts empty without a downloadable QR');
      check(writes === 0 && siteCalls === 0, 'mount does not write a draft or guess the current URL');
      check(select('.qr-shell').getBoundingClientRect().width === 600, 'compact 600px tool width');
      const text = 'https://例子.测试/路径?q=你好😀&a=1&a=2#片段';
      fill(text);
      const encoded = await decodedPng();
      check(encoded.text === text && encoded.data.width >= 512, 'actual PNG decodes to complete Unicode input at download resolution');
      check([...encoded.data.data.slice(0, encoded.data.width * 4)].every(value => value === 255), 'PNG has an opaque white quiet zone');
      await flushPendingWrites(); check(memory.get(key) === text, 'draft is persisted independently');
      let download: { href: string; name: string } | undefined;
      HTMLAnchorElement.prototype.click = function () { download = { href: this.href, name: this.download }; };
      click('下载 PNG');
      check(download?.href === encoded.src && download.name === 'devpocket-qr.png', 'download uses the exact displayed PNG and a static filename');

      fill('new input'); check(!png() && button('下载 PNG').disabled, 'editing immediately removes the old image and disables download');
      fill('final 👋'); check((await decodedPng()).text === 'final 👋', 'rapid edits render only the latest input');
      fill('😀'.repeat(583));
      check(!png() && button('下载 PNG').disabled && select('[role="alert"]').textContent?.includes('2332'), 'UTF-8 overflow removes the prior PNG and reports bytes');
      await flushPendingWrites(); check(memory.get(key) === '😀'.repeat(583), 'over-capacity draft is preserved without truncation');

      fill('manual value'); await decodedPng(); await flushPendingWrites();
      const beforeUnavailable = writes;
      click('使用当前网站 URL'); await until(() => !select<HTMLButtonElement>('.qr-input-meta button').disabled);
      check(select<HTMLTextAreaElement>('#qr-text').value === 'manual value' && writes === beforeUnavailable, 'unavailable preview URL leaves input and storage unchanged');
      let finishSite!: (value: string) => void;
      siteReader = () => new Promise(resolve => { finishSite = resolve; });
      click('使用当前网站 URL'); fill('typed while URL was loading');
      finishSite('https://stale.example/path'); await pause();
      check(select<HTMLTextAreaElement>('#qr-text').value === 'typed while URL was loading', 'slow current-site response cannot overwrite a manual edit');
      siteReader = async () => 'https://example.com/full/path?a=1&a=2#fragment';
      click('使用当前网站 URL'); await pause();
      check((await decodedPng()).text === 'https://example.com/full/path?a=1&a=2#fragment', 'explicit current-site action preserves path, repeated query and fragment');

      await flushPendingWrites(); const beforeCancel = writes;
      click('清空二维码内容'); await pause(); click('取消'); await pause();
      check(writes === beforeCancel && !!png(), 'canceling clear preserves draft and image without writes');
      click('清空二维码内容'); await pause(); click('确认清空'); await pause(); await flushPendingWrites();
      check(!memory.has(key) && !png() && button('下载 PNG').disabled, 'confirmed clear removes draft and PNG');

      HTMLCanvasElement.prototype.toDataURL = () => { throw new Error('Fixture PNG failure'); };
      fill('retry me'); await until(() => document.querySelector('.qr-placeholder')?.textContent?.includes('失败'));
      check(!png() && button('下载 PNG').disabled, 'PNG failure cannot expose a stale downloadable image');
      HTMLCanvasElement.prototype.toDataURL = originalPng;
      click('重试'); check((await decodedPng()).text === 'retry me', 'rendering can recover with retry');

      await flushPendingWrites();
      flushSync(() => root.render(null)); mount();
      check((await decodedPng()).text === 'retry me', 'remount restores the qr draft');
      const textarea = select('#qr-text'); await setLanguage('en'); await pause();
      check(select('#qr-text') === textarea && select<HTMLTextAreaElement>('#qr-text').value === 'retry me', 'language changes keep the editor and its data mounted');
      await setLanguage('zh-CN');
      failWrites = true; fill('unsaved'); await pause();
      let rejected = false; try { await flushPendingWrites(); } catch { rejected = true; }
      check(rejected && document.querySelector('[role="alert"]')?.textContent?.includes('草稿'), 'draft failure is visible and rejects the close barrier');
      failWrites = false; fill('saved again'); await flushPendingWrites(); await decodedPng();
      check(memory.get(key) === 'saved again', 'editing retries a failed draft write');
      check(select('.qr-shell').scrollWidth <= 600 && document.body.scrollWidth <= 600 && document.documentElement.scrollWidth <= Math.max(600, window.innerWidth), 'no horizontal overflow');

      siteReader = () => new Promise(resolve => { finishSite = resolve; });
      click('使用当前网站 URL'); await flushPendingWrites(); const beforeClose = writes;
      finishSite('https://too-late.example'); await pause();
      check(writes === beforeClose && select<HTMLTextAreaElement>('#qr-text').value === 'saved again', 'close barrier cancels a pending URL read before it can enqueue a write');
      click('使用当前网站 URL'); const beforeUnmount = writes;
      flushSync(() => root.render(null)); finishSite('https://too-late.example'); await pause();
      check(writes === beforeUnmount, 'unmounted current-site request cannot write');
      mount(); await decodedPng();
      setResult(`ALL QR CHECKS PASSED (${passed.length})\n${passed.join('\n')}`);
    } catch (error) { setResult(`FAIL: ${(error as Error).message}\n${passed.join('\n')}`); }
    finally { HTMLCanvasElement.prototype.toDataURL = originalPng; HTMLAnchorElement.prototype.click = originalClick; failWrites = false; setRunning(false); }
  }
  return <div style={{ padding: 8 }}><button disabled={running} onClick={() => void run()}>Run QR regression</button><pre style={{ whiteSpace: 'pre-wrap', fontSize: 11 }} role="status">{result}</pre></div>;
}
createRoot(document.getElementById('controls')!).render(<Controls />);
