import { useSyncExternalStore } from 'react';
import en from '../locales/en.json';
import { browserLanguage, createTranslator, normalizeLanguagePreference, type Language, type LanguagePreference } from './locale';
import { createDraftWriter } from './draftWriter';
import { registerPendingWrites } from './pendingWrites';

const extension = typeof chrome !== 'undefined' && !!chrome.runtime?.id && location.protocol === 'chrome-extension:';
const key = 'devpocket-language';
const previewKey = `preview-${key}`;
let preference: LanguagePreference = 'auto';
let error = '';
let revision = 0;
let savingRevision = 0;
const listeners = new Set<() => void>();
const writer = createDraftWriter();
const stopWrites = typeof window !== 'undefined' ? registerPendingWrites(writer.flush) : () => undefined;
function browserLanguages() { return typeof navigator === 'undefined' ? ['en'] : navigator.languages?.length ? navigator.languages : [navigator.language]; }
export function language(): Language { return preference === 'auto' ? browserLanguage(browserLanguages()) : preference; }
const translate = createTranslator(en);
export function t(key: string, ...values: unknown[]): string { return translate(language(), key, ...values); }
function emit() { revision++; document.documentElement.lang = language(); document.title = t('DevPocket · 开发工具箱'); listeners.forEach(listener => listener()); }
export async function initializeLanguage() {
  try { preference = normalizeLanguagePreference(extension ? (await chrome.storage.local.get(key))[key] : localStorage.getItem(previewKey)); }
  catch { error = '语言偏好读取失败，可重新选择语言。'; }
  emit();
}
export async function setLanguage(next: LanguagePreference) {
  preference = next; error = ''; emit();
  const value = next, edit = ++savingRevision;
  try { await writer.save(async () => { if (extension) await chrome.storage.local.set({ [key]: value }); else localStorage.setItem(previewKey, value); }); }
  catch { if (edit === savingRevision) { error = '语言偏好保存失败，请重试。'; emit(); } }
}
const onBrowserLanguage = () => { if (preference === 'auto') emit(); };
if (typeof window !== 'undefined') window.addEventListener('languagechange', onBrowserLanguage);
if (import.meta.hot) import.meta.hot.dispose(() => { stopWrites(); window.removeEventListener('languagechange', onBrowserLanguage); });
export function useLanguage() {
  useSyncExternalStore(callback => { listeners.add(callback); return () => { listeners.delete(callback); }; }, () => revision);
  return { preference, language: language(), error, setLanguage };
}
