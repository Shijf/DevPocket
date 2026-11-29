import { t } from '../lib/i18n';
import { useLayoutEffect, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';

/** Keep single-line rows compact; an overflow affordance remains visible for long text. */
export function HeaderField({ label, value, placeholder, disabled, onChange, onExpand }: {
  label: string; value: string; placeholder: string; disabled: boolean;
  onChange: (value: string) => void; onExpand: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const input = ref.current!;
    const measure = () => setOverflow(input.scrollWidth > input.clientWidth);
    measure();
    const observer = new ResizeObserver(measure); observer.observe(input);
    return () => observer.disconnect();
  }, [value]);
  return <div className={`header-input-wrap ${overflow ? 'has-overflow' : ''}`}>
    <input ref={ref} className="mono" aria-label={label} title={value || undefined} placeholder={placeholder} spellCheck={false} autoComplete="off" disabled={disabled} value={value} onChange={e => onChange(e.target.value)} />
    <button type="button" className="header-expand" aria-label={t("完整查看 {0}", label)} title={t("展开查看与编辑")} onClick={onExpand}><Maximize2 size={11} /></button>
  </div>;
}
