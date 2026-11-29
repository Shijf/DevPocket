import { t } from './lib/i18n';
import { useState } from 'react';
import { Copy, Eraser } from 'lucide-react';
import { ToolToolbar } from './components/ToolToolbar';
import { ConfirmDelete } from './components/ConfirmDelete';
import { JsonTreeView, visibleJsonRows } from './components/JsonTreeView';
import { compareJson } from './lib/jsonTree';
import { useToolDraft } from './lib/useToolDraft';
import { dateTimestamp, timestampDate, decodeJwt, encodeText, decodeText, type Codec } from './lib/extraTools';

export function ExtraUtilityTool({ kind }: { kind: 'timestamp' | 'jwt' | 'codec' }) {
  const draft = useToolDraft(kind);
  const [unit, setUnit] = useState<'seconds' | 'milliseconds'>('milliseconds');
  const [codec, setCodec] = useState<Codec>('base64');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [clearing, setClearing] = useState(false);
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const [allExpanded, setAllExpanded] = useState(true);
  const name = t({ timestamp: '时间戳', jwt: 'JWT', codec: '文本编解码' }[kind]);
  function run(job: () => string) { try { setResult(job()); setError(''); } catch (e) { setError((e as Error).message); setResult(''); } }
  let jwt: ReturnType<typeof decodeJwt> | undefined, jwtError = '';
  if (kind === 'jwt' && draft.text.trim()) { try { jwt = decodeJwt(draft.text); } catch (e) { jwtError = (e as Error).message; } }
  function jwtTree(part: 'header' | 'payload') {
    if (!jwt) return null;
    const root = compareJson(jwt[part], jwt[part], part);
    const visible = visibleJsonRows(root, id => folds[id] ?? allExpanded);
    return <div><label className="utility-label">{part === 'header' ? 'Header' : 'Payload'}</label><div className="json-tree-scroll"><JsonTreeView rows={visible.rows} side="left" comparing={false} toggle={id => setFolds(previous => ({ ...previous, [id]: !(previous[id] ?? allExpanded) }))} /></div>{visible.clipped && <p className="field-hint">{t("显示前 1000 行，可折叠无关分支。")}</p>}</div>;
  }
  const claimDate = (seconds: number) => { const date = new Date(seconds * 1000); return Number.isNaN(date.getTime()) ? t('日期超出范围') : date.toISOString(); };
  return <main className={`quick-shell utility-shell ${clearing ? 'confirm-open' : ''}`}>
    <ToolToolbar summary={{ timestamp: t("秒／毫秒与时区转换"), jwt: t("本地解码与过期提示"), codec: t("文本转换与 UUID") }[kind]}>
      <button className="icon-button" title={t("复制结果")} aria-label={t("复制{0}结果", name)} disabled={!(result || draft.text)} onClick={() => { void navigator.clipboard.writeText((kind === 'timestamp' ? t(result) : result) || draft.text).then(() => setError(''), () => setError('复制失败。')); }}><Copy size={16} /></button>
      <button className="icon-button" title={t("清空")} aria-label={t("清空{0}", name)} disabled={!draft.text && !result} onClick={() => setClearing(true)}><Eraser size={16} /></button>
    </ToolToolbar>
    <div className="utility-body extra-utility-body">
      {kind === 'timestamp' && <div className="compact-controls"><label>{t("单位")}<select aria-label={t("时间戳单位")} value={unit} onChange={e => { setUnit(e.target.value as typeof unit); setResult(''); }}><option value="milliseconds">{t("毫秒")}</option><option value="seconds">{t("秒")}</option></select></label><button className="button secondary" onClick={() => { draft.update(String(unit === 'seconds' ? Math.floor(Date.now() / 1000) : Date.now())); setResult(''); }}>{t("当前时间")}</button></div>}
      {kind === 'codec' && <label className="utility-label">{t("转换类型")}<select aria-label={t("编解码类型")} value={codec} onChange={e => { setCodec(e.target.value as Codec); setResult(''); }}><option value="base64">Base64（UTF-8）</option><option value="unicode">{t("Unicode 转义")}</option><option value="html">{t("HTML 实体")}</option></select></label>}
      <label className="utility-label" htmlFor={`${kind}-text`}>{t("{0}内容", name)}</label><textarea id={`${kind}-text`} className="mono utility-text" rows={kind === 'jwt' ? 3 : 4} aria-label={t("{0}内容", name)} maxLength={500000} disabled={!draft.loaded} placeholder={kind === 'timestamp' ? t("1794052800000 或 2026-11-07T20:00:00+08:00") : kind === 'jwt' ? 'eyJ… . eyJ… . signature' : t("输入需要转换的文本")} value={draft.text} onChange={e => { draft.update(e.target.value); setResult(''); setError(''); }} />
      {kind === 'jwt' && <><p className="field-hint">{t("仅解码，不验证签名；解码成功不代表 Token 可信。")}</p>{jwt && <><div className="compact-controls"><button className="text-button" onClick={() => { setAllExpanded(true); setFolds({}); }}>{t("全部展开")}</button><button className="text-button" onClick={() => { setAllExpanded(false); setFolds({}); }}>{t("全部折叠")}</button></div><p className="jwt-status" role="status">{t("算法：")}{jwt.algorithm || t("未声明")} · {jwt.expires === undefined ? t("未声明过期时间") : jwt.expires <= Date.now() / 1000 ? t("已过期") : t("尚未过期")}{jwt.notBefore !== undefined && jwt.notBefore > Date.now() / 1000 ? t(" · 尚未生效") : ''}</p>{jwt.expires !== undefined && <p className="field-hint">{t("到期（UTC）：")}{claimDate(jwt.expires)}</p>}{jwtTree('header')}{jwtTree('payload')}</>}</>}
      {result && <><label className="utility-label" htmlFor={`${kind}-result`}>{t("转换结果")}</label><textarea id={`${kind}-result`} className="mono utility-text" aria-label={t("{0}结果", name)} readOnly rows={4} value={kind === 'timestamp' ? t(result) : result} /></>}
      {(error || jwtError || draft.draftError) && <p className="quick-error" role="alert">{t(error || jwtError || draft.draftError)}</p>}
    </div>
    <footer className="quick-footer">
      {kind === 'timestamp' && <><button className="button primary" disabled={!draft.loaded} onClick={() => run(() => { const date = timestampDate(draft.text, unit); return `UTC：${date.toISOString()}\n本地（${Intl.DateTimeFormat().resolvedOptions().timeZone}）：${date.toLocaleString()}\n秒：${date.getTime() / 1000}\n毫秒：${date.getTime()}`; })}>{t("转为日期")}</button><button className="button secondary" disabled={!draft.loaded} onClick={() => run(() => { const ms = dateTimestamp(draft.text); return `秒：${ms / 1000}\n毫秒：${ms}`; })}>{t("转为时间戳")}</button></>}
      {kind === 'codec' && <><button className="button primary" disabled={!draft.loaded} onClick={() => run(() => encodeText(draft.text, codec))}>{t("编码")}</button><button className="button secondary" disabled={!draft.loaded} onClick={() => run(() => decodeText(draft.text, codec))}>{t("解码")}</button><button className="button secondary" onClick={() => run(() => crypto.randomUUID())}>{t("生成 UUID")}</button></>}
      {kind === 'jwt' && <span className="field-hint">{t("Header／Payload 节点可折叠，草稿自动保留。")}</span>}
    </footer>
    {clearing && <ConfirmDelete title={t("清空{0}", name)} confirmLabel={t("确认清空")} onCancel={() => setClearing(false)} onConfirm={() => { draft.update(''); setResult(''); setError(''); setClearing(false); }}><p>{t("确定清空当前内容和结果吗？")}</p></ConfirmDelete>}
  </main>;
}
