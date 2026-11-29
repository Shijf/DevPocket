import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './dropdown-select.css';

type Option = { value: string; label: string };
export function DropdownSelect({ label, value, options, onChange, disabled = false, icon, iconOnly = false, align = 'left', id }: {
  label: string; value: string; options: Option[]; onChange: (value: string) => void;
  disabled?: boolean; icon?: ReactNode; iconOnly?: boolean; align?: 'left' | 'right'; id?: string;
}) {
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 176, maxHeight: 240 });
  const focusIndex = useRef(0), search = useRef({ text: '', time: 0 });
  const selected = Math.max(0, options.findIndex(option => option.value === value));
  function close(restore = false) { setOpen(false); if (restore) trigger.current?.focus(); }
  function focus(index: number) {
    const nodes = menu.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
    if (!nodes?.length) return;
    focusIndex.current = (index + nodes.length) % nodes.length;
    nodes[focusIndex.current].focus(); nodes[focusIndex.current].scrollIntoView({ block: 'nearest' });
  }
  useLayoutEffect(() => {
    if (!open) return;
    const positionMenu = () => {
    const bounds = trigger.current!.getBoundingClientRect();
    const width = Math.min(240, Math.max(176, iconOnly ? 176 : bounds.width));
    const height = Math.min(240, options.length * 32 + 12);
    const below = window.innerHeight - bounds.bottom - 12;
    const above = bounds.top - 12;
    const up = below < height && above > below;
    const maxHeight = Math.max(48, Math.min(240, up ? above : below));
    setPosition({ left: Math.max(6, Math.min(align === 'right' ? bounds.right - width : bounds.left, window.innerWidth - width - 6)), top: up ? Math.max(6, bounds.top - Math.min(height, maxHeight) - 4) : bounds.bottom + 4, width, maxHeight });
    };
    positionMenu();
    focus(focusIndex.current);
    window.addEventListener('resize', positionMenu);
    return () => window.removeEventListener('resize', positionMenu);
  }, [open, align, iconOnly, options.length]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!trigger.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  function show(index = selected) { focusIndex.current = index; search.current = { text: '', time: 0 }; setOpen(true); }
  return <>
    <button ref={trigger} id={id} type="button" className={`dropdown-trigger ${iconOnly ? 'icon-only' : ''} ${open ? 'is-open' : ''}`} disabled={disabled}
      role="combobox" aria-label={label} aria-expanded={open} aria-controls={open ? menuId : undefined} aria-haspopup="listbox"
      onClick={() => open ? close() : show()}
      onKeyDown={event => {
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault(); show(event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : selected);
        } else if (event.key === 'Escape' && open) { event.preventDefault(); close(true); }
      }}>
      {icon}{!iconOnly && <><span className="dropdown-value">{options.find(option => option.value === value)?.label ?? label}</span><ChevronDown size={12} aria-hidden="true" /></>}
    </button>
    {open && createPortal(<div ref={menu} id={menuId} role="listbox" aria-label={label} className="dropdown-menu" style={position}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node) && event.relatedTarget !== trigger.current) close(); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
        else if (event.key === 'Tab') { close(true); }
        else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault(); focus(event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : focusIndex.current + (event.key === 'ArrowDown' ? 1 : -1));
        } else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const now = Date.now(); search.current.text = (now - search.current.time < 600 ? search.current.text : '') + event.key.toLowerCase(); search.current.time = now;
          const index = options.findIndex(option => option.label.toLowerCase().startsWith(search.current.text));
          if (index >= 0) { event.preventDefault(); focus(index); }
        }
      }}>
      {options.map((option, index) => <button key={option.value} type="button" role="option" tabIndex={-1} aria-selected={option.value === value}
        className="dropdown-option" onFocus={() => { focusIndex.current = index; }} onClick={() => { close(true); if (option.value !== value) onChange(option.value); }}>
        <span>{option.label}</span>{option.value === value && <Check size={13} aria-hidden="true" />}
      </button>)}
    </div>, document.body)}
  </>;
}
