import { useEffect, useRef, useState } from 'react';
import type { AppState } from './model';
import { environmentId } from './environments';
import { readState, saveModule, subscribeState } from './storage';
import { flushEnvironmentEditors } from './environmentBarrier';
import { registerPendingWrites } from './pendingWrites';

export function useEnvironments() {
  const [state, setState] = useState<AppState>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef<Promise<boolean> | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const refresh = () => { void readState().then(value => {
      if (alive) setState(previous => !previous || value.revision >= previous.revision ? value : previous);
    }).catch(e => { if (alive) setError((e as Error).message); }); };
    refresh(); const stop = subscribeState(refresh);
    return () => { alive = false; stop(); };
  }, []);
  useEffect(() => registerPendingWrites(async () => { await operation.current; }), []);
  function mutate(update: (current: AppState) => AppState): Promise<boolean> {
    if (operation.current || !state) return Promise.resolve(false);
    const expected = environmentId(state);
    setBusy(true); setError('');
    const job = (async () => {
      try {
        await flushEnvironmentEditors();
        const saved = await saveModule(update, expected);
        setState(saved); return true;
      } catch (e) { setError((e as Error).message); return false; }
      finally { setBusy(false); operation.current = undefined; }
    })();
    operation.current = job; return job;
  }
  return { state, loaded: !!state, activeId: state ? environmentId(state) : undefined, error, busy, mutate, clearError: () => setError('') };
}
export type EnvironmentsController = ReturnType<typeof useEnvironments>;
