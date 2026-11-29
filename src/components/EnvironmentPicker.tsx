import { DropdownSelect } from './DropdownSelect';
import { useState } from 'react';
import { Check, Layers3, Pencil, Settings2, Trash2 } from 'lucide-react';
import { t } from '../lib/i18n';
import { createEnvironment, DEFAULT_ENVIRONMENT, deleteEnvironment, MAX_ENVIRONMENTS, renameEnvironment, switchEnvironment, type Environment } from '../lib/environments';
import type { EnvironmentsController } from '../lib/useEnvironments';
import { Modal } from './Modal';
import { ConfirmDelete } from './ConfirmDelete';
import './environment-picker.css';

export function EnvironmentPicker({ controller, visible = true }: { controller: EnvironmentsController; visible?: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string>();
  const [deleting, setDeleting] = useState<Environment>();
  const { state, activeId, loaded, busy, error, mutate } = controller;
  const environments = state?.environments ?? [];
  const displayName = (item: { id: string; name: string }) => item.id === DEFAULT_ENVIRONMENT ? t('默认配置') : item.name;
  const close = () => { if (!busy) { setOpen(false); setRenaming(undefined); setName(''); controller.clearError(); } };
  async function submit() {
    if (!name.trim()) return;
    if (await mutate(current => renaming ? renameEnvironment(current, renaming, name) : createEnvironment(current, name))) {
      setName(''); setRenaming(undefined); setOpen(false);
    }
  }
  return <div className="environment-control" hidden={!visible}>
    <div className="environment-bar">
      <Layers3 size={14} aria-hidden="true" />
      <span>{t('环境')}</span>
      <DropdownSelect id="environment-picker" label={t('当前环境')} value={activeId ?? DEFAULT_ENVIRONMENT} disabled={!loaded || busy}
        options={environments.length ? environments.map(item => ({ value: item.id, label: displayName(item) })) : [{ value: DEFAULT_ENVIRONMENT, label: t('默认配置') }]}
        onChange={id => { void mutate(current => switchEnvironment(current, id)); }} />
      <button type="button" className="icon-button" aria-label={t('管理环境套装')} title={t('管理环境套装')} disabled={!loaded || busy} onClick={() => { controller.clearError(); setOpen(true); }}><Settings2 size={15} /></button>
    </div>
    {error && !open && <p className="quick-error" role="alert">{t(error)}</p>}
    {open && !deleting && <Modal title={t('环境套装')} onClose={close}>
      <div className="environment-body">
        <p className="field-hint">{t('一起切换 Header、资源代理和 Mock，内容与开关自动保存在当前环境。')}</p>
        <div className="environment-list">
          {(environments.length ? environments : [{ id: DEFAULT_ENVIRONMENT, name: '', config: { rules: state?.rules ?? [], proxies: state?.proxies ?? [], mocks: state?.mocks ?? [] } }]).map(item => <div key={item.id} className={`environment-row ${activeId === item.id ? 'is-active' : ''}`}>
            <button type="button" className="environment-choice" disabled={busy || activeId === item.id} onClick={() => { void mutate(current => switchEnvironment(current, item.id)); }}>
              <span className="environment-name">{displayName(item)}</span><span className="environment-counts">{t('{0} Header · {1} 代理 · {2} Mock', item.config.rules.reduce((count, rule) => count + rule.headers.length, 0), item.config.proxies?.length ?? 0, item.config.mocks?.length ?? 0)}</span>
            </button>
            {activeId === item.id && <Check size={14} aria-label={t('当前环境')} />}
            {item.id !== DEFAULT_ENVIRONMENT && <>
              <button type="button" className="icon-button" title={t('重命名环境')} aria-label={t('重命名环境：{0}', item.name)} disabled={busy} onClick={() => { setRenaming(item.id); setName(item.name); }}><Pencil size={13} /></button>
              <button type="button" className="icon-button danger-hover" title={t('删除环境')} aria-label={t('删除环境：{0}', item.name)} disabled={busy} onClick={() => setDeleting(item as Environment)}><Trash2 size={13} /></button>
            </>}
          </div>)}
        </div>
        <form onSubmit={event => { event.preventDefault(); void submit(); }}>
          <label className="environment-form-label" htmlFor="environment-name">{renaming ? t('重命名环境') : t('新环境名称')}</label>
          <div className="environment-form"><input id="environment-name" value={name} maxLength={40} placeholder={t('例如：开发、测试、预发')} disabled={busy} onChange={event => setName(event.target.value)} /><button className="button primary" type="submit" disabled={busy || !name.trim() || (!renaming && environments.length >= MAX_ENVIRONMENTS)}>{renaming ? t('保存名称') : t('复制当前并切换')}</button></div>
          {renaming && <button className="text-button" type="button" onClick={() => { setRenaming(undefined); setName(''); }}>{t('取消重命名')}</button>}
        </form>
        <p className="field-hint">{t('切换后，在各工具中编辑新环境；原环境保留。请求阻断和文本工具不随环境切换。')}</p>
        {error && <p className="quick-error" role="alert">{t(error)}</p>}
      </div>
    </Modal>}
    {deleting && <ConfirmDelete title={t('删除环境')} onCancel={() => { if (!busy) setDeleting(undefined); }} onConfirm={() => {
      void mutate(current => deleteEnvironment(current, deleting.id)).then(ok => { if (ok) setDeleting(undefined); });
    }}><p>{t('确定删除环境“{0}”及其配置吗？', deleting.name)}</p><p>{t('删除当前环境后会切回默认配置，其他环境保留。')}</p>{error && <p className="quick-error" role="alert">{t(error)}</p>}</ConfirmDelete>}
  </div>;
}
