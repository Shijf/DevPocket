import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Maximize2 } from 'lucide-react';
import { t } from '../lib/i18n';

/** Display truncation never changes the underlying value or the autosave payload. */
export function HeaderValueField({ label, value, placeholder, disabled, onChange, onExpand }: {
  label: string; value: string; placeholder: string; disabled: boolean;
  onChange: (value: string) => void; onExpand: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null), measure = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(false), [expanded, setExpanded] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  useLayoutEffect(() => {
    const field = input.current!, text = measure.current!;
    const resize = () => {
      const tooLong = text.scrollWidth > field.clientWidth - 52 || /[\r\n]/.test(value);
      setOverflow(tooLong);
      if (tooLong && document.activeElement === field && !expanded) setExpanded(true);
      field.style.height = '28px';
      if (expanded) field.style.height = `${Math.min(68, Math.max(48, field.scrollHeight))}px`;
    };
    resize();
    const observer = new ResizeObserver(resize); observer.observe(field.parentElement!);
    return () => observer.disconnect();
  }, [value, expanded]);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopyStatus('已复制'); }
    catch { setCopyStatus('复制失败，请选中文本后手动复制。'); }
  }
  return <div className={`header-value-wrap ${overflow ? 'has-overflow' : ''} ${expanded ? 'is-expanded' : ''}`}>
    <span ref={measure} className="header-value-measure mono" aria-hidden="true">{value}</span>
    <textarea ref={input} id={id} className={`mono ${overflow && !expanded ? 'value-truncated' : ''}`} aria-label={label}
      title={value || undefined} placeholder={placeholder} rows={1} wrap="soft" spellCheck={false} autoComplete="off"
      readOnly={disabled} value={value} onFocus={() => { if (overflow) setExpanded(true); }}
      onClick={() => { if (overflow) setExpanded(true); }}
      onKeyDown={event => {
        if (!event.nativeEvent.isComposing && (event.key === 'Enter' || event.key === 'Escape')) {
          event.preventDefault(); setExpanded(false); input.current?.blur();
        }
      }}
      onChange={event => { if (!disabled) { setCopyStatus(''); onChange(event.target.value); } }} />
    {overflow && !expanded && <span className="header-value-preview mono" aria-hidden="true"><span>{value.slice(0, -10)}</span><span>{value.slice(-10)}</span></span>}
    <div className="header-value-actions">
      {overflow && <button type="button" aria-label={expanded ? t('收起 {0}', label) : t('展开 {0}', label)} aria-expanded={expanded} aria-controls={id}
        title={expanded ? t('收起') : t('展开查看与编辑')} onClick={() => setExpanded(current => !current)}>{expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>}
      <button type="button" aria-label={t('完整查看 {0}', label)} title={t('展开查看与编辑')} onClick={onExpand}><Maximize2 size={11} /></button>
      <button type="button" className="header-value-copy" aria-label={t('复制 {0}', label)} title={t('复制值')} onClick={() => { void copy(); }}>{copyStatus === '已复制' ? <Check size={12} /> : <Copy size={12} />}</button>
    </div>
    <span className="sr-only" role="status">{t(copyStatus)}</span>
    {copyStatus && copyStatus !== '已复制' && <span className="header-value-copy-error" role="alert">{t(copyStatus)}</span>}
  </div>;
}
