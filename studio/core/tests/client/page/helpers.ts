import { keepIn, type Kept } from '../../../src/client/page/studio-store.ts'

/** The host's keeping, as JSON in memory; `late` answers a part's record after the fact, as the host does once it knows the person. */
export function keepInMemory(): { data: Map<Kept, unknown>; late: (part: Kept, value: unknown) => void; stop: () => void } {
  const data = new Map<Kept, unknown>()
  const listeners = new Map<Kept, Set<() => void>>()
  const tell = (part: Kept): void => { for (const l of listeners.get(part) ?? []) l() }
  const put = (part: Kept, value: unknown): void => { data.set(part, JSON.parse(JSON.stringify(value))); tell(part) }
  const stop = keepIn({
    read: (part) => data.get(part) ?? null, write: put,
    subscribe: (part, changed) => { const set = listeners.get(part) ?? new Set(); set.add(changed); listeners.set(part, set); return () => { set.delete(changed) } },
  })
  return { data, late: put, stop }
}
