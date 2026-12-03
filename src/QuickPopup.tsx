import { DEFAULT_ENVIRONMENT } from './lib/environments';
import { assertEnvironmentSaved, registerEnvironmentEditor } from './lib/environmentBarrier';
import { t } from './lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Check, ChevronDown, ChevronRight, Copy, Dices, Globe2, Plus, Settings, Trash2 } from 'lucide-react';
import { ToolToolbar } from './components/ToolToolbar';
import { Switch } from './components/Switch';
import { Modal } from './components/Modal';
import { ConfirmDelete } from './components/ConfirmDelete';
import { emptyState, type AppState } from './lib/model';
import { copiedLaneValue, copyQuickRow, createQuickRow, normalizeQuickRows, quickPatternSummary, quickRowError, randomLaneSuffix, rowsFromState, stateFromRows, type QuickRow } from './lib/quick';
import { HTTP_METHODS, parseImport } from './lib/rules';
import { currentSite, isExtension, readState, saveModule, subscribeState } from './lib/storage';
import { createAutosaver } from './lib/autosave';
import { registerPendingWrites } from './lib/pendingWrites';
import { HeaderValueField } from './components/HeaderValueField';
import { HeaderField } from './components/HeaderField';
import { HeaderContentEditor } from './components/HeaderContentEditor';
import './quick-popup.css';

const DRAFT_KEY = 'devpocket-tools-quick-rows-draft';
interface Snapshot { rows: QuickRow[]; enabled: boolean }
async function readDraft(key: string): Promise<Snapshot | undefined> {
  try {
    const draft = isExtension ? (await chrome.storage.local.get(key))[key] : JSON.parse(localStorage.getItem(key) || 'null');
    if (typeof draft?.enabled === 'boolean' && Array.isArray(draft.rows) && draft.rows.length <= 200
      && draft.rows.every((row: QuickRow) => row && typeof row.id === 'string' && typeof row.name === 'string' && typeof row.value === 'string' && Array.isArray(row.patterns) && Array.isArray(row.methods))) return draft;
  } catch { /* Load committed settings when a draft is unreadable. */ }
}
async function persistDraft(key: string, snapshot?: Snapshot) {
  if (isExtension) { if (snapshot) await chrome.storage.local.set({ [key]: snapshot }); else await chrome.storage.local.remove(key); }
  else if (snapshot) localStorage.setItem(key, JSON.stringify(snapshot)); else localStorage.removeItem(key);
}

let draftQueue: Promise<unknown> = Promise.resolve();
function writeDraft(key: string, snapshot?: Snapshot) {
  const next = draftQueue.then(() => persistDraft(key, snapshot));
  draftQueue = next.catch(() => undefined);
  return next;
}

export function QuickPopup({ environment = DEFAULT_ENVIRONMENT }: { environment?: string }) {
  const draftKey = environment === DEFAULT_ENVIRONMENT ? DRAFT_KEY : `${DRAFT_KEY}-${environment}`;
  const ready = useRef(false);
  const [rows, setRows] = useState<QuickRow[]>([createQuickRow()]);
  const [enabled, setEnabled] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [contentEditor, setContentEditor] = useState<{ id: string; field: 'name' | 'value' }>();
  const [detailId, setDetailId] = useState<string>();
  const [deleteId, setDeleteId] = useState<string>();
  const [copying, setCopying] = useState<{ id: string; suffix: string; appendRandom: boolean }>();
  const [site, setSite] = useState<string>();
  const [switchNotice, setSwitchNotice] = useState('');
  const [expandedRows, setExpandedRows] = useState<Set<string>>(() => new Set());
  const stateRef = useRef<AppState>(emptyState());
  const latest = useRef<Snapshot>({ rows, enabled });
  const generation = useRef(0);
  const saving = useRef(false);
  const dirty = useRef(false);
  const live = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const autosaver = useRef(createAutosaver<{ snapshot: Snapshot; generation: number }>(async job => {
    saving.current = true;
    try {
      try { stateFromRows(stateRef.current, job.snapshot.rows, job.snapshot.enabled); }
      catch (validationError) {
        // The master switch must still work while a row contains unfinished input.
        if (stateRef.current.enabled !== job.snapshot.enabled) stateRef.current = await saveModule(current => ({ ...current, enabled: job.snapshot.enabled }), environment);
        throw validationError;
      }
      const saved = await saveModule(current => stateFromRows(current, job.snapshot.rows, job.snapshot.enabled), environment);
      stateRef.current = saved;
      if (job.generation === generation.current) {
        await writeDraft(draftKey);
        if (job.generation === generation.current) dirty.current = false;
        if (live.current && job.generation === generation.current) { setStatus('已自动保存'); setError(''); }
      }
    } catch (e) {
      if (live.current && job.generation === generation.current) { setError((e as Error).message); setStatus('未应用，草稿已保留'); }
      try { stateRef.current = await readState(); } catch { /* Preserve the original failure. */ }
    } finally { saving.current = false; }
  }));
  useEffect(() => registerPendingWrites(async () => {
    await autosaver.current.flush();
    await draftQueue;
  }), []);
  useEffect(() => registerEnvironmentEditor(async () => {
    await autosaver.current.flush(); await draftQueue;
    assertEnvironmentSaved(ready.current, dirty.current);
  }), []);
  function apply(snapshot: Snapshot, preferredIds: string[] = []) {
    snapshot = { ...snapshot, rows: normalizeQuickRows(snapshot.rows, preferredIds) };
    const closed = snapshot.rows.filter(row => !row.enabled && latest.current.rows.some(previous => previous.id === row.id && previous.enabled)).length;
    setSwitchNotice(closed && preferredIds.length ? `已关闭 ${closed} 项相同 Key 且网址重叠的配置。` : '');
    dirty.current = true;
    latest.current = snapshot; setRows(snapshot.rows); setEnabled(snapshot.enabled);
    setError(''); setStatus('自动保存中…');
    const edit = ++generation.current;
    // Persist the latest input immediately, independently of the network-rule save queue.
    void writeDraft(draftKey, snapshot).catch(() => { if (live.current) setError('草稿保存失败，请重新打开插件重试。'); });
    void autosaver.current.enqueue({ snapshot, generation: edit });
  }
  useEffect(() => {
    let cancelled = false;
    live.current = true;
    void currentSite().then(value => { if (!cancelled) setSite(value); });
    void Promise.all([readState(), readDraft(draftKey)]).then(([saved, draft]) => {
      if (cancelled || !live.current) return;
      stateRef.current = saved;
      const restored = draft ?? { rows: rowsFromState(saved), enabled: saved.enabled };
      if (!restored.rows.length) restored.rows = [createQuickRow()];
      latest.current = restored; setRows(restored.rows); setEnabled(restored.enabled); setLoaded(true); ready.current = true;
      if (draft || normalizeQuickRows(restored.rows) !== restored.rows) apply(restored);
    }).catch(e => { if (!cancelled && live.current) setError((e as Error).message); });
    const stop = subscribeState(() => {
      if (saving.current || dirty.current) return;
      void readState().then(saved => {
        if (cancelled || !live.current || saving.current || dirty.current || saved.revision === stateRef.current.revision) return;
        stateRef.current = saved;
        const restored = { rows: rowsFromState(saved), enabled: saved.enabled };
        if (!restored.rows.length) restored.rows = [createQuickRow()];
        latest.current = restored; setRows(restored.rows); setEnabled(restored.enabled);
        if (normalizeQuickRows(restored.rows) !== restored.rows) apply(restored);
      }).catch(e => { if (live.current) setError((e as Error).message); });
    });
    return () => { cancelled = true; live.current = false; stop(); };
  }, []);
  function patch(id: string, changes: Partial<QuickRow>) {
    apply({ ...latest.current, rows: latest.current.rows.map(row => row.id === id ? { ...row, ...changes } : row) }, [id]);
  }
  const editingContent = rows.find(row => row.id === contentEditor?.id);
  const detail = rows.find(row => row.id === detailId);
  const deleting = rows.find(row => row.id === deleteId);
  const copySource = rows.find(row => row.id === copying?.id);
  const copyValue = copySource ? copiedLaneValue(copySource, copying?.appendRandom ? copying.suffix : undefined) : '';
  const copyError = copySource ? quickRowError({ ...copySource, value: copyValue }) : null;
  const configuredRows = rows.filter(row => row.name.trim() || row.value);
  const enabledCount = configuredRows.filter(row => row.enabled).length;
  async function exportConfig() {
    await autosaver.current.flush();
    try {
      const config = stateFromRows(stateRef.current, latest.current.rows, latest.current.enabled);
      const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, revision: config.revision, enabled: config.enabled, rules: config.rules }, null, 2)], { type: 'application/json' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'devpocket-headers.json'; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000); setStatus('已导出');
    } catch (e) { setError((e as Error).message); }
  }
  return <main className={`quick-shell header-shell ${detail || copySource || editingContent ? 'details-open' : deleting ? 'confirm-open' : ''}`}>
    <ToolToolbar summary={<span className="header-count-summary" title={t("按当前非空配置统计；开启数量表示行开关状态，保存结果见下方提示。")}><span>{t("共 {0} 项", configuredRows.length)}</span><span className="header-count-divider" aria-hidden="true">·</span><span className="header-count-enabled">{t("已开启 {0} 项", enabledCount)}</span>{!enabled && <span className="header-count-paused">{t("整体已暂停")}</span>}</span>} toggle={{ checked: enabled, disabled: !loaded, label: t("Header 开关"), onChange: value => apply({ ...latest.current, enabled: value }) }}>
      <button type="button" className="icon-button" aria-label={t("导入配置")} title={t("导入配置（合并）")} disabled={!loaded} onClick={() => fileRef.current?.click()}><ArrowUpFromLine size={16} /></button>
      <button type="button" className="icon-button" aria-label={t("导出配置")} title={t("导出配置")} disabled={!loaded} onClick={() => { void exportConfig(); }}><ArrowDownToLine size={16} /></button>
    </ToolToolbar>
    <div className="quick-fields header-fields"><div className="quick-labels"><span /><span className="header-column-label">{t("键名")}</span><span className="header-column-label">{t("值")}</span><span /></div>
      {rows.map((row, index) => <div className={`quick-row ${!enabled || !row.enabled ? 'row-disabled' : ''}`} key={row.id}>
        <button type="button" className="quick-row-disclosure" aria-label={t("{0} Header {1} 网址", expandedRows.has(row.id) ? t('收起') : t('展开'), index + 1)} aria-expanded={expandedRows.has(row.id)} aria-controls={`header-site-${row.id}`} title={expandedRows.has(row.id) ? t("收起网址") : t("查看网址：{0}", t(quickPatternSummary(row)))} onClick={() => setExpandedRows(current => { const next = new Set(current); if (next.has(row.id)) next.delete(row.id); else next.add(row.id); return next; })}>{expandedRows.has(row.id) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>
        <HeaderField label={`Header ${index + 1} Key`} placeholder="x-swimlane" disabled={!loaded || !enabled || !row.enabled} value={row.name} onChange={name => patch(row.id, { name })} onExpand={() => setContentEditor({ id: row.id, field: 'name' })} />
        <HeaderValueField label={`Header ${index + 1} Value`} placeholder={row.operation === 'remove' ? t("删除此 Header") : 'feature-dev'} disabled={!loaded || !enabled || !row.enabled || row.operation === 'remove'} value={row.value} onChange={value => patch(row.id, { value })} onExpand={() => setContentEditor({ id: row.id, field: 'value' })} />
        <div className="quick-row-actions"><Switch checked={row.enabled} disabled={!loaded} label={t("Header {0} 开关", index + 1)} onChange={enabled => patch(row.id, { enabled })} /><button type="button" className="icon-button" aria-label={t("复制 Header {0} 泳道", index + 1)} title={t("复制泳道")} disabled={!loaded || rows.length >= 200 || !row.name.trim()} onClick={() => setCopying({ id: row.id, suffix: randomLaneSuffix(), appendRandom: row.operation === 'set' })}><Copy size={14} /></button><button type="button" className="icon-button" aria-label={t("Header {0} 详细设置", index + 1)} title={t("详细设置")} disabled={!loaded} onClick={() => setDetailId(row.id)}><Settings size={14} /></button><button type="button" className="icon-button danger-hover" aria-label={t("删除 Header {0}", index + 1)} title={t("删除")} disabled={!loaded} onClick={() => setDeleteId(row.id)}><Trash2 size={14} /></button></div>
        <button type="button" id={`header-site-${row.id}`} hidden={!expandedRows.has(row.id)} className="quick-row-site" aria-label={t("Header {0} 匹配网址", index + 1)} title={t("{0} 的匹配网址：{1}", row.name || t('此 Header'), t(quickPatternSummary(row)))} disabled={!loaded} onClick={() => setDetailId(row.id)}><Globe2 size={11} /><span className="quick-site-pattern mono">{t(quickPatternSummary(row))}</span><span className="quick-site-edit">{t("设置")}</span></button>
      </div>)}
    </div>
    {switchNotice && <p className="quick-switch-notice" role="status">{t(switchNotice)}</p>}
    <footer className="quick-footer"><button type="button" className="text-button quick-add" disabled={!loaded || rows.length >= 200} onClick={() => apply({ ...latest.current, rows: [...latest.current.rows, createQuickRow()] })}><Plus size={14} />{t("添加 Header")}</button><span className="quick-save-state" role="status">{status && <>{status === '已自动保存' && <Check size={12} />}{t(status)}</>}</span></footer>
    {error && <p className="quick-error" role="alert">{t(error)}</p>}
    <input className="file-input" ref={fileRef} type="file" accept="application/json,.json" onChange={async e => {
      const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
      try {
        if (file.size > 2_000_000) throw new Error('配置文件不能超过 2 MB。');
        const imported = rowsFromState(parseImport(await file.text())).map(row => ({ ...row, id: crypto.randomUUID() }));
        const current = latest.current.rows.filter(row => row.name.trim() || row.value);
        if (current.length + imported.length > 200) throw new Error('最多支持 200 行 Header。');
        const merged = [...current, ...imported]; apply({ ...latest.current, rows: merged.length ? merged : [createQuickRow()] }, imported.map(row => row.id).reverse());
      } catch (e) { setError((e as Error).message); }
    }} />
    {deleting && <ConfirmDelete title={t("删除 Header")} onCancel={() => setDeleteId(undefined)} onConfirm={() => {
      const remaining = latest.current.rows.filter(row => row.id !== deleting.id);
      apply({ ...latest.current, rows: remaining.length ? remaining : [createQuickRow()] });
      setDeleteId(undefined);
    }}><p>{t("确定删除请求头")}<code>{deleting.name || t("未命名 Header")}</code> {t("吗？")}</p></ConfirmDelete>}
    {copySource && copying && <Modal title={t("复制泳道")} onClose={() => setCopying(undefined)}>
      <div className="quick-detail-body">
        <div className="quick-detail-key"><code>{copySource.name}</code><span className="field-hint">{t("复制后启用新项")}</span></div>
        <p className="field-hint quick-copy-url">{t("匹配网址：")}{t(quickPatternSummary(copySource))}</p>
        {copySource.operation === 'set' ? <>
          <label className="quick-copy-option"><input type="checkbox" checked={copying.appendRandom} onChange={e => setCopying({ ...copying, appendRandom: e.target.checked })} />{t("在原 Value 后追加随机后缀")}</label>
          <div className="field"><label htmlFor="header-copy-value">{t("副本 Value")}</label><div className="quick-copy-value"><input id="header-copy-value" className="mono" value={copyValue} readOnly /><button type="button" className="icon-button" aria-label={t("重新生成随机后缀")} title={t("重新生成随机后缀")} disabled={!copying.appendRandom} onClick={() => setCopying({ ...copying, suffix: randomLaneSuffix() })}><Dices size={16} /></button></div></div>
        </> : <p className="field-hint">{t("此项为删除 Header 操作，副本不包含 Value。")}</p>}
        <p className="field-hint">{t("保留网址、请求方法和类型。相同 Key 且网址重叠的其他项会自动关闭。")}{!enabled && t("总开关当前已关闭，副本也会保持暂停。")}</p>
        {copyError && <p className="form-error" role="alert">{t(copyError)}</p>}
      </div>
      <div className="modal-footer"><button type="button" className="button secondary" onClick={() => setCopying(undefined)}>{t("取消")}</button><button type="button" className="button primary" disabled={!!copyError || rows.length >= 200} onClick={() => {
        try {
          const result = copyQuickRow(latest.current.rows, copySource.id, copyValue);
          apply({ ...latest.current, rows: result.rows }, [result.copy.id]); setCopying(undefined);
        } catch (e) { setError((e as Error).message); }
      }}>{t("复制并启用")}</button></div>
    </Modal>}
    {editingContent && contentEditor && <HeaderContentEditor row={editingContent} field={contentEditor.field} editable={loaded && enabled && editingContent.enabled} status={t(status)} error={t(error)} onChange={changes => patch(editingContent.id, changes)} onClose={() => setContentEditor(undefined)} />}
    {detail && <Modal title={t("Header 详细设置")} onClose={() => setDetailId(undefined)}>
      <div className="quick-detail-body">
        <div className="quick-detail-key"><code>{detail.name || t("未命名 Header")}</code><Switch checked={detail.enabled} label={t("启用此 Header")} onChange={value => patch(detail.id, { enabled: value })} /></div>
        {(!enabled || !detail.enabled) && <p className="field-hint">{!enabled ? t("整体已关闭，开启后可编辑。") : t("此配置已关闭，开启后可编辑。")}</p>}
        <fieldset className="quick-detail-settings" disabled={!enabled || !detail.enabled}>
        <div className="field"><label htmlFor="header-operation">{t("操作")}</label><select id="header-operation" value={detail.operation} onChange={e => patch(detail.id, { operation: e.target.value as 'set' | 'remove', ...(e.target.value === 'remove' ? { value: '' } : {}) })}><option value="set">{t("添加 / 覆盖")}</option><option value="remove">{t("删除请求头")}</option></select></div>
        <div className="field"><label htmlFor="header-urls">{t("匹配 URL")}</label><textarea id="header-urls" className="mono" rows={2} placeholder="*://*.example.com/api/*" value={detail.patterns.join('\n')} onChange={e => patch(detail.id, { patterns: e.target.value.split('\n') })} /><div className="quick-url-shortcuts"><button type="button" className="text-button" disabled={!site} title={site ? new URL(site).origin : t("在 HTTP / HTTPS 页面打开扩展后可用")} onClick={() => { if (site) patch(detail.id, { patterns: [`${new URL(site).origin}/*`] }); }}>{t("使用当前网站")}</button><button type="button" className="text-button" onClick={() => patch(detail.id, { patterns: ['*://*/*'] })}>{t("所有网址")}</button></div><p className="field-hint">{t("按请求 URL 匹配，每行一个；* 表示通配。路径区分大小写。同 Key 的网址范围重叠时，只启用当前项。")}</p></div>
        <div className="field"><label htmlFor="header-scope">{t("请求类型")}</label><select id="header-scope" value={detail.scope} onChange={e => patch(detail.id, { scope: e.target.value as QuickRow['scope'] })}><option value="all">{t("所有请求")}</option><option value="xhr">Fetch / XHR</option><option value="navigation">{t("页面导航")}</option></select></div>
        <div className="field"><label>{t("请求方法")}<span className="optional">{t("不选则匹配全部")}</span></label><div className="method-options">{HTTP_METHODS.map(method => <button type="button" key={method} className={detail.methods.includes(method) ? 'selected' : ''} aria-pressed={detail.methods.includes(method)} onClick={() => patch(detail.id, { methods: detail.methods.includes(method) ? detail.methods.filter(m => m !== method) : [...detail.methods, method] })}>{method}</button>)}</div></div>
        </fieldset>
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <span className="field-hint" role="status">{t(status || t("修改后自动保存"))}</span>
      </div>
    </Modal>}
  </main>;
}
