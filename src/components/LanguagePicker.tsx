import { DropdownSelect } from './DropdownSelect';
import { Languages } from 'lucide-react';
import { t, useLanguage } from '../lib/i18n';
import type { LanguagePreference } from '../lib/locale';

export function LanguagePicker() {
  const { preference, error, setLanguage } = useLanguage();
  return <div className="language-picker">
    <DropdownSelect label="Language / 语言" value={preference} icon={<Languages size={16} aria-hidden="true" />} iconOnly align="right"
      options={[{ value: 'auto', label: 'Auto (Browser)' }, { value: 'zh-CN', label: '简体中文' }, { value: 'en', label: 'English' }]}
      onChange={value => { void setLanguage(value as LanguagePreference); }} />
    {error && <div className="language-error" role="alert">{t(error)}<button type="button" className="text-button" onClick={() => { void setLanguage(preference); }}>{t('重试')}</button></div>}
  </div>;
}
