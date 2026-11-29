import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eraser, Globe, QrCode, RotateCw } from 'lucide-react';
import { ConfirmDelete } from './components/ConfirmDelete';
import { ToolToolbar } from './components/ToolToolbar';
import { t, useLanguage } from './lib/i18n';
import { registerPendingWrites } from './lib/pendingWrites';
import { createQrPng, inspectQrText, QR_MAX_UTF8_BYTES, type QrPng } from './lib/qr';
import { currentSite } from './lib/storage';
import { useToolDraft } from './lib/useToolDraft';
import './quick-popup.css';
import './qr-tool.css';

export function QrTool({ readCurrentSite = currentSite }: { readCurrentSite?: typeof currentSite } = {}) {
  useLanguage();
  const draft = useToolDraft('qr');
  const input = useMemo(() => inspectQrText(draft.text), [draft.text]);
  const [rendered, setRendered] = useState<{ text: string; image?: QrPng; failed?: boolean }>();
  const [retry, setRetry] = useState(0);
  const [clearing, setClearing] = useState(false);
  const [readingSite, setReadingSite] = useState(false);
  const [siteError, setSiteError] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const siteRequest = useRef(0);

  useEffect(() => () => { siteRequest.current++; }, []);
  // Cancel a pending read when the toolbox flushes before closing, so that it
  // cannot enqueue a new draft write after useToolDraft's close barrier ran.
  useEffect(() => registerPendingWrites(async () => {
    siteRequest.current++; setReadingSite(false);
  }), []);
  useEffect(() => {
    let cancelled = false;
    setRendered(undefined);
    if (!draft.loaded || input.problem) return;
    const text = draft.text;
    const timer = setTimeout(() => {
      void createQrPng(text).then(
        image => { if (!cancelled) setRendered({ text, image }); },
        () => { if (!cancelled) setRendered({ text, failed: true }); },
      );
    }, 150);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [draft.loaded, draft.text, input.problem, retry]);

  // Hide the old PNG in the very render that changes the input, before effects
  // run. A slow import, site lookup or unmounted instance cannot restore it.
  const current = draft.loaded && !input.problem && rendered?.text === draft.text ? rendered : undefined;
  const image = current?.image;
  const busy = draft.loaded && !input.problem && !current;
  function edit(text: string) {
    siteRequest.current++;
    setReadingSite(false); setSiteError(false); setDownloadError(false);
    setRendered(undefined); draft.update(text);
  }
  async function fillCurrentSite() {
    const request = ++siteRequest.current;
    setReadingSite(true); setSiteError(false);
    try {
      const site = await readCurrentSite();
      if (request !== siteRequest.current) return;
      const url = site ? new URL(site) : undefined;
      if (!url || !['http:', 'https:'].includes(url.protocol)) { setSiteError(true); return; }
      edit(url.href);
    } catch { if (request === siteRequest.current) setSiteError(true); }
    finally { if (request === siteRequest.current) setReadingSite(false); }
  }
  function download() {
    if (!image) return;
    const link = document.createElement('a');
    try {
      link.href = image.dataUrl; link.download = 'devpocket-qr.png';
      document.body.append(link); link.click(); setDownloadError(false);
    } catch { setDownloadError(true); }
    finally { link.remove(); }
  }
  const inputError = input.problem === 'capacity'
    ? t('内容超过二维码容量：最多 {0} 个 UTF-8 字节，当前 {1} 个。', QR_MAX_UTF8_BYTES, input.bytes)
    : input.problem === 'unicode' ? t('内容包含不完整的 Unicode 字符，请修正后重试。') : '';

  return <main className={`quick-shell utility-shell qr-shell${clearing ? ' confirm-open' : ''}`}>
    <ToolToolbar summary={t('本地生成二维码')}>
      <button type="button" className="icon-button" title={t('清空二维码内容')} aria-label={t('清空二维码内容')} disabled={!draft.loaded || !draft.text} onClick={() => {
        siteRequest.current++; setReadingSite(false); setClearing(true);
      }}><Eraser size={16} /></button>
    </ToolToolbar>
    <div className="utility-body qr-body">
      <label className="utility-label" htmlFor="qr-text">{t('二维码内容')}</label>
      <textarea id="qr-text" className="mono utility-text qr-text" rows={3} value={draft.text} disabled={!draft.loaded} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        placeholder={t('输入文本或 URL')} aria-describedby="qr-capacity" aria-invalid={!!inputError}
        onChange={event => edit(event.target.value)} />
      <div className="qr-input-meta">
        <span id="qr-capacity" className="field-hint">{t('{0} / {1} UTF-8 字节', input.bytes, QR_MAX_UTF8_BYTES)}</span>
        <button type="button" className="text-button" disabled={!draft.loaded || readingSite} onClick={() => void fillCurrentSite()}>
          <Globe size={14} aria-hidden="true" />{readingSite ? t('正在读取…') : t('使用当前网站 URL')}
        </button>
      </div>
      {siteError && <p className="field-hint" role="status">{t('当前网站 URL 不可用，请手动输入。')}</p>}
      {inputError && <p className="quick-error" role="alert">{inputError}</p>}
      <div className="qr-preview" aria-busy={busy}>
        {image ? <img src={image.dataUrl} width={image.previewPixels} height={image.previewPixels} alt={t('二维码预览')} />
          : <div className="qr-placeholder" role="status"><QrCode size={28} aria-hidden="true" /><span>{busy ? t('正在生成二维码…') : current?.failed ? t('二维码生成失败，请重试。') : inputError ? t('修正内容后生成二维码') : t('输入内容后自动生成二维码')}</span></div>}
      </div>
      <div className="qr-output-actions">
        <button type="button" className="button primary" disabled={!image} onClick={download}><Download size={14} aria-hidden="true" />{t('下载 PNG')}</button>
        {image && <span className="field-hint">{image.pixels} × {image.pixels} px</span>}
        {current?.failed && <button type="button" className="text-button" onClick={() => { setRendered(undefined); setRetry(value => value + 1); }}><RotateCw size={14} aria-hidden="true" />{t('重试')}</button>}
      </div>
      {downloadError && <p className="quick-error" role="alert">{t('PNG 下载失败，请重试。')}</p>}
      {draft.draftError && <p className="quick-error" role="alert">{t(draft.draftError)}</p>}
    </div>
    <footer className="quick-footer qr-footer"><span className="field-hint">{t('仅在本地生成；草稿自动保留。')}</span></footer>
    {clearing && <ConfirmDelete title={t('清空二维码内容')} confirmLabel={t('确认清空')} onCancel={() => setClearing(false)} onConfirm={() => { edit(''); setClearing(false); }}>
      <p>{t('确定清空二维码内容和预览吗？')}</p>
    </ConfirmDelete>}
  </main>;
}
