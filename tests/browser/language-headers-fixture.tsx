// Uses the actual popup and save queues, with a tab-local storage adapter so
// browser checks never modify the user's preview settings.
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import '../../src/styles.css';
import '../../src/quick-popup.css';

const memory = new Map<string, string>();
let failLanguageWrite = false;
Storage.prototype.getItem = function (key: string) { return memory.get(key) ?? null; };
Storage.prototype.setItem = function (key: string, value: string) {
  if (failLanguageWrite && key === 'preview-devpocket-language') throw new Error('Fixture storage failure');
  memory.set(key, value);
};
Storage.prototype.removeItem = function (key: string) { memory.delete(key); };
const { PopupTools } = await import('../../src/PopupTools');
const { initializeLanguage, useLanguage, setLanguage } = await import('../../src/lib/i18n');
const { flushPendingWrites } = await import('../../src/lib/pendingWrites');
const { readState } = await import('../../src/lib/storage');
const { rowsFromState } = await import('../../src/lib/quick');
await initializeLanguage();
const pause = () => new Promise(resolve => setTimeout(resolve, 60));
function select<T extends Element = HTMLElement>(selector: string) { const node = document.querySelector<T>(selector); if (!node) throw new Error(`Missing ${selector}`); return node; }
function click(selector: string) { select<HTMLElement>(selector).click(); }
function fill(selector: string, value: string) {
  const input = select<HTMLInputElement | HTMLTextAreaElement>(selector);
  const prototype = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function App() { useLanguage(); return <PopupTools />; }
function Controls() {
  const [result, setResult] = useState('Ready'), [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true); const passed: string[] = [];
    const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); passed.push(message); };
    try {
      await setLanguage('en'); await pause();
      check(document.documentElement.lang === 'en', 'document and controls switch to English');
      check(!document.querySelector('dialog[open]'), 'language change opens no dialog');
      check(!document.querySelector('.language-picker select') && !!document.querySelector('.language-picker .dropdown-trigger.icon-only'), 'language selector shows only its icon');
      const rows = document.querySelectorAll('.header-fields .quick-row');
      check(rows.length > 0 && rows[0].getBoundingClientRect().height <= 34, 'compact rows stay at 32px');
      const growingValue = select<HTMLTextAreaElement>('[aria-label="Header 2 Value"]');
      const originalSecond = growingValue.value;
      growingValue.focus(); fill('[aria-label="Header 2 Value"]', 'growing-value-'.repeat(20)); await pause();
      check(growingValue.closest('.header-value-wrap')?.classList.contains('is-expanded'), 'typing beyond one line automatically expands the focused value');
      fill('[aria-label="Header 2 Value"]', originalSecond);
      growingValue.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await pause(); await flushPendingWrites();
      click('[aria-label="View full Header 1 Key"]'); await pause();
      check(document.activeElement?.id === 'header-full-name', 'expanded key receives focus');
      const longKey = `x-${'integration-long-key-'.repeat(9)}`;
      const longValue = 'feature-value-'.repeat(250);
      fill('#header-full-name', longKey); fill('#header-full-value', longValue); await pause();
      await flushPendingWrites();
      let saved = rowsFromState(await readState())[0];
      check(saved.name === longKey && saved.value === longValue, 'long key and value autosave without truncation');
      const textarea = select<HTMLTextAreaElement>('#header-full-value');
      check(getComputedStyle(textarea).whiteSpace === 'pre-wrap' && textarea.scrollWidth <= textarea.clientWidth + 1, 'long value wraps without horizontal scrolling');
      await setLanguage('zh-CN'); await pause();
      check(select<HTMLTextAreaElement>('#header-full-value') === textarea && textarea.value === longValue, 'language switch preserves the mounted editor and input');
      fill('#header-full-value', 'line1\nline2'); await pause(); await flushPendingWrites();
      check(rowsFromState(await readState())[0].value === longValue, 'invalid multiline draft does not replace the active value');
      await setLanguage('en'); await pause();
      check(select('dialog .form-error').textContent?.includes('newlines'), 'validation feedback changes language');
      fill('#header-full-value', longValue); await pause(); await flushPendingWrites();
      click('dialog [aria-label="Close"]'); await pause();
      check(select<HTMLInputElement>('[aria-label="Header 1 Key"]').value === longKey, 'full editor synchronizes inline inputs');
      check(select('.header-input-wrap').classList.contains('has-overflow'), 'overflow keeps the expand icon visible');
      const inline = select<HTMLTextAreaElement>('[aria-label="Header 1 Value"]');
      check(inline.closest('.header-value-wrap')?.classList.contains('has-overflow'), 'long value has display-only head/tail truncation');
      check(select('.header-value-preview').textContent === longValue, 'head/tail preview retains source characters');
      inline.focus(); await pause();
      check(inline.closest('.header-value-wrap')?.classList.contains('is-expanded') && inline.clientHeight <= 68, 'focus expands inline, capped at three visible lines');
      check(inline.scrollWidth <= inline.clientWidth + 1, 'inline value wraps without horizontal scrolling');
      const clipboardWrite = navigator.clipboard.writeText;
      let copied = '';
      navigator.clipboard.writeText = async value => { copied = value; };
      try { click('[aria-label="Copy Header 1 Value"]'); await pause(); }
      finally { navigator.clipboard.writeText = clipboardWrite; }
      check(copied === longValue, 'copy uses the entire raw value, not the shortened preview');
      const changedValue = longValue + '-suffix';
      fill('[aria-label="Header 1 Value"]', changedValue); await pause(); await flushPendingWrites();
      check(rowsFromState(await readState())[0].value === changedValue, 'inline long value edits autosave in full');
      fill('[aria-label="Header 1 Value"]', 'invalid\nvalue'); await pause(); await flushPendingWrites();
      check(rowsFromState(await readState())[0].value === changedValue, 'invalid inline multiline draft keeps the last valid value active');
      fill('[aria-label="Header 1 Value"]', changedValue); await pause(); await flushPendingWrites();
      inline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await pause();
      check(!inline.closest('.header-value-wrap')?.classList.contains('is-expanded'), 'Escape collapses inline value without discarding edits');
      fill('[aria-label="Header 1 Value"]', longValue); await pause(); await flushPendingWrites();
      click('[aria-label="Toggle Header 1"]'); await pause(); await flushPendingWrites();
      check(inline.readOnly && !inline.disabled, 'disabled row allows selection but not edits');
      inline.focus(); await pause();
      check(inline.closest('.header-value-wrap')?.classList.contains('is-expanded'), 'disabled long value still expands for reading');

      click('[aria-label="View full Header 1 Value"]'); await pause();
      check(select<HTMLTextAreaElement>('#header-full-name').readOnly && select<HTMLTextAreaElement>('#header-full-value').readOnly, 'disabled row remains fully readable and selectable');
      click('dialog [aria-label="Close"]'); await pause();
      click('[data-tool-id="json"]'); await pause();
      fill('#json-text', '{"中文用户内容":"不能翻译", "id":9007199254740993}'); await pause();
      const json = select<HTMLTextAreaElement>('#json-text');
      await setLanguage('zh-CN'); await pause();
      check(select('#json-text') === json && json.value.includes('不能翻译'), 'JSON draft and user content survive language changes');
      await setLanguage('en'); await pause();
      for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tool-id]')) {
        button.click(); await pause();
        const body = [...document.querySelectorAll<HTMLElement>('.popup-content > div')].find(node => !node.hidden && node.querySelector('main'));
        const text = body?.innerText ?? '';
        if (button.dataset.toolId !== 'json') check(!/[\u3400-\u9fff]/.test(text), `English visible UI: ${button.dataset.toolId}`);
        check(select('.popup-tools').getBoundingClientRect().width === 600, `600px layout: ${button.dataset.toolId}`);
        const clipped = [...(body?.querySelectorAll<HTMLElement>('.quick-row, .tool-toolbar, .utility-body, .json-parse-layout, .json-sources-split, .json-tree-split, .network-debug-row, .storage-row, .compact-controls') ?? [])].filter(node => node.getBoundingClientRect().width > 0 && node.scrollWidth > node.clientWidth + 2);
        check(!clipped.length, `No content overflow: ${button.dataset.toolId}`);
      }
      await setLanguage('zh-CN'); await flushPendingWrites();
      await initializeLanguage();
      check(document.documentElement.lang === 'zh-CN' && memory.get('preview-devpocket-language') === 'zh-CN', 'manual preference survives reinitialization');
      failLanguageWrite = true;
      await setLanguage('en');
      let rejected = false; try { await flushPendingWrites(); } catch { rejected = true; }
      check(rejected, 'language storage failure blocks close barrier');
      failLanguageWrite = false; await setLanguage('en'); await flushPendingWrites();
      check(!document.querySelector('.language-error'), 'retry saves preference and clears the failure');
      click('[data-tool-id="headers"]'); await pause();
      check(rowsFromState(await readState())[0].name === longKey, 'language writes preserve Header configuration');
      setResult(`PASS ${passed.length}\n${passed.join('\n')}`);
    } catch (error) { setResult(`FAIL after ${passed.length}: ${(error as Error).message}\n${passed.join('\n')}`); }
    finally { failLanguageWrite = false; setBusy(false); }
  }
  return <div style={{ padding: 8 }}><button disabled={busy} onClick={() => { void run(); }}>运行语言与长内容回归</button><pre id="regression-result" style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto' }}>{result}</pre></div>;
}
createRoot(select('#root')).render(<App />);
createRoot(select('#controls')).render(<Controls />);
