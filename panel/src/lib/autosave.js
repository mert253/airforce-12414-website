// Debounced saving with optimistic locking. Changes are merged and sent together after a pause;
// `save` returns the new lock version, or { conflict: true } when someone else saved first.
// After a conflict nothing more is sent: the unsaved text stays in `pending` for the user.
//   state: 'idle' (nothing sent yet) | 'saving' | 'saved' | 'conflict' | 'error'
export function createAutosave({ save, delayMs = 1500, lockVersion = 1 }) {
  let pending = {};
  let lock = lockVersion;
  let state = 'idle';
  let timer = null;
  let inflight = null;
  let again = false;
  const listeners = new Set();

  const hasPending = () => Object.keys(pending).length > 0;
  function set(next) {
    state = next;
    for (const listener of listeners) listener(state);
  }
  function clearTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  async function run() {
    clearTimer();
    if (state === 'conflict' || !hasPending()) return;
    if (inflight) { again = true; return; }
    const sent = pending;
    pending = {};
    set('saving');
    inflight = (async () => {
      try {
        const result = await save(sent, lock);
        if (result?.conflict) {
          pending = { ...sent, ...pending };
          set('conflict');
          return;
        }
        lock = result.lockVersion;
        set(hasPending() ? 'idle' : 'saved');
      } catch {
        pending = { ...sent, ...pending };
        set('error');
      }
    })();
    await inflight;
    inflight = null;
    if (again) { again = false; await run(); }
  }

  return {
    schedule(patch) {
      pending = { ...pending, ...patch };
      if (state === 'conflict') return;
      if (state !== 'saving') set('idle');
      clearTimer();
      timer = setTimeout(run, delayMs);
    },
    // Sends what is pending now and resolves when every save has finished (one retry on error).
    async flush() {
      clearTimer();
      let tried = false;
      for (;;) {
        if (inflight) { await inflight; continue; }
        if (state === 'conflict' || !hasPending() || (tried && state === 'error')) return;
        tried = true;
        await run();
      }
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    // After a status change the editor saved itself (the row's lock_version moved on).
    setLockVersion(value) { lock = value; },
    get state() { return state; },
    get pending() { return { ...pending }; },
    get lockVersion() { return lock; },
  };
}
