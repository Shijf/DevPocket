import type { AppState } from './model';

export const DEFAULT_ENVIRONMENT = 'default';
export const MAX_ENVIRONMENTS = 20;
export type EnvironmentConfig = Pick<AppState, 'enabled' | 'rules' | 'proxies' | 'proxyEnabled' | 'mocks' | 'mockEnabled'>;
export interface Environment { id: string; name: string; config: EnvironmentConfig }
export const environmentId = (state: AppState) => state.activeEnvironmentId ?? DEFAULT_ENVIRONMENT;
export function captureEnvironment(state: EnvironmentConfig): EnvironmentConfig {
  return structuredClone({ enabled: state.enabled, rules: state.rules, proxies: state.proxies ?? [], proxyEnabled: state.proxyEnabled !== false, mocks: state.mocks ?? [], mockEnabled: state.mockEnabled !== false });
}
// The active top-level rules remain the only input to the existing DNR / Mock engine.
export function syncActiveEnvironment(state: AppState): AppState {
  if (!state.environments?.length) return state;
  return { ...state, environments: state.environments.map(environment => environment.id === environmentId(state) ? { ...environment, config: captureEnvironment(state) } : environment) };
}
function named(state: AppState, name: string, except?: string) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 40) throw new Error('环境名称应为 1–40 个字符。');
  if ((state.environments ?? []).some(item => item.id !== except && item.name.trim().toLowerCase() === trimmed.toLowerCase())) throw new Error('环境名称已存在，请换一个名称。');
  return trimmed;
}
export function createEnvironment(state: AppState, name: string): AppState {
  const current = syncActiveEnvironment(state);
  const environments = current.environments?.length ? current.environments : [{ id: DEFAULT_ENVIRONMENT, name: '默认配置', config: captureEnvironment(current) }];
  if (environments.length >= MAX_ENVIRONMENTS) throw new Error('最多支持 20 个环境套装。');
  const next: Environment = { id: crypto.randomUUID(), name: named({ ...current, environments }, name), config: captureEnvironment(current) };
  return { ...current, environments: [...environments, next], activeEnvironmentId: next.id };
}
export function switchEnvironment(state: AppState, id: string): AppState {
  const current = syncActiveEnvironment(state);
  if (id === environmentId(current)) return current;
  const target = current.environments?.find(item => item.id === id);
  if (!target) throw new Error('环境已不存在，请重新选择。');
  return { ...current, ...captureEnvironment(target.config), activeEnvironmentId: id };
}
export function renameEnvironment(state: AppState, id: string, name: string): AppState {
  if (id === DEFAULT_ENVIRONMENT) throw new Error('默认配置不能重命名或删除。');
  if (!state.environments?.some(item => item.id === id)) throw new Error('环境已不存在，请重新选择。');
  const nextName = named(state, name, id);
  return { ...state, environments: state.environments.map(item => item.id === id ? { ...item, name: nextName } : item) };
}
export function deleteEnvironment(state: AppState, id: string): AppState {
  if (id === DEFAULT_ENVIRONMENT) throw new Error('默认配置不能重命名或删除。');
  if (!state.environments?.some(item => item.id === id)) throw new Error('环境已不存在，请重新选择。');
  const current = environmentId(state) === id ? switchEnvironment(state, DEFAULT_ENVIRONMENT) : state;
  return { ...current, environments: current.environments!.filter(item => item.id !== id) };
}
