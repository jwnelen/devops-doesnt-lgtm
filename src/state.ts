// Review state (drafts, viewed files) lives in .state.json via the local server, not in the browser,
// so every address (localhost/127.0.0.1, dev/start port), browser and profile sees the same drafts.
type State = Record<string, unknown>;
let state: State = {};
let pending = Promise.resolve();
let inFlight = 0;
let error: string | null = null;
const dirty = new Set<string>(); // keys changed here but not yet on disk
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

const MIGRATE = (k: string) => k === 'drafts' || k.startsWith('viewed:');

/** Load before the first render. Throws rather than start empty: saving on top of an empty state would overwrite real drafts. */
export async function loadState() {
  const r = await fetch('/local/state');
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  state = await r.json();
  // One-time move of what earlier versions kept in this browser (per address) into the shared file.
  for (const key of Object.keys(localStorage).filter(MIGRATE)) {
    const local = JSON.parse(localStorage.getItem(key)!);
    const merged = mergeLocal(key, state[key], local);
    if (JSON.stringify(merged) !== JSON.stringify(state[key])) await put(key, merged);
    state[key] = merged;
    localStorage.removeItem(key);
  }
}

/** Drafts are merged by id, viewed maps by path; what the file already has wins. */
export function mergeLocal(key: string, saved: unknown, local: unknown): unknown {
  if (saved === undefined) return local;
  if (key === 'drafts') {
    const ids = new Set((saved as { id: string }[]).map((d) => d.id));
    return [...(saved as { id: string }[]), ...(local as { id: string }[]).filter((d) => !ids.has(d.id))];
  }
  return { ...(local as object), ...(saved as object) };
}

async function put(key: string, value: unknown) {
  const r = await fetch(`/local/state/${encodeURIComponent(key)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value ?? null) });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
}

export const saved = {
  get: <T>(key: string) => state[key] as T | undefined,
  /** Updates at once; writes go out one at a time in order, each with the key's latest value, so the file ends up current.
   * Every unsaved key goes out, not only this one, so a save that failed earlier is retried and the error stays until it lands. */
  set(key: string, value: unknown) {
    state = { ...state, [key]: value };
    dirty.add(key);
    notify();
    inFlight++;
    pending = pending
      .then(async () => {
        for (const k of [...dirty]) {
          dirty.delete(k); // before the put, so a change made during it is written by the next save
          try { await put(k, state[k]); } catch (e) { dirty.add(k); throw e; }
        }
      })
      .then(() => { if (error) { error = null; notify(); } })
      .catch((e) => { error = `Could not save to disk: ${e.message ?? e}. Keep this tab open until the server runs again.`; notify(); })
      .finally(() => { inFlight--; });
  },
  subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  error: () => error,
};

if (typeof window !== 'undefined') {
  // Another tab or address may have changed drafts: pick that up when this tab comes back, unless we still have writes going out.
  addEventListener('focus', async () => {
    if (inFlight || error) return;
    const r = await fetch('/local/state').catch(() => null);
    if (!r?.ok || inFlight) return;
    state = await r.json();
    notify();
  });
  // Unsaved changes would be lost on close: ask first.
  addEventListener('beforeunload', (e) => { if (inFlight || error) e.preventDefault(); });
}
