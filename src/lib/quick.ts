import { createHeader, createRule, type AppState, type HeaderRule, type HeaderEntry } from './model';
import { validateRule } from './rules';
import { headerPatternsOverlap } from './headerMatching';

export const QUICK_RULE_ID = 'quick-headers';
export function quickRule(state: AppState): HeaderRule {
  return state.rules.find(rule => rule.id === QUICK_RULE_ID) ?? {
    ...createRule(), id: QUICK_RULE_ID, name: '快速请求头', patterns: ['*://*/*'],
  };
}
export function saveQuickRule(state: AppState, draft: HeaderRule): AppState {
  const headers = draft.headers.filter(header => header.name.trim() || header.value);
  const rule = { ...draft, id: QUICK_RULE_ID, name: '快速请求头', updatedAt: Date.now(), headers: headers.map(header => ({ ...header, name: header.name.trim(), value: header.operation === 'remove' ? '' : header.value })) };
  if (headers.length) {
    const error = validateRule(rule);
    if (error) throw new Error(error);
  }
  const others = state.rules.filter(existing => existing.id !== QUICK_RULE_ID);
  return { ...state, rules: headers.length ? [rule, ...others] : others };
}
export function blankQuickRow(rule: HeaderRule): HeaderRule {
  return { ...rule, headers: rule.headers.length ? rule.headers : [createHeader()] };
}

export interface QuickRow extends HeaderEntry {
  enabled: boolean; patterns: string[]; methods: string[]; scope: HeaderRule['scope'];
}
export function createQuickRow(): QuickRow {
  return { ...createHeader(), enabled: true, patterns: ['*://*/*'], methods: [], scope: 'all' };
}
export function rowsFromState(state: AppState): QuickRow[] {
  const ids = new Set<string>();
  return state.rules.flatMap(rule => rule.headers.map(header => {
    const id = ids.has(header.id) ? crypto.randomUUID() : header.id; ids.add(id);
    return { ...header, id, enabled: rule.enabled, patterns: [...rule.patterns], methods: [...rule.methods], scope: rule.scope };
  }));
}
export function stateFromRows(state: AppState, rows: QuickRow[], enabled = state.enabled): AppState {
  const rules = normalizeQuickRows(rows).filter(row => row.name.trim() || row.value).map(row => ({
    id: `quick-header:${row.id}`, name: row.name.trim().slice(0, 80) || '请求头', description: '', enabled: row.enabled,
    patterns: [...new Set(row.patterns.map(pattern => pattern.trim()).filter(Boolean))], methods: row.methods,
    scope: row.scope, updatedAt: Date.now(),
    headers: [{ id: row.id, name: row.name.trim(), value: row.operation === 'remove' ? '' : row.value, operation: row.operation }],
  }));
  for (const rule of rules) { const error = validateRule(rule); if (error) throw new Error(error); }
  return { ...state, enabled, rules };
}

export function quickRowError(row: QuickRow): string | null {
  return validateRule({
    id: row.id, name: row.name.trim().slice(0, 80) || '请求头', description: '', enabled: row.enabled,
    patterns: [...new Set(row.patterns.map(pattern => pattern.trim()).filter(Boolean))], methods: row.methods,
    scope: row.scope, updatedAt: 0,
    headers: [{ ...row, name: row.name.trim(), value: row.operation === 'remove' ? '' : row.value }],
  });
}

/** Prefer the edited/copied row; legacy configurations retain list priority.
 * Invalid drafts never displace an otherwise valid row. Disabled rows stay off.
 * Method/type restrictions do not allow two lanes for the same key and URL.
 */
export function normalizeQuickRows(rows: QuickRow[], preferredIds: string[] = []): QuickRow[] {
  const byId = new Map(rows.map(row => [row.id, row]));
  const ordered = [...new Set([...preferredIds, ...rows.map(row => row.id)])];
  const accepted = new Map<string, QuickRow[]>();
  const disabled = new Set<string>();
  for (const id of ordered) {
    const row = byId.get(id);
    if (!row?.enabled || quickRowError(row)) continue;
    const key = row.name.trim().toLowerCase();
    const peers = accepted.get(key) ?? [];
    const patterns = row.patterns.filter(pattern => pattern.trim());
    if (peers.some(peer => peer.patterns.filter(pattern => pattern.trim()).some(a => patterns.some(b => headerPatternsOverlap(a, b))))) disabled.add(row.id);
    else { peers.push(row); accepted.set(key, peers); }
  }
  return disabled.size ? rows.map(row => disabled.has(row.id) ? { ...row, enabled: false } : row) : rows;
}

export function randomLaneSuffix(): string { return crypto.randomUUID().replace(/-/g, '').slice(0, 8); }

export function copiedLaneValue(row: QuickRow, suffix?: string): string {
  if (row.operation === 'remove') return '';
  return suffix ? `${row.value}${row.value ? '-' : ''}${suffix}` : row.value;
}

export function copyQuickRow(rows: QuickRow[], id: string, value: string): { rows: QuickRow[]; copy: QuickRow } {
  if (rows.length >= 200) throw new Error('最多支持 200 行 Header。');
  const index = rows.findIndex(row => row.id === id);
  if (index < 0) throw new Error('原泳道已不存在，请重新打开复制。');
  const source = rows[index];
  const copy = { ...source, id: crypto.randomUUID(), enabled: true, value: source.operation === 'remove' ? '' : value, patterns: [...source.patterns], methods: [...source.methods] };
  const error = quickRowError(copy);
  if (error) throw new Error(error);
  return { rows: normalizeQuickRows([...rows.slice(0, index + 1), copy, ...rows.slice(index + 1)], [copy.id]), copy };
}

export function quickPatternSummary(row: QuickRow): string {
  const patterns = row.patterns.map(pattern => pattern.trim()).filter(Boolean);
  return patterns.includes('*://*/*') ? '所有 HTTP / HTTPS 网址' : patterns.join(' · ') || '尚未设置网址';
}
