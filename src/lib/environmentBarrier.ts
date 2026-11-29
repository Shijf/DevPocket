const editors = new Set<() => Promise<void>>();
export function registerEnvironmentEditor(flush: () => Promise<void>) {
  editors.add(flush);
  return () => { editors.delete(flush); };
}
export async function flushEnvironmentEditors() {
  await Promise.all([...editors].map(flush => flush()));
}
export function assertEnvironmentSaved(ready: boolean, dirty: boolean) {
  if (!ready) throw new Error('环境配置正在加载，请稍后重试。');
  if (dirty) throw new Error('当前环境有未保存或无效的配置，请先修正后再切换。');
}
