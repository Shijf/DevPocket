import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, type EngineAdapter } from '../src/lib/engine';
import {
  captureEnvironment, createEnvironment, DEFAULT_ENVIRONMENT, deleteEnvironment,
  environmentId, renameEnvironment, switchEnvironment,
} from '../src/lib/environments';
import { assertEnvironmentSaved, flushEnvironmentEditors, registerEnvironmentEditor } from '../src/lib/environmentBarrier';
import { emptyState, type AppState } from '../src/lib/model';
import { scopedMockState } from '../src/lib/messagePolicy';
import { runtimeMocks } from '../src/lib/networkDebug';
import { compileRules } from '../src/lib/rules';

type DnrRule = chrome.declarativeNetRequest.Rule;
const PAGE_ORIGIN = 'https://app.example.test';

function networkState(label: string): AppState {
  return {
    ...emptyState(), enabled: true, proxyEnabled: true, mockEnabled: true, blockEnabled: true,
    rules: [{
      id: 'header', name: 'Environment Header', description: '', enabled: true, updatedAt: 123,
      patterns: ['https://api.example.test/*'], methods: [], scope: 'all',
      headers: [{ id: 'entry', name: 'x-environment', value: label, operation: 'set' }],
    }],
    proxies: [{ id: 'proxy', source: 'https://assets.example.test/*', target: `http://localhost:3000/${label}/*`, enabled: true, methods: ['GET'], resourceTypes: ['main_frame', 'script'] }],
    mocks: [{ id: 'mock', source: 'https://api.example.test/user', pageOrigin: PAGE_ORIGIN, enabled: true, methods: ['GET'], status: 200, delay: 0, contentType: 'application/json', body: JSON.stringify({ environment: label }) }],
    blocks: [{ id: 'block', source: 'https://tracking.example.test/*', enabled: true, methods: [], resourceTypes: ['main_frame', 'ping'] }],
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  let stored = emptyState();
  let active: DnrRule[] = [];
  const flags = { dnrFailures: 0, storageFailures: 0, capturingSupported: true };
  const hooks: { beforeWrite?: (state: AppState) => Promise<void> } = {};
  const updates: { rules: DnrRule[]; oldIds: number[] }[] = [];
  const writes: AppState[] = [];
  const regexChecks: { regex: string; capturing: boolean }[] = [];
  const events: string[] = [];
  const adapter: EngineAdapter = {
    read: async () => structuredClone(stored),
    write: async value => {
      writes.push(structuredClone(value)); events.push('write');
      await hooks.beforeWrite?.(structuredClone(value));
      if (flags.storageFailures > 0) { flags.storageFailures--; throw new Error('storage failed'); }
      stored = structuredClone(value);
    },
    getRules: async () => structuredClone(active),
    updateRules: async (rules, oldIds) => {
      updates.push({ rules: structuredClone(rules), oldIds: [...oldIds] }); events.push('dnr');
      // Model atomic remove/add semantics. Simply replacing the whole array would hide missing removals.
      const removed = new Set(oldIds);
      const next = [...active.filter(rule => !removed.has(rule.id)), ...structuredClone(rules)];
      if (new Set(next.map(rule => rule.id)).size !== next.length) throw new Error('duplicate DNR ID');
      if (flags.dnrFailures > 0) { flags.dnrFailures--; throw new Error('browser rejected'); }
      active = next;
    },
    supportsRegex: async (regex, capturing) => {
      regexChecks.push({ regex, capturing: !!capturing });
      return !capturing || flags.capturingSupported;
    },
  };
  return {
    engine: createEngine(adapter), adapter, flags, hooks, updates, writes, events, regexChecks,
    stored: () => structuredClone(stored), active: () => structuredClone(active),
    resetTrace() { updates.length = 0; writes.length = 0; events.length = 0; regexChecks.length = 0; },
  };
}

type Fixture = ReturnType<typeof fixture>;

async function committedEnvironments(f: Fixture) {
  const original = await f.engine.save(networkState('default'));
  const created = await f.engine.save(createEnvironment(original, 'Development'));
  const active = await f.engine.save({ ...created, ...captureEnvironment(networkState('development')) });
  f.resetTrace();
  return active;
}

function assertCommitted(f: Fixture, state: AppState) {
  assert.deepEqual(f.stored(), state, 'persisted metadata and all modules must agree with the commit');
  assert.deepEqual(f.active(), compileRules(state), 'effective DNR must agree with the commit');
  assert.deepEqual(scopedMockState(f.stored(), PAGE_ORIGIN), scopedMockState(state, PAGE_ORIGIN));
}

// Exercise the actual extension storage message path against the real engine. No browser/server is used.
async function connectStorage(t: TestContext, f: Fixture, beforeSave?: () => Promise<void>) {
  const messages: { type: string; state?: AppState }[] = [];
  const descriptors = new Map(['chrome', 'location'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { protocol: 'chrome-extension:' } });
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: {
    runtime: {
      id: 'environment-test',
      sendMessage: async (request: { type: string; state?: AppState }) => {
        messages.push(structuredClone(request));
        try {
          if (request.type === 'state:read') return { ok: true, state: await f.engine.read() };
          assert.equal(request.type, 'state:save');
          assert.ok(request.state);
          await beforeSave?.();
          return { ok: true, state: await f.engine.save(request.state) };
        } catch (error) { return { ok: false, error: (error as Error).message }; }
      },
    },
  } });
  const storage = await import('../src/lib/storage');
  assert.equal(storage.isExtension, true);
  return { ...storage, messages };
}

test('DNR adapter preserves unremoved rules and rejects collisions atomically, so missing rollback removals cannot pass', async () => {
  const f = fixture();
  const rules = compileRules(networkState('default'));
  await f.adapter.updateRules(rules, []);
  const extra = { ...structuredClone(rules[0]), id: 99 };
  await f.adapter.updateRules([extra], [rules[0].id]);
  assert.deepEqual(f.active(), [...rules.slice(1), extra]);
  const before = f.active();
  await assert.rejects(f.adapter.updateRules([rules[1]], []), /duplicate DNR ID/);
  assert.deepEqual(f.active(), before);
  await assert.rejects(f.adapter.updateRules([extra, extra], [99]), /duplicate DNR ID/);
  assert.deepEqual(f.active(), before, 'invalid additions must not partially apply removals');
  await f.adapter.updateRules([], before.map(rule => rule.id));
  assert.deepEqual(f.active(), []);
});

test('creating an environment commits independent default and active snapshots without changing effective rules or flags', async () => {
  const f = fixture();
  const original = await f.engine.save({ ...networkState('default'), enabled: false, proxyEnabled: true, mockEnabled: false });
  const rulesBefore = f.active();
  f.resetTrace();
  const saved = await f.engine.save(createEnvironment(original, 'Development'));
  assert.equal(saved.revision, original.revision + 1);
  assert.notEqual(environmentId(saved), DEFAULT_ENVIRONMENT);
  assert.deepEqual(saved.environments!.map(item => item.config), [captureEnvironment(original), captureEnvironment(original)]);
  assert.deepEqual(f.active(), rulesBefore);
  assert.deepEqual(f.events, ['dnr', 'write']);
  assert.equal(f.writes.length, 1);
  assertCommitted(f, saved);
  saved.environments![1].config.rules[0].headers[0].value = 'mutated caller copy';
  assert.equal(f.stored().environments![1].config.rules[0].headers[0].value, 'default');
});

test('switch applies only selected Header/proxy rules, preserves global blocks, and publishes only selected origin-scoped Mock data', async () => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const oldRules = f.active();
  const target = switchEnvironment(before, DEFAULT_ENVIRONMENT);
  const saved = await f.engine.save(target);
  assert.equal(saved.revision, before.revision + 1);
  assert.equal(saved.activeEnvironmentId, DEFAULT_ENVIRONMENT);
  assert.deepEqual(saved.blocks, before.blocks);
  assert.equal(saved.blockEnabled, true);
  assert.deepEqual(f.events, ['dnr', 'write']);
  assert.deepEqual(f.updates[0].oldIds, oldRules.map(rule => rule.id));
  assert.equal(new Set(f.active().map(rule => rule.id)).size, f.active().length);
  assert.deepEqual(f.active().map(rule => rule.action.type), ['modifyHeaders', 'redirect', 'block']);
  assert.equal(f.active()[0].action.requestHeaders![0].value, 'default');
  assert.equal(f.active()[1].action.redirect!.regexSubstitution, 'http://localhost:3000/default/\\1');
  assert.deepEqual(f.active()[2], oldRules[2]);
  assert.ok(f.active()[0].condition.resourceTypes!.includes('main_frame' as chrome.declarativeNetRequest.ResourceType));
  assert.ok(f.regexChecks.some(check => check.capturing));
  const pageState = scopedMockState(await f.engine.read(), PAGE_ORIGIN);
  assert.deepEqual(pageState.rules, []);
  assert.equal(pageState.environments, undefined);
  assert.deepEqual(pageState.mocks!.map(row => row.body), ['{"environment":"default"}']);
  assert.deepEqual(runtimeMocks(saved, 'https://unrelated.example.test'), []);
  assertCommitted(f, saved);
});

test('switch restores all three disabled module flags while leaving block rules active', async () => {
  const f = fixture();
  const paused = await f.engine.save({ ...networkState('default'), enabled: false, proxyEnabled: false, mockEnabled: false });
  const created = await f.engine.save(createEnvironment(paused, 'Development'));
  const enabled = await f.engine.save({ ...created, ...captureEnvironment(networkState('development')) });
  assert.equal(f.active().length, 3);
  assert.equal(runtimeMocks(enabled, PAGE_ORIGIN).length, 1);
  const restored = await f.engine.save(switchEnvironment(enabled, DEFAULT_ENVIRONMENT));
  assert.deepEqual([restored.enabled, restored.proxyEnabled, restored.mockEnabled], [false, false, false]);
  assert.deepEqual(f.active().map(rule => rule.action.type), ['block']);
  assert.deepEqual(runtimeMocks(restored, PAGE_ORIGIN), []);
  assert.deepEqual(restored.blocks, enabled.blocks);
  assertCommitted(f, restored);
});

test('DNR failure during switch preserves revision, active identity, snapshots, flags and Mock responses; queue recovers', async () => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const target = { ...switchEnvironment(before, DEFAULT_ENVIRONMENT), enabled: false, proxyEnabled: false, mockEnabled: false };
  f.flags.dnrFailures = 1;
  await assert.rejects(f.engine.save(target), /browser rejected/);
  assert.deepEqual(f.events, ['dnr']);
  assert.equal(f.writes.length, 0);
  assertCommitted(f, before);
  assert.deepEqual(await f.engine.read(), before);
  assert.deepEqual(runtimeMocks(f.stored(), PAGE_ORIGIN).map(row => row.body), ['{"environment":"development"}']);
  const retried = await f.engine.save(target);
  assert.equal(retried.revision, before.revision + 1);
  assertCommitted(f, retried);
});

test('storage failure rolls DNR back before queued reads observe the old environment metadata and Mock state', async () => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const oldRules = f.active();
  const target = { ...switchEnvironment(before, DEFAULT_ENVIRONMENT), enabled: false, proxyEnabled: false, mockEnabled: false };
  const writing = deferred(), releaseWrite = deferred();
  f.hooks.beforeWrite = async () => { writing.resolve(); await releaseWrite.promise; };
  f.flags.storageFailures = 1;
  const saving = f.engine.save(target);
  const rejected = assert.rejects(saving, /storage failed/);
  await writing.promise;
  assert.deepEqual(f.active(), compileRules(target), 'DNR is applied before attempting persistence');
  assert.deepEqual(f.active().map(rule => rule.action.type), ['block']);
  assert.notDeepEqual(f.active().map(rule => rule.id), oldRules.map(rule => rule.id), 'rollback must remove the new rule IDs, not assume IDs stayed the same');
  assert.deepEqual(f.stored(), before, 'Mock data and environment metadata are not published before the write succeeds');
  let readFinished = false;
  const queuedRead = f.engine.read().then(value => { readFinished = true; return value; });
  await Promise.resolve();
  assert.equal(readFinished, false);
  releaseWrite.resolve();
  await rejected;
  assert.deepEqual(await queuedRead, before);
  assert.deepEqual(f.events, ['dnr', 'write', 'dnr']);
  assert.equal(f.writes.length, 1);
  assert.deepEqual(f.updates[0], { rules: compileRules(target), oldIds: oldRules.map(rule => rule.id) });
  assert.deepEqual(f.updates[1], { rules: oldRules, oldIds: compileRules(target).map(rule => rule.id) });
  assertCommitted(f, before);
  assert.deepEqual(runtimeMocks(f.stored(), PAGE_ORIGIN).map(row => row.body), ['{"environment":"development"}']);
  delete f.hooks.beforeWrite;
  const retried = await f.engine.save(target);
  assert.equal(retried.revision, before.revision + 1);
  assertCommitted(f, retried);
});

test('failed create, rename and active delete never persist partial environment metadata', async t => {
  const operations: [string, (state: AppState) => AppState][] = [
    ['create', state => createEnvironment(state, 'Staging')],
    ['rename', state => renameEnvironment(state, environmentId(state), 'Renamed')],
    ['delete active', state => deleteEnvironment(state, environmentId(state))],
  ];
  for (const [name, update] of operations) await t.test(name, async () => {
    const f = fixture();
    const before = await committedEnvironments(f);
    f.flags.storageFailures = 1;
    await assert.rejects(f.engine.save(update(before)), /storage failed/);
    assert.deepEqual(f.events, ['dnr', 'write', 'dnr']);
    assertCommitted(f, before);
    const saved = await f.engine.save(update(before));
    assert.equal(saved.revision, before.revision + 1);
    if (name === 'delete active') {
      assert.equal(saved.activeEnvironmentId, DEFAULT_ENVIRONMENT);
      assert.deepEqual(saved.environments!.map(item => item.id), [DEFAULT_ENVIRONMENT]);
      assert.equal(f.active()[0].action.requestHeaders![0].value, 'default');
      assert.deepEqual(runtimeMocks(saved, PAGE_ORIGIN).map(row => row.body), ['{"environment":"default"}']);
    }
    assert.deepEqual(saved.blocks, before.blocks);
    assertCommitted(f, saved);
  });
});

test('switch rejects unsupported capturing regex before changing DNR, storage or Mock state', async () => {
  const f = fixture();
  const before = await committedEnvironments(f);
  f.flags.capturingSupported = false;
  await assert.rejects(f.engine.save(switchEnvironment(before, DEFAULT_ENVIRONMENT)), /浏览器无法编译/);
  assert.ok(f.regexChecks.some(check => check.capturing));
  assert.deepEqual(f.events, []);
  assertCommitted(f, before);
});

test('invalid inactive environment configuration rejects the whole commit before any DNR or storage operation', async () => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const invalid = structuredClone(before);
  invalid.environments![0].config.mocks![0].body = '{invalid';
  await assert.rejects(f.engine.save(invalid), /JSON/);
  assert.deepEqual(f.events, []);
  assert.deepEqual(f.regexChecks, []);
  assertCommitted(f, before);
});

test('names normalized from imported whitespace cannot create duplicate environments or reach DNR', async t => {
  const operations: [string, (state: AppState) => AppState][] = [
    ['create duplicate', state => createEnvironment(state, 'development')],
    ['rename duplicate', state => renameEnvironment(state, environmentId(state), 'development')],
  ];
  for (const [name, update] of operations) await t.test(name, async () => {
    const f = fixture();
    const initial = await committedEnvironments(f);
    initial.environments![1].name = ' Development ';
    const imported = await f.engine.save(initial);
    const before = name === 'rename duplicate' ? await f.engine.save(createEnvironment(imported, 'Staging')) : imported;
    f.resetTrace();
    // Imported names retain their whitespace, so the helper must normalize both
    // names and report the duplicate before the engine sees an invalid state.
    await assert.rejects(async () => f.engine.save(update(before)), /环境名称已存在/);
    assert.deepEqual(f.events, []);
    assert.deepEqual(f.regexChecks, []);
    assertCommitted(f, before);
  });
});

test('concurrent switch and stale module save cannot overwrite the selected environment', async () => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const staleEdit = { ...before, ...captureEnvironment(networkState('late-development-edit')) };
  const results = await Promise.allSettled([
    f.engine.save(switchEnvironment(before, DEFAULT_ENVIRONMENT)),
    f.engine.save(staleEdit),
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  if (results[1].status === 'rejected') assert.match(results[1].reason.message, /其他窗口/);
  assert.equal(f.writes.length, 1);
  const current = await f.engine.read();
  assert.equal(current.activeEnvironmentId, DEFAULT_ENVIRONMENT);
  assert.equal(current.rules[0].headers[0].value, 'default');
  assert.equal(current.environments![1].config.rules[0].headers[0].value, 'development');
  assertCommitted(f, current);
});

test('startup restore uses persisted active rules and Mock state without merging snapshots or rewriting metadata', async () => {
  const f = fixture();
  const before = await committedEnvironments(f);
  await f.adapter.updateRules([], f.active().map(rule => rule.id));
  f.resetTrace();
  const restored = await f.engine.restore();
  assert.deepEqual(restored, before);
  assert.deepEqual(f.events, ['dnr']);
  assert.equal(f.writes.length, 0);
  assertCommitted(f, before);
  assert.equal(f.active()[0].action.requestHeaders![0].value, 'development');
});

test('saveModule merges concurrent Header, proxy and Mock edits before switching, preserving global blocks and default', async t => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const storage = await connectStorage(t, f);
  const activeId = environmentId(before);
  const edited = networkState('edited');
  const results = await Promise.all([
    storage.saveModule(state => ({ ...state, rules: edited.rules, enabled: false }), activeId),
    storage.saveModule(state => ({ ...state, proxies: edited.proxies, proxyEnabled: false }), activeId),
    storage.saveModule(state => ({ ...state, mocks: edited.mocks, mockEnabled: false }), activeId),
    storage.saveModule(state => switchEnvironment(state, DEFAULT_ENVIRONMENT), activeId),
  ]);
  assert.deepEqual(results.map(state => state.revision), [before.revision + 1, before.revision + 2, before.revision + 3, before.revision + 4]);
  const saved = results[3];
  assert.deepEqual(saved.environments![1].config, { ...captureEnvironment(edited), enabled: false, proxyEnabled: false, mockEnabled: false });
  assert.deepEqual(saved.environments![0], before.environments![0]);
  assert.deepEqual(captureEnvironment(saved), before.environments![0].config);
  assert.deepEqual(saved.blocks, before.blocks);
  assert.equal(saved.blockEnabled, before.blockEnabled);
  assert.equal(f.writes.length, 4);
  assertCommitted(f, saved);
  const returned = await storage.saveModule(state => switchEnvironment(state, activeId), DEFAULT_ENVIRONMENT);
  assert.deepEqual(captureEnvironment(returned), saved.environments![1].config);
  assert.deepEqual(f.active().map(rule => rule.action.type), ['block']);
  assert.deepEqual(runtimeMocks(returned, PAGE_ORIGIN), []);
});

test('saveModule rejects a queued edit for the outgoing environment without invoking its updater or writing', async t => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const storage = await connectStorage(t, f);
  let updaterCalled = false;
  const switching = storage.saveModule(state => switchEnvironment(state, DEFAULT_ENVIRONMENT), environmentId(before));
  const lateEdit = storage.saveModule(state => { updaterCalled = true; return { ...state, mocks: [] }; }, environmentId(before));
  const rejected = assert.rejects(lateEdit, /环境已在其他窗口切换/);
  const saved = await switching;
  await rejected;
  assert.equal(updaterCalled, false);
  assert.equal(f.writes.length, 1);
  assert.equal(storage.messages.filter(message => message.type === 'state:save').length, 1);
  assertCommitted(f, saved);
  // Global block edits have no environment guard and remain available after a switch.
  const blocked = await storage.saveModule(state => ({ ...state, blockEnabled: false }));
  assert.equal(blocked.blockEnabled, false);
  assert.deepEqual(blocked.environments, saved.environments);
});

test('saveModule retries a same-environment revision conflict against latest metadata and unrelated modules', async t => {
  const f = fixture();
  const before = await committedEnvironments(f);
  let first = true;
  const storage = await connectStorage(t, f, async () => {
    if (!first) return;
    first = false;
    const current = await f.engine.read();
    await f.engine.save({ ...renameEnvironment(current, environmentId(current), 'Renamed elsewhere'), blockEnabled: false });
  });
  let calls = 0;
  const saved = await storage.saveModule(state => { calls++; return { ...state, rules: networkState('retried').rules }; }, environmentId(before));
  assert.equal(calls, 2);
  assert.equal(saved.revision, before.revision + 2);
  assert.equal(saved.environments![1].name, 'Renamed elsewhere');
  assert.equal(saved.blockEnabled, false);
  assert.deepEqual(saved.proxies, before.proxies);
  assert.deepEqual(saved.mocks, before.mocks);
  assert.equal(saved.environments![1].config.rules[0].headers[0].value, 'retried');
  assert.equal(storage.messages.filter(message => message.type === 'state:save').length, 2);
  assertCommitted(f, saved);
});

test('saveModule rechecks environment identity on retry when another window switches between read and save', async t => {
  const f = fixture();
  const before = await committedEnvironments(f);
  let first = true;
  const storage = await connectStorage(t, f, async () => {
    if (!first) return;
    first = false;
    await f.engine.save(switchEnvironment(await f.engine.read(), DEFAULT_ENVIRONMENT));
  });
  let calls = 0;
  await assert.rejects(storage.saveModule(state => { calls++; return { ...state, mocks: networkState('late').mocks }; }, environmentId(before)), /环境已在其他窗口切换/);
  assert.equal(calls, 1);
  assert.equal(storage.messages.filter(message => message.type === 'state:save').length, 1, 'do not retry stale draft into the newly active environment');
  assert.equal(f.writes.length, 1);
  const saved = await f.engine.read();
  assert.equal(saved.activeEnvironmentId, DEFAULT_ENVIRONMENT);
  assert.deepEqual(saved.mocks, before.environments![0].config.mocks);
  assert.deepEqual(saved.environments![1], before.environments![1]);
  assertCommitted(f, saved);
});

test('failed saveModule switch rolls back once, surfaces the error and permits a subsequent successful operation', async t => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const storage = await connectStorage(t, f);
  f.flags.storageFailures = 1;
  await assert.rejects(storage.saveModule(state => switchEnvironment(state, DEFAULT_ENVIRONMENT), environmentId(before)), /storage failed/);
  assert.equal(storage.messages.filter(message => message.type === 'state:save').length, 1, 'storage errors are not retried as revision conflicts');
  assert.deepEqual(f.events, ['dnr', 'write', 'dnr']);
  assertCommitted(f, before);
  const saved = await storage.saveModule(state => switchEnvironment(state, DEFAULT_ENVIRONMENT), environmentId(before));
  assert.equal(saved.revision, before.revision + 1);
  assertCommitted(f, saved);
});

test('environment barrier blocks real storage and DNR writes for dirty/loading editors and resumes after correction', async t => {
  const f = fixture();
  const before = await committedEnvironments(f);
  const storage = await connectStorage(t, f);
  let ready = false, dirty = false;
  t.after(registerEnvironmentEditor(async () => assertEnvironmentSaved(ready, dirty)));
  const switchAfterFlush = async () => {
    await flushEnvironmentEditors();
    return storage.saveModule(state => switchEnvironment(state, DEFAULT_ENVIRONMENT), environmentId(before));
  };
  await assert.rejects(switchAfterFlush(), /正在加载/);
  ready = true; dirty = true;
  await assert.rejects(switchAfterFlush(), /未保存或无效/);
  assert.deepEqual(storage.messages, []);
  assert.deepEqual(f.events, []);
  assertCommitted(f, before);
  dirty = false;
  const saved = await switchAfterFlush();
  assert.equal(saved.activeEnvironmentId, DEFAULT_ENVIRONMENT);
  assertCommitted(f, saved);
});
