// Visual fixture uses tab-only data; never changes the user's preview settings.
import { createRoot } from 'react-dom/client';
import type { AppState } from '../../src/lib/model';
import '../../src/styles.css';
import '../../src/quick-popup.css';
const values = [
  ['x-swimlane', 'feature-payment-reconciliation-gray-release-20261203-b720f918', false],
  ['x-swimlane', 'feature-payment-reconciliation-gray-release-20261203-a83f29c1', true],
  ['x-env', 'staging', true], ['x-debug', 'true', true], ['x-client', 'web-preview', false],
] as const;
const state: AppState = { version: 1, revision: 0, enabled: true, rules: values.map(([name, value, enabled], index) => ({
  id: `value-preview-${index}`, name, description: '', enabled, patterns: ['https://example.com/*'], methods: [], scope: 'all', updatedAt: 0,
  headers: [{ id: `value-entry-${index}`, name, value, operation: 'set' }],
})) };
const memory = new Map([['devpocket-tools-preview-v1', JSON.stringify(state)], ['preview-devpocket-language', 'zh-CN']]);
Storage.prototype.getItem = function (key: string) { return memory.get(key) ?? null; };
Storage.prototype.setItem = function (key: string, value: string) { memory.set(key, value); };
Storage.prototype.removeItem = function (key: string) { memory.delete(key); };
const { initializeLanguage, useLanguage } = await import('../../src/lib/i18n');
await initializeLanguage();
const { PopupTools } = await import('../../src/PopupTools');
function App() { useLanguage(); return <PopupTools />; }
createRoot(document.getElementById('root')!).render(<App />);
