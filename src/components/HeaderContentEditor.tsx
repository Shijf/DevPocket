import { t } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { Modal } from './Modal';
import type { QuickRow } from '../lib/quick';

export function HeaderContentEditor({ row, field, editable, status, error, onChange, onClose }: {
  row: QuickRow; field: 'name' | 'value'; editable: boolean; status: string; error: string;
  onChange: (changes: Partial<QuickRow>) => void; onClose: () => void;
}) {
  const nameRef = useRef<HTMLTextAreaElement>(null), valueRef = useRef<HTMLTextAreaElement>(null);
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => { (field === 'name' ? nameRef : valueRef).current?.focus(); }, [field]);
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setCopyStatus('已复制'); }
    catch { setCopyStatus('复制失败，请选中文本后手动复制。'); }
  }
  return <Modal title={t("Header 完整内容")} onClose={onClose}>
    <div className="header-content-editor">
      <p className="field-hint">{editable ? t("自动换行仅用于显示，修改后自动保存。") : t("当前为只读，可选择和复制完整内容。")}</p>
      {(['name', 'value'] as const).map(key => <div className="header-content-field" key={key}>
        <div className="header-content-label"><label htmlFor={`header-full-${key}`}>{key === 'name' ? t("键名") : t("值")}</label><span>{row[key].length} {t("字符")}</span><button type="button" className="icon-button" title={key === 'name' ? t("复制键名") : t("复制值")} aria-label={key === 'name' ? t("复制键名") : t("复制值")} onClick={() => { void copy(row[key]); }}><Copy size={14} /></button></div>
        <textarea id={`header-full-${key}`} ref={key === 'name' ? nameRef : valueRef} className="mono" rows={key === 'name' ? 3 : 7} wrap="soft" spellCheck={false} autoComplete="off" readOnly={!editable || (key === 'value' && row.operation === 'remove')} value={row[key]} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} onChange={e => { setCopyStatus(''); onChange({ [key]: e.target.value }); }} />
      </div>)}
      {row.operation === 'remove' && <p className="field-hint">{t("删除请求头操作无需填写值。")}</p>}
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      <div className="header-content-status" role="status">{t(copyStatus || status || t("修改后自动保存"))}</div>
    </div>
  </Modal>;
}
