import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headerPatternsOverlap } from '../src/lib/headerMatching';
import { copiedLaneValue, copyQuickRow, createQuickRow, normalizeQuickRows, quickRowError, randomLaneSuffix, rowsFromState, stateFromRows } from '../src/lib/quick';
import { compileRules, parseImport, patternToRegex } from '../src/lib/rules';
import { createRule, emptyState } from '../src/lib/model';
import { createProxy } from '../src/lib/proxy';

const lane = (patterns = ['https://example.com/api/*'], value = 'feature-dev') => ({ ...createQuickRow(), name: 'x-swimlane', patterns, value });

test('URL intersection follows scheme, host boundaries, ports, path case and query globs', () => {
  const cases: [string, string, boolean][] = [
    ['*://*/*', 'https://api.example.com/api/*', true],
    ['*://*.EXAMPLE.com/api/*', 'https://example.com/api/user', true],
    ['*://*.example.com/*', 'https://a.b.example.com:8080/*', true],
    ['https://*.example.com/*', 'https://*.api.example.com/*', true],
    ['https://*.example.com/*', 'https://notexample.com/*', false],
    ['https://example.com/*', 'https://example.com.evil.com/*', false],
    ['http://example.com/*', 'https://example.com/*', false],
    ['http://localhost/*', 'http://localhost:3000/*', true],
    ['http://localhost:3000/*', 'http://localhost:3001/*', false],
    ['https://example.com/api/*', 'https://example.com/API/*', false],
    ['https://example.com/api/*', 'https://example.com/assets/*', false],
    ['https://example.com/a*b/c', 'https://example.com/ab*/c', true],
    ['https://example.com/*a', 'https://example.com/*b', false],
    ['https://example.com/a*bc', 'https://example.com/ab*c', true],
    ['https://example.com/a*b', 'https://example.com/ac*d', false],
    ['https://example.com/?env=*', 'https://example.com/?env=dev', true],
    ['https://example.com/?env=a', 'https://example.com/?env=b', false],
    ['https://example.com', 'https://example.com/', true],
    ['https://example.com?env=*', 'https://example.com/?env=dev', true],
  ];
  for (const [a, b, expected] of cases) {
    assert.equal(headerPatternsOverlap(a, b), expected, `${a} vs ${b}`);
    assert.equal(headerPatternsOverlap(b, a), expected, `symmetric: ${a} vs ${b}`);
  }
  assert.throws(() => headerPatternsOverlap('bad-url', '*://*/*'), /URL/);
});

test('glob intersection agrees with exhaustive short path witnesses and terminates on wildcard-heavy input', () => {
  const words = ['', 'a', 'b'];
  for (let length = 2; length <= 6; length++) {
    for (const prefix of words.filter(word => word.length === length - 1)) words.push(`${prefix}a`, `${prefix}b`);
  }
  const globs = ['', '*', 'a', 'b', 'a*', '*b', '*a*', 'a*b', 'ab*', 'a*b*', '*a*b', 'b*a'];
  for (const a of globs) for (const b of globs) {
    const patternA = `https://example.com/${a}`, patternB = `https://example.com/${b}`;
    const reA = new RegExp(patternToRegex(patternA)), reB = new RegExp(patternToRegex(patternB));
    const witness = words.some(word => reA.test(`https://example.com/${word}`) && reB.test(`https://example.com/${word}`));
    assert.equal(headerPatternsOverlap(patternA, patternB), witness, `${a} / ${b}`);
  }
  assert.equal(headerPatternsOverlap(`https://example.com/${'*a'.repeat(100)}b`, `https://example.com/${'*a'.repeat(100)}c`), false);
});

test('activating a lane disables only overlapping same-key peers, including case and remove operations', () => {
  const original = lane();
  const selected = { ...lane(), name: 'X-Swimlane', value: 'new', operation: 'remove' as const };
  const differentKey = { ...lane(), name: 'x-env' };
  const differentSite = lane(['https://other.example.com/*']);
  const differentPath = lane(['https://example.com/assets/*']);
  const differentMethod = { ...lane(), methods: ['POST'], scope: 'xhr' as const };
  const rows = [original, selected, differentKey, differentSite, differentPath, differentMethod];
  const next = normalizeQuickRows(rows, [selected.id]);
  assert.deepEqual(next.map(row => row.enabled), [false, true, true, true, true, false]);
  assert.ok(rows.every(row => row.enabled), 'input rows are immutable');
  assert.deepEqual(next.map(row => row.value), rows.map(row => row.value));
});

test('multiple URL alternatives conflict on any overlap; disabled and unfinished drafts do not displace valid lanes', () => {
  const original = lane();
  const other = lane(['https://elsewhere.test/*', 'https://example.com/api/user']);
  const next = normalizeQuickRows([original, other], [other.id]);
  assert.equal(next[0].enabled, false);
  for (const draft of [{ ...other, enabled: false }, { ...other, patterns: ['unfinished'] }, { ...other, value: '\r\n' }, { ...other, name: '' }]) {
    assert.equal(normalizeQuickRows([original, draft], [draft.id])[0].enabled, true);
  }
});

test('copy preserves settings and order, activates the new lane, and never changes other modules', () => {
  const source = { ...lane(), methods: ['POST'], scope: 'xhr' as const };
  const unrelated = lane(['https://other.test/*']);
  const { rows, copy } = copyQuickRow([source, unrelated], source.id, copiedLaneValue(source, '1234abcd'));
  assert.deepEqual(rows.map(row => row.id), [source.id, copy.id, unrelated.id]);
  assert.deepEqual(rows.map(row => row.enabled), [false, true, true]);
  assert.equal(copy.value, 'feature-dev-1234abcd');
  assert.deepEqual(copy.patterns, source.patterns); assert.notEqual(copy.patterns, source.patterns);
  assert.deepEqual(copy.methods, ['POST']); assert.notEqual(copy.methods, source.methods);
  assert.equal(copy.scope, 'xhr'); assert.equal(source.enabled, true);
  const state = { ...emptyState(), proxies: [{ ...createProxy(), source: 'https://assets.test/app.js', target: 'http://localhost:3000/app.js' }], proxyEnabled: false };
  const saved = stateFromRows(state, rows);
  assert.deepEqual(saved.proxies, state.proxies); assert.equal(saved.proxyEnabled, false);
  assert.equal(compileRules(saved).filter(rule => rule.action.requestHeaders?.[0].value === source.value).length, 1, 'only the unrelated site keeps the old value');
  const switched = normalizeQuickRows(rows.map(row => row.id === source.id ? { ...row, enabled: true } : row), [source.id]);
  assert.deepEqual(switched.map(row => row.enabled), [true, false, true]);
});

test('copy can retain the value, copy disabled rows, and honors remove and length/row limits', () => {
  const source = { ...lane(), enabled: false };
  assert.equal(copyQuickRow([source], source.id, copiedLaneValue(source)).copy.value, source.value);
  assert.equal(copyQuickRow([source], source.id, source.value).copy.enabled, true);
  const remove = { ...source, operation: 'remove' as const };
  assert.equal(copiedLaneValue(remove, '12345678'), '');
  assert.equal(copyQuickRow([remove], remove.id, 'ignored').copy.value, '');
  const long = { ...source, value: 'a'.repeat(4096) };
  assert.match(quickRowError({ ...long, value: copiedLaneValue(long, '12345678') })!, /4096/);
  assert.throws(() => copyQuickRow([long], long.id, copiedLaneValue(long, '12345678')), /4096/);
  assert.equal(copyQuickRow([long], long.id, long.value).copy.value.length, 4096);
  assert.throws(() => copyQuickRow(Array.from({ length: 200 }, () => lane()), source.id, 'new'), /200/);
  assert.throws(() => copyQuickRow([], source.id, 'new'), /不存在/);
  const suffixes = Array.from({ length: 100 }, randomLaneSuffix);
  assert.ok(suffixes.every(suffix => /^[0-9a-f]{8}$/.test(suffix)));
  assert.equal(new Set(suffixes).size, suffixes.length);
  assert.equal(copiedLaneValue({ ...source, value: '' }, '12345678'), '12345678');
});

test('import/reload preserve exclusivity and legacy grouped headers retain unrelated settings', () => {
  const group = createRule(); group.name = 'Legacy'; group.patterns = ['https://example.com/api/*'];
  group.headers = [{ id: 'first', name: 'x-swimlane', value: 'old', operation: 'set' }, { id: 'second', name: 'x-env', value: 'staging', operation: 'set' }];
  const state = { ...emptyState(), rules: [group] };
  const old = rowsFromState(state);
  const imported = [lane(), lane()];
  const rows = normalizeQuickRows([...old, ...imported], imported.map(row => row.id).reverse());
  assert.deepEqual(rows.map(row => row.enabled), [false, true, false, true]);
  const exported = JSON.stringify(stateFromRows(state, rows));
  assert.deepEqual(rowsFromState(parseImport(exported)), rows);
  assert.equal(normalizeQuickRows(rows), rows, 'normalization is idempotent');
  const legacyDuplicates = [lane(), lane()];
  assert.deepEqual(normalizeQuickRows(legacyDuplicates).map(row => row.enabled), [true, false]);
});
