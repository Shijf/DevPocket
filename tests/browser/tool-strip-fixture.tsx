import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ToolStrip } from '../../src/components/ToolStrip';
import { moveTool } from '../../src/lib/toolOrder';
import { tools, type ToolId } from '../../src/tools/registry';
import '../../src/styles.css';
import '../../src/quick-popup.css';

const defaults = tools.map(tool => tool.id);
const writes: ToolId[][] = [];
const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
function App() {
  const [order, setOrder] = useState<ToolId[]>(defaults), [current, select] = useState<ToolId>('headers');
  const [result, setResult] = useState('Ready'), [running, setRunning] = useState(false);
  const ordering = { order, loaded: true, error: '', reset: () => setOrder(defaults), retry: () => undefined,
    move(id: ToolId, index: number) { const next = moveTool(order, id, index) as ToolId[]; writes.push(next); setOrder(next); },
  };
  async function run() {
    setRunning(true); setResult('Running'); writes.length = 0;
    const passed: string[] = [];
    const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); passed.push(message); };
    const strip = document.querySelector<HTMLDivElement>('.quick-tool-scroll')!;
    const button = (id: ToolId) => strip.querySelector<HTMLButtonElement>(`[data-tool-id="${id}"]`)!;
    const orderNow = () => [...strip.querySelectorAll<HTMLButtonElement>('[data-tool-id]')].map(node => node.dataset.toolId);
    const x = (id: ToolId) => { const bounds = button(id).getBoundingClientRect(); return bounds.left + bounds.width / 2; };
    // Synthetic PointerEvents cannot acquire native pointer capture. Stub only
    // this fixture element; production capture is also exercised by native UI.
    const native = { set: strip.setPointerCapture, has: strip.hasPointerCapture, release: strip.releasePointerCapture };
    let captured = false;
    strip.setPointerCapture = () => { captured = true; };
    strip.hasPointerCapture = () => captured;
    strip.releasePointerCapture = () => { captured = false; };
    const pointer = (target: Element, type: string, clientX: number, pointerType = 'mouse') => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, isPrimary: true, pointerType, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX, clientY: 24 }));
    try {
      setOrder(defaults); select('headers'); await wait(); strip.scrollLeft = 0;
      check(orderNow().length === tools.length, 'all tools are in the horizontal strip');
      pointer(button('json'), 'pointerdown', x('json'));
      pointer(strip, 'pointermove', x('json') - 100); pointer(strip, 'pointerup', x('json') - 100); await wait();
      check(strip.scrollLeft > 0 && writes.length === 0, 'short drag scrolls without saving order');
      strip.scrollLeft = 0;
      pointer(button('proxy'), 'pointerdown', x('proxy')); await wait(500);
      check(!!document.querySelector('.sorting-tools'), 'holding enters sort mode');
      const firstX = button('headers').getBoundingClientRect().left + 3;
      pointer(strip, 'pointermove', firstX); await wait();
      check(writes.length === 0 && !!strip.querySelector('.tool-drop-before'), 'drop preview does not write before release');
      pointer(strip, 'pointerup', firstX); await wait();
      check(orderNow()[0] === 'proxy' && writes.length === 1, 'mouse release commits the new order once');
      button('proxy').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); await wait();
      check(button('headers').getAttribute('aria-pressed') === 'true', 'drag does not switch the selected editor');
      button('proxy').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true })); await wait();
      check(orderNow().join() === defaults.join(), 'Alt+arrow restores order without changing selection');
      const count = writes.length;
      pointer(button('json'), 'pointerdown', x('json')); await wait(500); pointer(strip, 'pointercancel', x('json')); await wait();
      check(writes.length === count && !document.querySelector('.sorting-tools'), 'pointer cancellation does not save');
      pointer(button('json'), 'pointerdown', x('json')); await wait(500);
      button('json').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await wait();
      check(writes.length === count && !document.querySelector('.sorting-tools'), 'Escape cancels sorting without saving');
      pointer(button('proxy'), 'pointerdown', x('proxy'), 'touch'); await wait(500);
      pointer(strip, 'pointermove', firstX, 'touch'); pointer(strip, 'pointerup', firstX, 'touch'); await wait();
      check(orderNow()[0] === 'proxy' && writes.length === count + 1, 'touch hold and drop commits order');
      strip.scrollLeft = 0;
      pointer(button('headers'), 'pointerdown', x('headers')); await wait(500);
      pointer(strip, 'pointermove', strip.getBoundingClientRect().right - 2); await wait(100);
      check(strip.scrollLeft > 0, 'dragging at the edge scrolls to offscreen tools');
      pointer(strip, 'pointercancel', 400); await wait();
      strip.scrollLeft = 0;
      strip.dispatchEvent(new WheelEvent('wheel', { deltaY: 130, bubbles: true, cancelable: true }));
      check(strip.scrollLeft > 0, 'vertical mouse wheel scrolls the strip horizontally');
      button('headers').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })); await wait();
      check(button('page').getAttribute('aria-pressed') === 'true', 'End reaches the final tool');
      check(strip.scrollWidth > strip.clientWidth && strip.parentElement!.scrollWidth <= strip.parentElement!.clientWidth + 2, 'scrolling stays inside the 520px navigation');
      setResult(passed.map(message => `PASS ${message}`).join('\n') + '\nALL TOOL STRIP CHECKS PASSED');
    } catch (error) { setResult(passed.map(message => `PASS ${message}`).join('\n') + '\nFAIL ' + (error as Error).message); }
    finally { strip.setPointerCapture = native.set; strip.hasPointerCapture = native.has; strip.releasePointerCapture = native.release; setRunning(false); }
  }
  return <><div className="popup-tools" style={{ width: 520 }}><ToolStrip current={current} select={select} ordering={ordering} /></div><button onClick={() => void run()} disabled={running}>运行顶部工具回归</button><pre style={{ whiteSpace: 'pre-wrap' }} role="status">{result}</pre></>;
}
createRoot(document.getElementById('root')!).render(<App />);
