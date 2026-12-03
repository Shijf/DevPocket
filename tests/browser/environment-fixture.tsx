// Actual PopupTools, editors, environment controller and autosave queues. Only
// this document's localStorage is replaced; existing preview/extension data is
// never read or written. This fixture does not verify native MV3 networking.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { AppState } from '../../src/lib/model';
import type { EnvironmentConfig } from '../../src/lib/environments';
import '../../src/styles.css';
import '../../src/quick-popup.css';

const STATE_KEY = 'devpocket-tools-preview-v1';
const LANGUAGE_KEY = 'preview-devpocket-language';
const memory = new Map<string, string>();
const writes: { operation: 'set' | 'remove' | 'clear'; key: string; value?: string }[] = [];
const memoryStorage: Storage = {
  get length() { return memory.size; },
  key(index) { return [...memory.keys()][index] ?? null; },
  getItem(key) { return memory.get(String(key)) ?? null; },
  setItem(key, value) { key = String(key); value = String(value); writes.push({ operation: 'set', key, value }); memory.set(key, value); },
  removeItem(key) { key = String(key); writes.push({ operation: 'remove', key }); memory.delete(key); },
  clear() { writes.push({ operation: 'clear', key: '*' }); memory.clear(); },
};
Object.defineProperty(window, 'localStorage', { configurable: true, value: memoryStorage });

// Import production modules only after installing isolated storage.
const { PopupTools } = await import('../../src/PopupTools');
const { initializeLanguage, useLanguage, t } = await import('../../src/lib/i18n');
const { flushPendingWrites } = await import('../../src/lib/pendingWrites');
const { flushEnvironmentEditors } = await import('../../src/lib/environmentBarrier');
const { captureEnvironment, environmentId, DEFAULT_ENVIRONMENT } = await import('../../src/lib/environments');
const { isExtension, readState } = await import('../../src/lib/storage');
if (isExtension) throw new Error('Open this isolated fixture through the Vite HTTP preview, not as an extension page.');

function seed(): AppState {
  return {
    version: 1, revision: 0, enabled: true, proxyEnabled: true, mockEnabled: true, blockEnabled: true,
    rules: [{
      id: 'fixture-header', name: 'Environment Header', description: '', enabled: true, updatedAt: 1,
      patterns: ['https://api.example.test/*'], methods: ['GET'], scope: 'all',
      headers: [{ id: 'fixture-entry', name: 'x-fixture-lane', value: 'default-seed', operation: 'set' }],
    }],
    proxies: [{ id: 'fixture-proxy', enabled: true, source: 'https://assets.example.test/*', target: 'http://localhost:3000/default/*', methods: ['GET'], resourceTypes: ['main_frame', 'script'] }],
    mocks: [{ id: 'fixture-mock', enabled: true, source: 'https://api.example.test/user', pageOrigin: 'https://app.example.test', methods: ['GET'], status: 200, delay: 0, contentType: 'application/json', body: '{"environment":"default"}' }],
    blocks: [{ id: 'fixture-block', enabled: true, source: 'https://tracking.example.test/*', methods: [], resourceTypes: ['main_frame', 'ping'] }],
  };
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function equal(actual: unknown, expected: unknown, message: string) {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${message}\nExpected: ${JSON.stringify(expected)}\nActual: ${JSON.stringify(actual)}`);
}
function select<T extends Element = HTMLElement>(selector: string, scope: ParentNode = document): T {
  const node = scope.querySelector<T>(selector);
  assert(node, `Missing ${selector}`);
  return node;
}
function labelled<T extends HTMLElement = HTMLButtonElement>(label: string, scope: ParentNode = document): T {
  return select<T>(`[aria-label="${CSS.escape(label)}"]`, scope);
}
function clickable(node: HTMLButtonElement) {
  assert(!node.disabled && !node.closest('[hidden], [inert]'), `Cannot click unavailable control: ${node.getAttribute('aria-label') || node.textContent}`);
  flushSync(() => node.click());
}
function fill(node: HTMLInputElement | HTMLTextAreaElement, value: string) {
  assert(!node.matches(':disabled') && !node.readOnly && !node.closest('[hidden], [inert]'), `Cannot edit unavailable input: ${node.getAttribute('aria-label') || node.id}`);
  flushSync(() => {
    const prototype = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(node, value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function key(node: Element, value: string) {
  flushSync(() => node.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true })));
}
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 20));
async function until(predicate: () => unknown, description: string) {
  for (let attempt = 0; attempt < 200; attempt++) { if (predicate()) return; await pause(); }
  throw new Error(`Timed out: ${description}`);
}
async function drain() {
  await flushPendingWrites();
  await pause();
  await flushPendingWrites();
  await until(() => !document.querySelector('#root .popup-tools[inert]'), 'environment operation finished');
}
function stored(): AppState {
  const value = memory.get(STATE_KEY);
  assert(value, 'Fixture state disappeared');
  return JSON.parse(value) as AppState;
}
function snapshot() { return { writes: writes.length, entries: [...memory.entries()].sort(([a], [b]) => a.localeCompare(b)) }; }
function noWrites(before: ReturnType<typeof snapshot>, message: string) { equal(snapshot(), before, message); }
function config(id: string): EnvironmentConfig {
  const value = stored().environments?.find(item => item.id === id)?.config;
  assert(value, `Missing saved environment ${id}`);
  return value;
}
const headerInput = () => labelled<HTMLTextAreaElement>('Header 1 Value');
const headerKey = () => labelled<HTMLInputElement>('Header 1 Key');
const envTrigger = () => select<HTMLButtonElement>('#environment-picker[role="combobox"]');
const languageTrigger = () => select<HTMLButtonElement>('.language-picker [role="combobox"]');
const master = (name: string) => labelled(t(name));
function listbox(trigger: HTMLButtonElement) {
  const id = trigger.getAttribute('aria-controls');
  assert(id && trigger.getAttribute('aria-expanded') === 'true', 'Combobox must expose its open listbox');
  const menu = document.getElementById(id);
  assert(menu && menu.matches('.dropdown-menu[role="listbox"]'), 'Combobox must reference the custom listbox');
  assert(menu.parentElement === document.body, 'Dropdown menu must use its body portal');
  return menu;
}
function option(name: string, menu: HTMLElement) {
  const node = [...menu.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(item => item.querySelector('span')?.textContent === name);
  assert(node, `Missing dropdown option ${name}`);
  return node;
}
async function chooseTool(id: string) {
  clickable(select<HTMLButtonElement>(`#root [data-tool-id="${id}"]`));
  await until(() => select(`[data-tool-id="${id}"]`).getAttribute('aria-pressed') === 'true', `select tool ${id}`);
}
async function chooseEnvironment(name: string, expectedId: string) {
  clickable(envTrigger());
  clickable(option(name, listbox(envTrigger())));
  await drain();
  await until(() => environmentId(stored()) === expectedId && envTrigger().textContent?.includes(name), `activate ${name}`);
  await editorsReady();
}
async function editorsReady() {
  await until(() => ['Header 开关', '资源代理开关', '接口 Mock开关'].every(label => {
    const node = document.querySelector<HTMLButtonElement>(`[aria-label="${CSS.escape(t(label))}"]`);
    return node && !node.disabled;
  }), 'Header, proxy and Mock editors loaded');
}
async function openManager() {
  clickable(labelled(t('管理环境套装')));
  await until(() => !!document.querySelector('dialog[open] #environment-name'), 'environment manager opened');
}
function submitEnvironment(name: string) {
  fill(select<HTMLInputElement>('#environment-name'), name);
  const form = select<HTMLFormElement>('.environment-body form');
  flushSync(() => form.requestSubmit());
}
async function create(name: string) {
  await openManager();
  submitEnvironment(name);
  await drain();
  await until(() => !document.querySelector('dialog[open]') && stored().environments?.some(item => item.id === environmentId(stored()) && item.name === name), `create ${name}`);
  await editorsReady();
  return environmentId(stored());
}
async function closeDialog() {
  clickable(labelled(t('关闭'), select('dialog[open]')));
  await until(() => !document.querySelector('dialog[open]'), 'dialog closed');
}
async function setSwitch(node: HTMLButtonElement, checked: boolean) {
  if ((node.getAttribute('aria-checked') === 'true') !== checked) clickable(node);
  await drain();
  assert(node.getAttribute('aria-checked') === String(checked), 'Switch did not update');
}
function checkEditors(expected: EnvironmentConfig) {
  equal([master('Header 开关'), master('资源代理开关'), master('接口 Mock开关')].map(node => node.getAttribute('aria-checked')), [expected.enabled, expected.proxyEnabled, expected.mockEnabled].map(String), 'All three master switches must match the selected environment');
  equal(headerInput().value, expected.rules[0].headers[0].value, 'Header editor restored its value');
  equal(labelled<HTMLInputElement>(t('代理 {0} 目标', 1)).value, expected.proxies![0].target, 'Proxy editor restored its target');
  equal(labelled<HTMLInputElement>(`${t('接口 Mock')} 1 URL`).value, expected.mocks![0].source, 'Mock editor restored its URL');
  equal([labelled(t('Header {0} 开关', 1)), labelled(t('代理 {0} 开关', 1)), labelled(t('{0} {1} 开关', t('接口 Mock'), 1))].map(node => node.getAttribute('aria-checked')), [expected.rules[0].enabled, expected.proxies![0].enabled, expected.mocks![0].enabled].map(String), 'All three row switches must match their snapshots');
  equal(headerInput().readOnly, !expected.enabled || !expected.rules[0].enabled, 'Header editability follows row and master state');
  equal(labelled<HTMLInputElement>(t('代理 {0} 目标', 1)).disabled, expected.proxyEnabled === false || !expected.proxies![0].enabled, 'Proxy editability follows row and master state');
  equal(labelled<HTMLInputElement>(`${t('接口 Mock')} 1 URL`).disabled, expected.mockEnabled === false || !expected.mocks![0].enabled, 'Mock editability follows row and master state');
}
async function editMock(label: string, status: number) {
  await chooseTool('mocks');
  fill(labelled<HTMLInputElement>(`${t('接口 Mock')} 1 URL`), `https://api.example.test/${label}`);
  clickable(labelled(t('{0} {1} 详细设置', t('接口 Mock'), 1)));
  await until(() => !!document.querySelector('dialog[open] textarea'), 'Mock detail dialog');
  fill(labelled<HTMLTextAreaElement>(t('Mock 响应正文')), JSON.stringify({ environment: label }));
  fill(labelled<HTMLInputElement>(t('Mock 状态码')), String(status));
  fill(labelled<HTMLInputElement>(t('Mock 延迟')), '75');
  await drain();
  await closeDialog();
}

function App() { useLanguage(); return <PopupTools />; }
const root = createRoot(select('#root'));
async function mount(reset = false) {
  await flushPendingWrites();
  flushSync(() => root.render(null));
  if (reset) {
    memory.clear();
    memory.set(STATE_KEY, JSON.stringify(seed()));
    memory.set(LANGUAGE_KEY, 'zh-CN');
    writes.length = 0;
  }
  await initializeLanguage();
  flushSync(() => root.render(<App />));
  await editorsReady();
  await drain();
}

function Controls() {
  const [result, setResult] = useState('Ready — each run starts from a fresh in-memory fixture.');
  const [status, setStatus] = useState<'ready' | 'running' | 'pass' | 'fail'>('ready');
  async function run() {
    setStatus('running');
    const passed: string[] = [];
    let current = 'initialization';
    const step = async (name: string, action: () => Promise<void>) => {
      current = name;
      setResult(`RUNNING ${passed.length + 1}/12: ${name}\n${passed.join('\n')}`);
      await action();
      passed.push(`PASS ${passed.length + 1}. ${name}`);
    };
    let developmentId = '', reviewId = '';
    let defaultSnapshot: EnvironmentConfig, developmentSnapshot: EnvironmentConfig;
    let globalBlocks: Pick<AppState, 'blocks' | 'blockEnabled'>;
    try {
      await mount(true);
      await step('Clean mount: default first five tools, 600px layout, no writes', async () => {
        equal([...document.querySelectorAll<HTMLButtonElement>('#root [data-tool-id]')].slice(0, 5).map(node => node.dataset.toolId), ['headers', 'proxy', 'json', 'url', 'qr'], 'Latest default navigation order');
        equal(select('#root .popup-tools').getBoundingClientRect().width, 600, 'Popup width');
        equal(headerInput().value, 'default-seed', 'Deterministic Header seed');
        equal(environmentId(await readState()), DEFAULT_ENVIRONMENT, 'Legacy seed starts in implicit default');
        equal(writes.length, 0, 'Mount must not rewrite configuration or drafts');
        assert(!memory.has('preview-devpocket-tools-more-tool-order'), 'Default order must not require a saved override');
      });

      await step('Language icon/custom listbox: keyboard and Escape do not write; selection keeps editors mounted', async () => {
        const trigger = languageTrigger(), editor = headerInput();
        assert(['Language / 语言', 'Language', '语言'].includes(trigger.getAttribute('aria-label') ?? ''), 'Language trigger needs its accessible label');
        assert(trigger.classList.contains('icon-only') && !trigger.textContent?.trim() && trigger.querySelectorAll('svg').length === 1, 'Language control must show only one icon');
        assert(!document.querySelector('.language-picker select'), 'Language must not use a native select');
        const borderless = () => {
          const style = getComputedStyle(trigger);
          equal([style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth], ['0px', '0px', '0px', '0px'], 'Language icon has no border');
          equal(style.boxShadow, 'none', 'Language icon has no surrounding shadow');
        };
        borderless();
        const before = snapshot();
        trigger.focus(); key(trigger, 'ArrowDown');
        const menu = listbox(trigger);
        equal([...menu.querySelectorAll('[role="option"] > span')].map(node => node.textContent), ['Auto (Browser)', '简体中文', 'English'], 'Language options');
        assert(document.activeElement === option('简体中文', menu), 'Opening focuses selected language');
        key(document.activeElement!, 'End'); assert(document.activeElement === option('English', menu), 'End focuses last option');
        key(document.activeElement!, 'Home'); assert(document.activeElement === option('Auto (Browser)', menu), 'Home focuses first option');
        key(document.activeElement!, 'ArrowUp'); assert(document.activeElement === option('English', menu), 'Up wraps to last option');
        key(document.activeElement!, 'ArrowDown'); assert(document.activeElement === option('Auto (Browser)', menu), 'Down wraps to first option');
        borderless(); key(document.activeElement!, 'Escape');
        await drain();
        assert(!document.querySelector('.dropdown-menu') && document.activeElement === trigger, 'Escape closes the listbox and restores focus');
        equal(trigger.getAttribute('aria-expanded'), 'false', 'Closed combobox state');
        noWrites(before, 'Opening, navigation and Escape must not write');
        clickable(trigger); clickable(option('English', listbox(trigger))); await drain();
        equal(document.documentElement.lang, 'en', 'English selected');
        assert(headerInput() === editor && editor.value === 'default-seed', 'Language change must not remount or translate user data');
        clickable(languageTrigger()); clickable(option('简体中文', listbox(languageTrigger()))); await drain();
        equal(document.documentElement.lang, 'zh-CN', 'Chinese restored');
        equal(writes.slice(before.writes).map(write => write.key), [LANGUAGE_KEY, LANGUAGE_KEY], 'Only explicit language selections write preference');
      });

      await step('Pending Header edit is flushed before create; default and new environment both capture it', async () => {
        const before = stored();
        // Keep this sequence in one task: the real moduleQueue has not committed
        // the input when submit starts. No fake editor or delayed-save stub.
        fill(headerInput(), 'pending-before-create');
        clickable(labelled(t('管理环境套装')));
        assert(!!document.querySelector('#environment-name'), 'Environment manager mounted synchronously');
        equal(stored(), before, 'Header edit must still be pending when create is submitted');
        submitEnvironment('Development');
        assert(select<HTMLElement>('#root .popup-tools').inert, 'Pending environment mutation prevents further edits');
        await drain();
        await until(() => !document.querySelector('dialog[open]') && stored().environments?.length === 2, 'created environment saved');
        await editorsReady();
        developmentId = environmentId(stored());
        assert(developmentId !== DEFAULT_ENVIRONMENT, 'Create selects its new environment');
        equal([config(DEFAULT_ENVIRONMENT).rules[0].headers[0].value, config(developmentId).rules[0].headers[0].value, headerInput().value], ['pending-before-create', 'pending-before-create', 'pending-before-create'], 'Create captures the latest Header, including the preserved default');
        equal(config(DEFAULT_ENVIRONMENT), config(developmentId), 'Create copies all three modules and flags');
        equal(stored().blocks, before.blocks, 'Create preserves global blocks');
        assert(writes.filter(write => write.key === STATE_KEY).some(write => {
          const state = JSON.parse(write.value!) as AppState;
          return !state.environments && state.rules[0].headers[0].value === 'pending-before-create';
        }), 'Header save must commit before the create transaction');
      });

      await step('Environment dropdown focuses selection; arrows/Home/End/Escape leave storage unchanged', async () => {
        const before = snapshot(), trigger = envTrigger();
        equal(trigger.getAttribute('aria-label'), '当前环境', 'Environment accessible label');
        assert(trigger.tagName === 'BUTTON', 'Environment selector is a custom combobox button');
        trigger.focus(); key(trigger, 'ArrowDown');
        let menu = listbox(trigger);
        assert(document.activeElement === option('Development', menu), 'Selected environment receives focus');
        key(document.activeElement!, 'Home'); assert(document.activeElement === option(t('默认配置'), menu), 'Home reaches default');
        key(document.activeElement!, 'ArrowDown'); assert(document.activeElement === option('Development', menu), 'Down reaches Development');
        key(document.activeElement!, 'ArrowUp'); assert(document.activeElement === option(t('默认配置'), menu), 'Up reaches default');
        key(document.activeElement!, 'End'); assert(document.activeElement === option('Development', menu), 'End reaches final environment');
        key(document.activeElement!, 'Escape');
        assert(document.activeElement === trigger && !document.querySelector('.dropdown-menu'), 'Escape restores environment trigger focus');
        clickable(trigger); menu = listbox(trigger);
        clickable(option('Development', menu));
        await drain();
        noWrites(before, 'Navigation, dismissal and reselecting current environment must not write');
        equal(environmentId(stored()), developmentId, 'Navigation must not select a different environment');
      });

      await step('Header edits remain independent through default → Development → default round trips', async () => {
        fill(headerInput(), 'development-header'); await drain();
        await chooseEnvironment(t('默认配置'), DEFAULT_ENVIRONMENT);
        equal(headerInput().value, 'pending-before-create', 'Default preserves the captured Header');
        fill(headerInput(), 'default-edited'); await drain();
        await chooseEnvironment('Development', developmentId);
        equal(headerInput().value, 'development-header', 'Development restores its own edit');
        equal(config(DEFAULT_ENVIRONMENT).rules[0].headers[0].value, 'default-edited', 'Outgoing default edit was snapshotted');
        await chooseEnvironment(t('默认配置'), DEFAULT_ENVIRONMENT);
        equal(headerInput().value, 'default-edited', 'Default edit survives another round trip');
        await chooseEnvironment('Development', developmentId);
      });

      await step('Invalid Header draft blocks switching, stays mounted and persisted, then recovers after correction', async () => {
        const committed = stored(), input = headerKey();
        fill(input, 'invalid header key'); await drain();
        equal(stored(), committed, 'Invalid Header input must not change committed state');
        const draftKey = `devpocket-tools-quick-rows-draft-${developmentId}`;
        assert(memory.get(draftKey)?.includes('invalid header key'), 'Invalid draft is saved under its own environment key');
        const before = snapshot();
        clickable(envTrigger()); clickable(option(t('默认配置'), listbox(envTrigger()))); await drain();
        await until(() => !!document.querySelector('.environment-control [role="alert"]')?.textContent?.includes('未保存或无效'), 'switch blocked by draft validation');
        equal(environmentId(stored()), developmentId, 'Blocked switch keeps active identity');
        assert(headerKey() === input && input.value === 'invalid header key', 'Blocked switch keeps the actual editor and invalid input');
        noWrites(before, 'Rejected switch must not write, clear the draft or advance revision');
        await chooseTool('proxy'); await chooseTool('headers');
        equal(headerKey().value, 'invalid header key', 'Tool navigation also retains the draft');
        fill(headerKey(), 'x-fixture-lane'); await drain();
        assert(!memory.has(draftKey), 'Successful correction clears only the saved draft');
        await flushEnvironmentEditors();
        await chooseEnvironment(t('默认配置'), DEFAULT_ENVIRONMENT);
        await chooseEnvironment('Development', developmentId);
        equal(headerInput().value, 'development-header', 'Corrected environment can switch without losing its value');
      });

      await step('Proxy/Mock edits and all row/master switches autosave into the active environment', async () => {
        await chooseTool('proxy');
        fill(labelled<HTMLInputElement>(t('代理 {0} 目标', 1)), 'http://localhost:3000/development/*'); await drain();
        await editMock('development', 202);
        equal(stored().mocks![0].body, '{"environment":"development"}', 'Actual Mock detail editor saved body');
        equal(stored().mocks![0].status, 202, 'Actual Mock detail editor saved status');
        await setSwitch(labelled(t('{0} {1} 开关', t('接口 Mock'), 1)), false);
        await setSwitch(master('接口 Mock开关'), false);
        await chooseTool('proxy');
        await setSwitch(labelled(t('代理 {0} 开关', 1)), false);
        await setSwitch(master('资源代理开关'), false);
        await chooseTool('headers');
        await setSwitch(labelled(t('Header {0} 开关', 1)), false);
        await setSwitch(master('Header 开关'), false);
        developmentSnapshot = captureEnvironment(stored());
        equal([developmentSnapshot.enabled, developmentSnapshot.proxyEnabled, developmentSnapshot.mockEnabled], [false, false, false], 'All master switches persisted');
        equal(config(developmentId), developmentSnapshot, 'Autosave synchronizes current snapshot');
        checkEditors(developmentSnapshot);
        equal(config(DEFAULT_ENVIRONMENT).proxies![0].target, 'http://localhost:3000/default/*', 'Development proxy edit leaves default untouched');
        equal(config(DEFAULT_ENVIRONMENT).mocks![0].body, '{"environment":"default"}', 'Development Mock edit leaves default untouched');
      });

      await step('Default restores enabled rows/modules; its new proxy/Mock edits and global block edits persist', async () => {
        const originalDefault = config(DEFAULT_ENVIRONMENT);
        await chooseEnvironment(t('默认配置'), DEFAULT_ENVIRONMENT);
        checkEditors(originalDefault);
        await chooseTool('proxy');
        fill(labelled<HTMLInputElement>(t('代理 {0} 目标', 1)), 'http://localhost:3000/default-edited/*'); await drain();
        await editMock('default-edited', 203);
        defaultSnapshot = captureEnvironment(stored());
        await chooseTool('blocks');
        assert(select('.environment-control').hidden, 'Global blocks do not show an environment picker');
        fill(labelled<HTMLInputElement>(`${t('请求阻断')} 1 URL`), 'https://global-updated.example.test/*'); await drain();
        await setSwitch(master('请求阻断开关'), false);
        globalBlocks = { blocks: stored().blocks, blockEnabled: stored().blockEnabled };
        equal(captureEnvironment(stored()), defaultSnapshot, 'Global block edit does not change environment modules');
        await chooseTool('headers');
      });

      await step('Development restores disabled row/master states and edited proxy/Mock values; blocks remain global', async () => {
        await chooseEnvironment('Development', developmentId);
        equal(captureEnvironment(stored()), developmentSnapshot, 'Development snapshot restored completely');
        checkEditors(developmentSnapshot);
        equal(config(DEFAULT_ENVIRONMENT), defaultSnapshot, 'Updated default remains independent');
        equal({ blocks: stored().blocks, blockEnabled: stored().blockEnabled }, globalBlocks, 'Switch must not restore old global blocks');
        await chooseTool('mocks');
        clickable(labelled(t('{0} {1} 详细设置', t('接口 Mock'), 1)));
        await until(() => !!document.querySelector('dialog[open] textarea'), 'disabled Mock details opened');
        const body = labelled<HTMLTextAreaElement>(t('Mock 响应正文'));
        equal(body.value, '{"environment":"development"}', 'Disabled Mock body remains readable');
        assert(body.matches(':disabled'), 'Disabled Mock detail fields cannot be edited');
        await closeDialog(); await chooseTool('headers');
      });

      await step('Delete cancellation via Cancel, close and dialog cancel event never writes', async () => {
        reviewId = await create('Review');
        await chooseEnvironment('Development', developmentId);
        const before = snapshot();
        await openManager();
        for (const dismiss of ['cancel', 'close', 'dialog-cancel'] as const) {
          clickable(labelled(t('删除环境：{0}', 'Development')));
          await until(() => !!document.querySelector('dialog[open] .delete-confirm-body'), 'delete confirmation opened');
          const dialog = select<HTMLDialogElement>('dialog[open]');
          if (dismiss === 'cancel') clickable(select<HTMLButtonElement>('.modal-footer .secondary', dialog));
          else if (dismiss === 'close') clickable(labelled(t('关闭'), dialog));
          // Synthetic Escape has no native dialog default action. Exercise the
          // actual cancel event that native Escape delivers; CUA can test the key.
          else flushSync(() => dialog.dispatchEvent(new Event('cancel', { bubbles: false, cancelable: true })));
          await until(() => !!document.querySelector('dialog[open] #environment-name'), 'manager restored after cancellation');
          await drain();
          noWrites(before, `${dismiss} must leave all configuration and draft writes unchanged`);
        }
        await closeDialog();
        equal(environmentId(stored()), developmentId, 'Cancel retains the active environment');
      });

      await step('Confirmed active delete selects default, restores its tools and preserves another environment', async () => {
        const review = config(reviewId), before = stored();
        await openManager();
        clickable(labelled(t('删除环境：{0}', 'Development')));
        await until(() => !!document.querySelector('dialog[open] .delete-confirm-body'), 'delete confirmation opened');
        clickable(select<HTMLButtonElement>('dialog[open] .danger-button'));
        await drain();
        await until(() => environmentId(stored()) === DEFAULT_ENVIRONMENT && !stored().environments?.some(item => item.id === developmentId), 'active deletion saved');
        await editorsReady();
        await closeDialog();
        equal(stored().revision, before.revision + 1, 'Confirmed delete is one committed transaction');
        equal(captureEnvironment(stored()), defaultSnapshot, 'Active deletion restores all default modules');
        equal(config(reviewId), review, 'Unrelated environment survives deletion');
        equal(stored().environments!.map(item => item.id), [DEFAULT_ENVIRONMENT, reviewId], 'Only the confirmed environment is removed');
        equal({ blocks: stored().blocks, blockEnabled: stored().blockEnabled }, globalBlocks, 'Deletion preserves global blocks');
        checkEditors(defaultSnapshot);
      });

      await step('Remount restores active/default metadata, tool contents, language and default navigation without writes', async () => {
        const before = snapshot(), state = stored();
        await mount();
        equal(await readState(), state, 'State survives actual PopupTools unmount/remount');
        equal(environmentId(stored()), DEFAULT_ENVIRONMENT, 'Default remains active after remount');
        checkEditors(defaultSnapshot);
        equal(document.documentElement.lang, 'zh-CN', 'Language preference survives remount');
        equal([...document.querySelectorAll<HTMLButtonElement>('#root [data-tool-id]')].slice(0, 5).map(node => node.dataset.toolId), ['headers', 'proxy', 'json', 'url', 'qr'], 'Default first five survive remount');
        clickable(envTrigger());
        const menu = listbox(envTrigger());
        equal(option(t('默认配置'), menu).getAttribute('aria-selected'), 'true', 'Restored default is selected in custom listbox');
        assert(!!option('Review', menu), 'Other environment remains selectable');
        key(document.activeElement!, 'Escape'); await drain();
        noWrites(before, 'Remount and inspecting restored selection must not write');
      });
      setStatus('pass');
      setResult(`ALL ENVIRONMENT CHECKS PASSED (${passed.length}/12)\n${passed.join('\n')}\nMemory writes: ${writes.length}; revision: ${stored().revision}`);
    } catch (error) {
      setStatus('fail');
      setResult(`FAIL ${passed.length + 1}/12: ${current}\n${(error as Error).message}\n${passed.join('\n')}\nMemory writes: ${writes.length}; active: ${environmentId(stored())}; revision: ${stored().revision}`);
    }
  }
  return <section style={{ padding: 8, fontSize: 12 }}>
    <button type="button" id="run-environment-regression" disabled={status === 'running'} onClick={() => { void run(); }}>Run environment regression</button>
    <p style={{ margin: '6px 0' }}>Actual PopupTools · isolated memory storage · no native MV3 network verification</p>
    <pre id="environment-regression-result" role="status" aria-live="polite" data-status={status} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 160, overflow: 'auto', margin: 0 }}>{result}</pre>
  </section>;
}

await mount(true);
createRoot(select('#controls')).render(<Controls />);
