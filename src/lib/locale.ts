export type Language = 'zh-CN' | 'en';
export type LanguagePreference = Language | 'auto';
export function browserLanguage(languages: readonly string[]): Language {
  // Use the browser's primary language. Unsupported languages fall back to English.
  return /^zh(?:-|_|$)/i.test(languages[0] ?? '') ? 'zh-CN' : 'en';
}
export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  return value === 'zh-CN' || value === 'en' ? value : 'auto';
}
export function interpolate(template: string, values: readonly unknown[]): string {
  return template.replace(/\{(\d+)\}/g, (match, index: string) => Number(index) < values.length ? String(values[Number(index)]) : match);
}
export function createTranslator(messages: Record<string, string>) {
  // Existing validation messages arrive from the background as complete strings.
  // Match their entire template, never replace fragments of user-entered content.
  const patterns = Object.entries(messages).filter(([key]) => /\{\d+\}/.test(key)).map(([key, value]) => {
    const slots: number[] = [];
    const parts = key.split(/(\{\d+\})/g).map(part => {
      if (/^\{\d+\}$/.test(part)) { slots.push(Number(part.slice(1, -1))); return '([\\s\\S]*?)'; }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    });
    return { pattern: new RegExp(`^${parts.join('')}$`), slots, value };
  });
  return (language: Language, key: string, ...values: unknown[]): string => {
    if (language === 'zh-CN') return interpolate(key, values);
    if (Object.hasOwn(messages, key)) return interpolate(messages[key], values);
    if (!values.length && /[\u3400-\u9fff]/.test(key)) {
      for (const { pattern, slots, value } of patterns) {
        const match = pattern.exec(key);
        if (match) { const args: string[] = []; slots.forEach((slot, index) => { args[slot] = match[index + 1]; }); return interpolate(value, args); }
      }
    }
    return interpolate(key, values);
  };
}
