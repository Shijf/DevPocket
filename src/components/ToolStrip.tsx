import { t } from '../lib/i18n';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { tools, type ToolId } from '../tools/registry';
import type { useToolOrder } from '../lib/useToolOrder';

const labels: Partial<Record<ToolId, string>> = { headers: '请求头', json: 'JSON', url: 'URL' };
interface Gesture {
  id: ToolId; pointerId: number; startX: number; x: number; scrollLeft: number;
  phase: 'pending' | 'scroll' | 'sort'; order: ToolId[]; index: number;
}
interface Drop { id: ToolId; before?: ToolId; index: number }

export function ToolStrip({ current, select, ordering }: {
  current: ToolId; select: (id: ToolId) => void; ordering: ReturnType<typeof useToolOrder>;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | undefined>(undefined);
  const hold = useRef<number | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);
  const suppressClick = useRef(false);
  const reveal = useRef<ToolId | undefined>(undefined);
  const [drop, setDrop] = useState<Drop>();
  const [scrolling, setScrolling] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  function show(id: ToolId) { strip.current?.querySelector<HTMLButtonElement>(`[data-tool-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  useEffect(() => { show(current); }, [current]);
  useEffect(() => { if (reveal.current) { show(reveal.current); reveal.current = undefined; } }, [ordering.order]);
  function stopTimers() { window.clearTimeout(hold.current); if (frame.current !== undefined) cancelAnimationFrame(frame.current); }
  function cancel() {
    stopTimers();
    const active = gesture.current; gesture.current = undefined;
    if (active && strip.current?.hasPointerCapture(active.pointerId)) strip.current.releasePointerCapture(active.pointerId);
    setDrop(undefined); setScrolling(false);
  }
  useEffect(() => {
    const node = strip.current!;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      if (gesture.current?.phase === 'sort') { event.preventDefault(); return; }
      const before = node.scrollLeft;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      node.scrollLeft += delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientWidth : 1);
      if (node.scrollLeft !== before) { window.clearTimeout(hold.current); event.preventDefault(); }
    };
    node.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('blur', cancel);
    return () => { stopTimers(); node.removeEventListener('wheel', wheel); window.removeEventListener('blur', cancel); };
  }, []);
  function updateDrop(active: Gesture) {
    const node = strip.current!;
    const bounds = node.getBoundingClientRect();
    const x = Math.max(bounds.left, Math.min(bounds.right, active.x));
    const peers = [...node.querySelectorAll<HTMLButtonElement>('[data-tool-id]')].filter(button => button.dataset.toolId !== active.id);
    active.index = peers.filter(button => { const rect = button.getBoundingClientRect(); return x > rect.left + rect.width / 2; }).length;
    const next = { id: active.id, index: active.index, before: peers[active.index]?.dataset.toolId as ToolId | undefined };
    setDrop(previous => previous?.id === next.id && previous.index === next.index ? previous : next);
  }
  function edgeScroll() {
    const active = gesture.current, node = strip.current;
    if (!active || active.phase !== 'sort' || !node) return;
    const bounds = node.getBoundingClientRect();
    const delta = active.x < bounds.left + 28 ? -8 : active.x > bounds.right - 28 ? 8 : 0;
    if (delta) { node.scrollLeft += delta; updateDrop(active); }
    frame.current = requestAnimationFrame(edgeScroll);
  }
  function start(event: ReactPointerEvent<HTMLButtonElement>, id: ToolId) {
    if (event.button !== 0 || !event.isPrimary) return;
    cancel(); suppressClick.current = false;
    const active: Gesture = { id, pointerId: event.pointerId, startX: event.clientX, x: event.clientX, scrollLeft: strip.current!.scrollLeft, phase: 'pending', order: [...ordering.order], index: ordering.order.indexOf(id) };
    gesture.current = active;
    hold.current = window.setTimeout(() => {
      if (gesture.current !== active || !ordering.loaded) return;
      active.phase = 'sort'; suppressClick.current = true;
      strip.current!.setPointerCapture(active.pointerId);
      updateDrop(active); setAnnouncement('已进入排序，拖到目标位置后松手；Esc 取消。'); edgeScroll();
    }, 450);
  }
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    active.x = event.clientX;
    if (active.phase === 'pending' && Math.abs(active.x - active.startX) > 6) {
      window.clearTimeout(hold.current); active.phase = 'scroll'; suppressClick.current = true;
      event.currentTarget.setPointerCapture(active.pointerId); setScrolling(true);
    }
    if (active.phase === 'scroll') event.currentTarget.scrollLeft = active.scrollLeft - (active.x - active.startX);
    if (active.phase === 'sort') updateDrop(active);
  }
  function finish(event: ReactPointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.phase === 'sort') { active.x = event.clientX; updateDrop(active); }
    if (active.phase === 'sort' && active.order.indexOf(active.id) !== active.index) {
      reveal.current = active.id; ordering.move(active.id, active.index);
      setAnnouncement(`工具已移至第 ${active.index + 1} 位，正在自动保存。`);
    }
    cancel();
  }
  return <>
    <nav className={`quick-tool-tabs ${drop ? 'sorting-tools' : ''}`} aria-label={t("工具切换")}>
      <div ref={strip} className={`quick-tool-scroll ${scrolling ? 'dragging' : ''}`} aria-label={t("横向工具列表")}
        onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}
        onLostPointerCapture={event => { if (event.target === event.currentTarget && gesture.current) cancel(); }}
        onPointerLeave={() => { if (gesture.current?.phase === 'pending') cancel(); }}
        onClickCapture={event => { if (suppressClick.current && event.detail !== 0) { event.preventDefault(); event.stopPropagation(); } }}
        onKeyDown={event => {
          if (event.key === 'Escape' && gesture.current) { event.preventDefault(); cancel(); setAnnouncement('已取消排序。'); return; }
          if (event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          const id = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-tool-id]')?.dataset.toolId as ToolId | undefined;
          if (!id) return;
          event.preventDefault();
          const index = ordering.order.indexOf(id);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? ordering.order.length - 1 : Math.max(0, Math.min(ordering.order.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
          if (event.altKey) { reveal.current = id; ordering.move(id, next); setAnnouncement(`工具已移至第 ${next + 1} 位，正在自动保存。`); }
          else { const target = ordering.order[next]; select(target); strip.current?.querySelector<HTMLButtonElement>(`[data-tool-id="${target}"]`)?.focus(); }
        }}>
        {ordering.order.map(id => {
          const item = tools.find(item => item.id === id)!;
          return <button key={id} type="button" data-tool-id={id} aria-label={t(labels[id] ?? item.name)} title={t("{0} · 左右滑动；按住拖动排序；Alt + ← / → 调整顺序", t(item.name))} aria-pressed={current === id} tabIndex={current === id ? 0 : -1}
            className={`${current === id ? 'selected' : ''} ${drop?.id === id ? 'tool-sort-source' : ''} ${drop?.before === id ? 'tool-drop-before' : ''} ${drop && !drop.before && id === ordering.order.at(-1) ? 'tool-drop-after' : ''}`}
            onPointerDown={event => start(event, id)} onClick={() => select(id)} onContextMenu={event => { if (gesture.current) event.preventDefault(); }}><item.icon size={13} /><span>{t(labels[id] ?? item.name)}</span></button>;
        })}
      </div>
      <span className="tool-strip-announcement" role="status">{t(announcement)}</span>
    </nav>
    {ordering.error && <div className="more-sort-error" role="alert"><span>{t(ordering.error)}</span><button className="text-button" onClick={ordering.retry}>{t("重试排序存储")}</button></div>}
  </>;
}
