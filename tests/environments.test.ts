import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captureEnvironment, createEnvironment, DEFAULT_ENVIRONMENT, deleteEnvironment,
  environmentId, MAX_ENVIRONMENTS, renameEnvironment, switchEnvironment, syncActiveEnvironment,
  type EnvironmentConfig,
} from '../src/lib/environments';
import { assertEnvironmentSaved, flushEnvironmentEditors, registerEnvironmentEditor } from '../src/lib/environmentBarrier';
import { createAutosaver } from '../src/lib/autosave';
import { emptyState, type AppState } from '../src/lib/model';
import { compileRules, parseImport, validateState } from '../src/lib/rules';

function configuredState(): AppState {
  return {
    ...emptyState(), revision: 7, enabled: false,
    rules: [{
      id: 'header', name: 'Lane', description: 'Keep these conditions', enabled: true,
      patterns: ['https://api.example.test/*', 'http://localhost:3000/*'], methods: ['POST'], scope: 'xhr', updatedAt: 123,
      headers: [
        { id: 'lane', name: 'x-lane', value: 'default', operation: 'set' },
        { id: 'remove', name: 'x-debug', value: '', operation: 'remove' },
      ],
    }],
    proxyEnabled: true,
    proxies: [{ id: 'proxy', source: 'https://assets.example.test/*', target: 'http://localhost:3000/default/*', enabled: false, methods: ['GET'], resourceTypes: ['main_frame', 'script'] }],
    mockEnabled: false,
    mocks: [{ id: 'mock', source: 'https://api.example.test/user', pageOrigin: 'https://app.example.test', enabled: true, methods: ['GET'], status: 201, delay: 25, body: '{"environment":"default"}', contentType: 'application/json' }],
    blockEnabled: false,
    blocks: [{ id: 'block', source: 'https://tracking.example.test/*', enabled: true, methods: [], resourceTypes: ['main_frame', 'ping'] }],
  };
}

function config(state: AppState, id = environmentId(state)): EnvironmentConfig {
  const environment = state.environments?.find(item => item.id === id);
  assert.ok(environment, `missing environment ${id}`);
  return environment.config;
}

function editModules(state: AppState, label: string): AppState {
  const next = structuredClone(state);
  next.enabled = !state.enabled;
  next.proxyEnabled = !state.proxyEnabled;
  next.mockEnabled = !state.mockEnabled;
  next.rules[0].headers[0].value = label;
  next.rules[0].patterns = [`https://${label}.example.test/*`];
  next.proxies![0].target = `http://localhost:3000/${label}/*`;
  next.mocks![0].body = JSON.stringify({ environment: label });
  return next;
}

test('legacy state stays implicit until create; capture includes only the three environment modules', () => {
  const legacy = emptyState();
  assert.equal(environmentId(legacy), DEFAULT_ENVIRONMENT);
  assert.equal(syncActiveEnvironment(legacy), legacy);
  assert.equal(switchEnvironment(legacy, DEFAULT_ENVIRONMENT), legacy);
  assert.deepEqual(captureEnvironment(legacy), {
    enabled: true, rules: [], proxies: [], proxyEnabled: true, mocks: [], mockEnabled: true,
  });
  const state = configuredState();
  assert.deepEqual(Object.keys(captureEnvironment(state)).sort(), ['enabled', 'mockEnabled', 'mocks', 'proxies', 'proxyEnabled', 'rules']);
  const created = createEnvironment(legacy, 'Development');
  assert.deepEqual(config(created, DEFAULT_ENVIRONMENT), captureEnvironment(legacy));
  assert.deepEqual(config(created), captureEnvironment(legacy));
  assert.doesNotThrow(() => validateState(created));
});

test('create preserves default configuration, row settings, revision and every combination of module flags', () => {
  for (const enabled of [false, true]) for (const proxyEnabled of [false, true]) for (const mockEnabled of [false, true]) {
    const original = { ...configuredState(), enabled, proxyEnabled, mockEnabled };
    const before = structuredClone(original);
    const created = createEnvironment(original, '  Development  ');
    assert.equal(created.environments!.length, 2);
    assert.equal(created.environments![0].id, DEFAULT_ENVIRONMENT);
    assert.equal(created.environments![1].name, 'Development');
    assert.match(environmentId(created), /^[a-zA-Z0-9-]{1,64}$/);
    assert.notEqual(environmentId(created), DEFAULT_ENVIRONMENT);
    assert.deepEqual(config(created, DEFAULT_ENVIRONMENT), captureEnvironment(before));
    assert.deepEqual(config(created), captureEnvironment(before));
    assert.deepEqual(captureEnvironment(created), captureEnvironment(before));
    assert.equal(created.revision, before.revision);
    assert.deepEqual(created.blocks, before.blocks);
    assert.equal(created.blockEnabled, before.blockEnabled);
    assert.deepEqual(original, before, 'creating an environment must not mutate the input');
    assert.doesNotThrow(() => validateState(created));
  }
});

test('snapshots and activated arrays are deeply independent, including nested Header and proxy conditions', () => {
  const created = createEnvironment(configuredState(), 'Development');
  const originalConfig = captureEnvironment(created);
  const savedDefault = config(created, DEFAULT_ENVIRONMENT);
  const savedDevelopment = config(created);
  savedDevelopment.rules[0].headers[0].value = 'snapshot edit';
  savedDevelopment.rules[0].patterns.push('https://extra.example.test/*');
  savedDevelopment.rules[0].methods.push('GET');
  savedDevelopment.proxies![0].resourceTypes.push('image');
  savedDevelopment.proxies![0].methods.push('HEAD');
  savedDevelopment.mocks![0].methods.push('POST');
  savedDevelopment.mocks![0].body = '{"edited":true}';
  assert.deepEqual(savedDefault, originalConfig);
  assert.deepEqual(captureEnvironment(created), originalConfig);

  const switched = switchEnvironment(created, DEFAULT_ENVIRONMENT);
  switched.rules[0].headers[0].value = 'live edit';
  switched.proxies![0].resourceTypes.push('font');
  switched.mocks![0].methods.push('PATCH');
  assert.deepEqual(config(switched, DEFAULT_ENVIRONMENT), originalConfig, 'activated rules must not alias their saved snapshot');
  assert.deepEqual(captureEnvironment(created), originalConfig);
});

test('switch saves outgoing edits in all three modules and restores each environment without reverting global blocks', () => {
  const original = configuredState();
  const created = createEnvironment(original, 'Development');
  const developmentId = environmentId(created);
  const editedDevelopment = editModules(created, 'development');
  editedDevelopment.blocks![0].source = 'https://global-change.example.test/*';
  editedDevelopment.blockEnabled = true;
  const developmentConfig = captureEnvironment(editedDevelopment);
  const switched = switchEnvironment(editedDevelopment, DEFAULT_ENVIRONMENT);
  assert.deepEqual(captureEnvironment(switched), captureEnvironment(original));
  assert.deepEqual(config(switched, developmentId), developmentConfig);
  assert.deepEqual(switched.blocks, editedDevelopment.blocks);
  assert.equal(switched.blockEnabled, true);

  const editedDefault = editModules(switched, 'new-default');
  const returned = switchEnvironment(editedDefault, developmentId);
  assert.deepEqual(captureEnvironment(returned), developmentConfig);
  assert.deepEqual(config(returned, DEFAULT_ENVIRONMENT), captureEnvironment(editedDefault));
  assert.deepEqual(returned.blocks, editedDevelopment.blocks);
  assert.equal(returned.blockEnabled, true);
  assert.equal(returned.revision, original.revision, 'only a committed save advances revision');
  assert.deepEqual(captureEnvironment(switchEnvironment(returned, DEFAULT_ENVIRONMENT)), captureEnvironment(editedDefault));
  assert.doesNotThrow(() => validateState(returned));
});

test('sync and creating another environment capture latest active edits without modifying inactive snapshots', () => {
  const first = createEnvironment(configuredState(), 'Development');
  const edited = editModules(first, 'edited');
  const before = structuredClone(edited);
  const synced = syncActiveEnvironment(edited);
  assert.deepEqual(config(synced), captureEnvironment(edited));
  assert.deepEqual(config(synced, DEFAULT_ENVIRONMENT), config(first, DEFAULT_ENVIRONMENT));
  assert.deepEqual(config(switchEnvironment(edited, environmentId(edited))), captureEnvironment(edited));
  const created = createEnvironment(edited, 'Staging');
  assert.equal(created.environments!.length, 3);
  assert.deepEqual(config(created), captureEnvironment(edited));
  assert.deepEqual(config(created, environmentId(first)), captureEnvironment(edited));
  assert.deepEqual(config(created, DEFAULT_ENVIRONMENT), config(first, DEFAULT_ENVIRONMENT));
  assert.notEqual(config(created), config(created, environmentId(first)));
  assert.deepEqual(edited, before);
});

test('deleting the active environment returns to default, retaining global blocks and other snapshots', () => {
  const first = createEnvironment(configuredState(), 'Development');
  const developmentId = environmentId(first);
  const active = createEnvironment(editModules(first, 'development'), 'Staging');
  active.blocks = [];
  active.blockEnabled = true;
  const before = structuredClone(active);
  const removed = deleteEnvironment(active, environmentId(active));
  assert.equal(environmentId(removed), DEFAULT_ENVIRONMENT);
  assert.deepEqual(captureEnvironment(removed), config(before, DEFAULT_ENVIRONMENT));
  assert.deepEqual(removed.environments!.map(item => item.id), [DEFAULT_ENVIRONMENT, developmentId]);
  assert.deepEqual(config(removed, developmentId), config(before, developmentId));
  assert.deepEqual(removed.blocks, []);
  assert.equal(removed.blockEnabled, true);
  assert.equal(removed.revision, before.revision);
  assert.deepEqual(active, before);
  const last = deleteEnvironment(removed, developmentId);
  assert.equal(last.environments!.length, 1);
  assert.equal(environmentId(last), DEFAULT_ENVIRONMENT);
  assert.doesNotThrow(() => validateState(last));
});

test('deleting an inactive environment leaves live unsynchronized edits and all module flags intact', () => {
  const first = createEnvironment(configuredState(), 'Development');
  const active = editModules(createEnvironment(first, 'Staging'), 'staging');
  const removed = deleteEnvironment(active, environmentId(first));
  assert.equal(environmentId(removed), environmentId(active));
  assert.deepEqual(captureEnvironment(removed), captureEnvironment(active));
  assert.deepEqual(removed.blocks, active.blocks);
  assert.equal(removed.blockEnabled, active.blockEnabled);
  assert.deepEqual(config(removed, DEFAULT_ENVIRONMENT), config(first, DEFAULT_ENVIRONMENT));
});

test('rename trims names, permits case-only self-renames and preserves identity, contents and active edits', () => {
  const state = editModules(createEnvironment(configuredState(), 'Development'), 'unsaved');
  const before = structuredClone(state);
  const renamed = renameEnvironment(state, environmentId(state), '  DEVELOPMENT  ');
  assert.deepEqual(renamed, { ...before, environments: before.environments!.map(item => item.id === environmentId(state) ? { ...item, name: 'DEVELOPMENT' } : item) });
  assert.deepEqual(state, before);
  const forty = renameEnvironment(renamed, environmentId(state), '界'.repeat(40));
  assert.equal(forty.environments![1].name.length, 40);
  assert.doesNotThrow(() => validateState(forty));
});

test('create and rename enforce blank, length and case-insensitive uniqueness constraints without mutation', () => {
  const first = createEnvironment(configuredState(), 'Development');
  const state = createEnvironment(first, 'Staging');
  const before = structuredClone(state);
  for (const name of ['', ' \t\n ', 'x'.repeat(41)]) {
    assert.throws(() => createEnvironment(state, name), /1–40/);
    assert.throws(() => renameEnvironment(state, environmentId(state), name), /1–40/);
  }
  for (const name of ['development', ' DEVELOPMENT ', '默认配置']) {
    assert.throws(() => createEnvironment(state, name), /名称已存在/);
    assert.throws(() => renameEnvironment(state, environmentId(state), name), /名称已存在/);
  }
  assert.throws(() => renameEnvironment(state, DEFAULT_ENVIRONMENT, 'Other'), /不能重命名或删除/);
  assert.throws(() => deleteEnvironment(state, DEFAULT_ENVIRONMENT), /不能重命名或删除/);
  assert.throws(() => switchEnvironment(state, 'missing'), /不存在/);
  assert.throws(() => renameEnvironment(state, 'missing', 'Other'), /不存在/);
  assert.throws(() => deleteEnvironment(state, 'missing'), /不存在/);
  assert.deepEqual(state, before);
});

test('the 20-environment limit includes the default and does not lose edits on rejected create', () => {
  assert.equal(MAX_ENVIRONMENTS, 20);
  let state = emptyState();
  for (let count = 1; count < 20; count++) state = createEnvironment(state, `Environment ${count}`);
  assert.equal(state.environments!.length, 20);
  assert.equal(new Set(state.environments!.map(item => item.id)).size, 20);
  assert.doesNotThrow(() => validateState(state));
  const before = structuredClone(state);
  assert.throws(() => createEnvironment(state, 'Overflow'), /20/);
  assert.deepEqual(state, before);
});

test('environment import round trips flags, conditions and independent rule IDs across snapshots', () => {
  const state = syncActiveEnvironment(editModules(createEnvironment(configuredState(), 'Development'), 'development'));
  const imported = parseImport(JSON.stringify(state));
  assert.deepEqual(imported, state);
  assert.equal(config(imported).rules[0].id, config(imported, DEFAULT_ENVIRONMENT).rules[0].id, 'row IDs may repeat in separate snapshots');
  assert.deepEqual(captureEnvironment(switchEnvironment(imported, DEFAULT_ENVIRONMENT)), config(state, DEFAULT_ENVIRONMENT));
  const longest = structuredClone(state);
  longest.environments![1].id = 'A'.repeat(64);
  longest.environments![1].name = '界'.repeat(40);
  longest.activeEnvironmentId = 'A'.repeat(64);
  assert.doesNotThrow(() => parseImport(JSON.stringify(longest)));
});

test('malformed imported environment metadata is rejected, including missing defaults and ambiguous identities', async t => {
  const cases: [string, (state: AppState) => void][] = [
    ['empty list', state => { state.environments = []; }],
    ['non-array list', state => { Object.assign(state, { environments: {} }); }],
    ['null entry', state => { Object.assign(state.environments!, { 1: null }); }],
    ['missing default', state => { state.environments = state.environments!.slice(1); }],
    ['missing active', state => { delete state.activeEnvironmentId; }],
    ['unknown active', state => { state.activeEnvironmentId = 'unknown'; }],
    ['active without environments', state => { delete state.environments; }],
    ['duplicate ID', state => { state.environments![1].id = DEFAULT_ENVIRONMENT; }],
    ['empty ID', state => { state.environments![1].id = ''; }],
    ['too-long ID', state => { state.environments![1].id = 'a'.repeat(65); }],
    ['unsafe ID', state => { state.environments![1].id = '../other'; }],
    ['numeric ID', state => { Object.assign(state.environments![1], { id: 1 }); }],
    ['empty name', state => { state.environments![1].name = ' \t '; }],
    ['too-long name', state => { state.environments![1].name = 'x'.repeat(41); }],
    ['non-string name', state => { Object.assign(state.environments![1], { name: null }); }],
    ['duplicate normalized name', state => { state.environments![0].name = 'Development'; state.environments![1].name = ' DEVELOPMENT '; }],
    ['null config', state => { Object.assign(state.environments![1], { config: null }); }],
    ['array config', state => { Object.assign(state.environments![1], { config: [] }); }],
    ['too many environments', state => {
      state.environments = Array.from({ length: 21 }, (_, index) => ({ id: index ? `env-${index}` : DEFAULT_ENVIRONMENT, name: `Name ${index}`, config: captureEnvironment(emptyState()) }));
      state.activeEnvironmentId = DEFAULT_ENVIRONMENT;
    }],
  ];
  for (const [name, corrupt] of cases) await t.test(name, () => {
    const state = createEnvironment(configuredState(), 'Development');
    corrupt(state);
    assert.throws(() => validateState(state));
    assert.throws(() => parseImport(JSON.stringify(state)));
  });
});

test('inactive snapshots are fully validated even when their module switches are off', async t => {
  const cases: [string, (value: EnvironmentConfig) => void, RegExp][] = [
    ['Header flag', value => { Object.assign(value, { enabled: 'false' }); }, /格式或版本/],
    ['proxy flag', value => { Object.assign(value, { proxyEnabled: 0 }); }, /代理开关/],
    ['Mock flag', value => { Object.assign(value, { mockEnabled: null }); }, /网络工具开关/],
    ['missing rules', value => { Object.assign(value, { rules: undefined }); }, /格式或版本/],
    ['duplicate Header rule ID', value => { value.rules.push(structuredClone(value.rules[0])); }, /ID 重复/],
    ['duplicate Header entry ID', value => { value.rules[0].headers[1].id = value.rules[0].headers[0].id; }, /ID 无效或重复/],
    ['Header newline', value => { value.rules[0].headers[0].value = 'bad\r\nvalue'; }, /Header 值/],
    ['Header pattern', value => { value.rules[0].patterns = ['not a URL']; }, /URL/],
    ['too many Header rules', value => { value.rules = Array.from({ length: 201 }, (_, index) => ({ ...structuredClone(value.rules[0]), id: `rule-${index}` })); }, /200/],
    ['duplicate proxy ID', value => { value.proxies!.push(structuredClone(value.proxies![0])); }, /代理格式/],
    ['proxy target', value => { value.proxies![0].target = 'file:///private/file.js'; }, /HTTP/],
    ['proxy resource type', value => { value.proxies![0].resourceTypes = []; }, /代理格式/],
    ['duplicate Mock ID', value => { value.mocks!.push(structuredClone(value.mocks![0])); }, /规则 ID/],
    ['Mock origin', value => { value.mocks![0].pageOrigin = 'https://app.example.test/path'; }, /生效页面/],
    ['Mock body', value => { value.mocks![0].body = '{unfinished'; }, /JSON/],
    ['Mock body size', value => { value.mocks![0].contentType = 'text/plain'; value.mocks![0].body = 'x'.repeat(100_001); }, /10 万/],
  ];
  for (const [name, corrupt, expected] of cases) await t.test(name, () => {
    const state = createEnvironment(configuredState(), 'Development');
    const inactive = config(state, DEFAULT_ENVIRONMENT);
    inactive.enabled = inactive.proxyEnabled = inactive.mockEnabled = false;
    corrupt(inactive);
    assert.throws(() => validateState(state), expected);
    assert.throws(() => parseImport(JSON.stringify(state)), expected);
  });
});

test('inactive proxy snapshots reject self and multi-rule wildcard cycles; separate environments do not form a cycle', () => {
  const state = createEnvironment(configuredState(), 'Development');
  const proxy = config(state, DEFAULT_ENVIRONMENT).proxies![0];
  proxy.enabled = true;
  proxy.source = 'https://a.example.test/*';
  proxy.target = 'https://a.example.test/*';
  assert.throws(() => parseImport(JSON.stringify(state)), /循环/);
  proxy.target = 'https://b.example.test/*';
  config(state, DEFAULT_ENVIRONMENT).proxies!.push({ ...structuredClone(proxy), id: 'back', source: 'https://b.example.test/*', target: 'https://a.example.test/*' });
  assert.throws(() => parseImport(JSON.stringify(state)), /循环/);

  config(state, DEFAULT_ENVIRONMENT).proxies!.pop();
  const active = config(state);
  active.proxies = [{ ...structuredClone(proxy), source: 'https://b.example.test/*', target: 'https://a.example.test/*' }];
  const imported = parseImport(JSON.stringify(state));
  const defaultState = switchEnvironment(imported, DEFAULT_ENVIRONMENT);
  assert.doesNotThrow(() => compileRules(defaultState));
  // Make the active fields agree with the imported development snapshot before testing its direction.
  const development = { ...imported, ...captureEnvironment(active) };
  assert.doesNotThrow(() => compileRules(development));
  assert.equal(compileRules(defaultState).find(rule => rule.action.type === 'redirect')!.action.redirect!.regexSubstitution, 'https://b.example.test/\\1');
  assert.equal(compileRules(development).find(rule => rule.action.type === 'redirect')!.action.redirect!.regexSubstitution, 'https://a.example.test/\\1');
});

test('switch projects only allowed modules from imported snapshots, ignoring nested environments and blocks', () => {
  const state = createEnvironment(configuredState(), 'Development');
  Object.assign(config(state, DEFAULT_ENVIRONMENT), {
    version: 99, revision: 999, blocks: [], blockEnabled: true,
    activeEnvironmentId: 'injected', environments: [{ id: 'injected' }],
  });
  const imported = parseImport(JSON.stringify(state));
  const switched = switchEnvironment(imported, DEFAULT_ENVIRONMENT);
  assert.equal(switched.version, 1);
  assert.equal(switched.revision, state.revision);
  assert.equal(environmentId(switched), DEFAULT_ENVIRONMENT);
  assert.deepEqual(switched.environments!.map(item => item.id), state.environments!.map(item => item.id));
  assert.deepEqual(switched.blocks, state.blocks);
  assert.equal(switched.blockEnabled, false);
});

test('aggregate environment size and import size limits reject oversized data without confusing per-Mock limits', () => {
  const state = createEnvironment(configuredState(), 'Development');
  for (const environment of state.environments!) {
    environment.config.mocks = Array.from({ length: 8 }, (_, index) => ({
      ...structuredClone(state.mocks![0]), id: `mock-${index}`, contentType: 'text/plain', body: 'x'.repeat(90_000),
    }));
  }
  assert.ok(JSON.stringify(state).length < 2_000_000);
  assert.doesNotThrow(() => parseImport(JSON.stringify(state)));
  state.environments!.push({ id: 'third', name: 'Third', config: structuredClone(config(state, DEFAULT_ENVIRONMENT)) });
  assert.throws(() => validateState(state), /环境套装内容过大/);
  assert.throws(() => parseImport(JSON.stringify(state)), /配置文件过大/);

  const small = JSON.stringify(createEnvironment(emptyState(), 'Development'));
  const exactlyAtLimit = small + ' '.repeat(2_000_000 - small.length);
  assert.doesNotThrow(() => parseImport(exactlyAtLimit));
  assert.throws(() => parseImport(exactlyAtLimit + ' '), /配置文件过大/);
  assert.throws(() => parseImport('{"environments":'), /有效的 JSON/);
});

test('environment barrier waits for all editors, drains coalesced edits, and ignores unregistered editors', async t => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const saved: string[] = [];
  const saver = createAutosaver<string>(async value => {
    if (value === 'first') await gate;
    saved.push(value);
  });
  void saver.enqueue('first');
  void saver.enqueue('superseded');
  void saver.enqueue('latest');
  let mockFlushed = false;
  t.after(registerEnvironmentEditor(() => saver.flush()));
  t.after(registerEnvironmentEditor(async () => { mockFlushed = true; }));
  const unregister = registerEnvironmentEditor(async () => { assert.fail('unmounted editor was called'); });
  unregister();
  let switched = false;
  const pending = flushEnvironmentEditors().then(() => { switched = true; });
  await Promise.resolve();
  assert.equal(mockFlushed, true);
  assert.equal(switched, false);
  assert.deepEqual(saved, []);
  release();
  await pending;
  assert.deepEqual(saved, ['first', 'latest']);
  assert.equal(switched, true);
});

test('loading, invalid drafts and failed draft writes block environment mutation until corrected', async t => {
  let ready = false, dirty = false, draftWriteFails = false, mutationCount = 0;
  t.after(registerEnvironmentEditor(async () => {
    if (draftWriteFails) throw new Error('draft quota exceeded');
    assertEnvironmentSaved(ready, dirty);
  }));
  const mutate = async () => { await flushEnvironmentEditors(); mutationCount++; };
  await assert.rejects(mutate(), /正在加载/);
  ready = true; dirty = true;
  await assert.rejects(mutate(), /未保存或无效/);
  dirty = false; draftWriteFails = true;
  await assert.rejects(mutate(), /draft quota/);
  assert.equal(mutationCount, 0);
  draftWriteFails = false;
  await mutate();
  assert.equal(mutationCount, 1);
});
