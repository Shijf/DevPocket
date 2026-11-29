import { QrTool } from './QrTool';
import { useEnvironments } from './lib/useEnvironments';
import { EnvironmentPicker } from './components/EnvironmentPicker';
import { LanguagePicker } from './components/LanguagePicker';
import { t } from './lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { Github, Sparkle, Wrench, X } from 'lucide-react';
import { QuickPopup } from './QuickPopup';
import { ProxyPopup } from './ProxyPopup';
import { JsonTool } from './JsonTool';
import { UrlTool } from './UrlTool';
import { ExtraUtilityTool } from './ExtraUtilityTools';
import { NetworkDebugPopup } from './NetworkDebugPopup';
import { SiteStorageTool } from './SiteStorageTool';
import { ProductivityTool } from './ProductivityTools';
import { RequestTool } from './RequestTool';
import { PageTool } from './PageTools';
import { ToolStrip } from './components/ToolStrip';
import { useToolOrder } from './lib/useToolOrder';
import { type ToolId } from './tools/registry';
import { isExtension } from './lib/storage';
import { flushPendingWrites } from './lib/pendingWrites';
import manifest from '../public/manifest.json';
import './quick-popup.css';

export function PopupTools() {
  const [tool, setTool] = useState<ToolId>('headers');
  const ordering = useToolOrder();
  const environments = useEnvironments();
  const selectionStarted = useRef(false);
  useEffect(() => {
    if (ordering.loaded && !selectionStarted.current) { selectionStarted.current = true; setTool(ordering.order[0] ?? 'headers'); }
  }, [ordering.loaded, ordering.order]);
  function selectTool(id: ToolId) { selectionStarted.current = true; setTool(id); }
  const [closing, setClosing] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [closeError, setCloseError] = useState('');
  const version = isExtension ? chrome.runtime.getManifest().version : manifest.version;
  async function close() {
    if (closing) return;
    setClosing(true); setCloseError('');
    try {
      await flushPendingWrites();
      if (isExtension) window.close();
      else setDismissed(true);
    } catch { setCloseError('保存尚未完成，请重试关闭。'); }
    finally { setClosing(false); }
  }
  // Keep save queues alive when switching tools; only the selected UI is visible.
  return <div className={`popup-tools ${!isExtension ? 'web-preview' : ''} ${dismissed ? 'preview-dismissed' : ''}`} inert={closing || environments.busy}>
    {dismissed && <div className="popup-closed"><p>{t("Popup 预览已关闭")}</p><button type="button" className="button secondary" onClick={() => setDismissed(false)}>{t("重新打开")}</button></div>}
    <div className="popup-content" hidden={dismissed}>
    <header className="popup-brand-heading">
      <div className="popup-brand-title">
        <span className="popup-brand-icon" aria-hidden="true"><Wrench size={19} /></span>
        <div className="popup-brand-copy"><strong>DevPocket</strong><div className="popup-brand-meta"><span className="popup-version">v{version}</span><a className="popup-github" href="https://github.com/Shijf/DevPocket" target="_blank" rel="noopener noreferrer" title="GitHub · Shijf/DevPocket" aria-label={t("GitHub 项目：Shijf/DevPocket（在新标签页打开）")}><Github size={12} aria-hidden="true" /></a></div></div>
        <Sparkle className="popup-brand-sparkle" size={12} aria-hidden="true" />
      </div>
      <Sparkle className="popup-heading-star" size={9} aria-hidden="true" />
      <div className="popup-brand-actions">
        <LanguagePicker />
        <button type="button" className="icon-button" aria-label={t("关闭工具箱")} title={t("关闭工具箱")} disabled={closing} onClick={() => { void close(); }}><X size={17} /></button>
      </div>
    </header>
    {closeError && <p className="quick-error" role="alert">{t(closeError)}</p>}
    <ToolStrip current={tool} select={selectTool} ordering={ordering} />
    <EnvironmentPicker controller={environments} visible={['headers', 'proxy', 'mocks'].includes(tool)} />
    <div hidden={tool !== 'headers'}>{environments.loaded && <QuickPopup key={environments.activeId} environment={environments.activeId} />}</div>
    <div hidden={tool !== 'proxy'}>{environments.loaded && <ProxyPopup key={environments.activeId} environment={environments.activeId} />}</div>
    <div hidden={tool !== 'json'}><JsonTool /></div>
    <div hidden={tool !== 'url'}><UrlTool /></div>
    {(['timestamp', 'jwt', 'codec'] as const).map(kind => <div key={kind} hidden={tool !== kind}><ExtraUtilityTool kind={kind} /></div>)}
    <div hidden={tool !== 'blocks'}><NetworkDebugPopup kind="blocks" /></div>
    <div hidden={tool !== 'mocks'}>{environments.loaded && <NetworkDebugPopup key={environments.activeId} kind="mocks" environment={environments.activeId} />}</div>
    <div hidden={tool !== 'storage'}><SiteStorageTool /></div>
    {(['regex', 'diff', 'color', 'hash'] as const).map(kind => <div key={kind} hidden={tool !== kind}><ProductivityTool kind={kind} /></div>)}
    <div hidden={tool !== 'request'}><RequestTool /></div>
    <div hidden={tool !== 'qr'}><QrTool /></div>
    {(['cache', 'page'] as const).map(kind => <div key={kind} hidden={tool !== kind}><PageTool kind={kind} /></div>)}
    </div>
  </div>;
}
