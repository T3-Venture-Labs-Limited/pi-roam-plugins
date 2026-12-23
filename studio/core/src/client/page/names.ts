// Names of the host's places and sessions, by id: a component asks for the ids it shows, the host (`studio-view.tsx`) answers those its
// reader may know, live. A `workspace_root` is either a place of the host (`pi:<id>`) or, on an imported asset, the folder it had in ohmydsh,
// which is only a label to filter by.
import { useEffect } from 'react'
import { createStore, useStore } from '../workbench/store.ts'
import { basename } from './scope-resolve.ts'
import { pt } from './i18n.ts'

const PLACE = 'pi:'
export const placeRoot = (id: string): string => PLACE + id
export const placeOf = (root: string): string | undefined => (root.startsWith(PLACE) ? root.slice(PLACE.length) : undefined)

interface HostNames { asked: readonly string[]; names: Readonly<Record<string, string>>; /** The asked ids the host has settled; one of them without a name is gone, or not the reader's to know. */ settled: readonly string[] }
export const hostNames = createStore<HostNames>({ asked: [], names: {}, settled: [] })

const asked = new Map<string, number>()
const publish = (): void => { hostNames.set((s) => ({ ...s, asked: [...asked.keys()] })) }
function ask(id: string): () => void {
  const n = asked.get(id) ?? 0
  asked.set(id, n + 1)
  if (n === 0) publish()
  return () => { const left = (asked.get(id) ?? 1) - 1; if (left > 0) asked.set(id, left); else { asked.delete(id); publish() } }
}

/** The host's ids are UUIDs; a session id of another app has no name here. */
const HOST_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** The name of a session or place: `undefined` while it is asked for (or no id), `null` when it is gone or not the reader's to know. */
export function useHostName(id: string | undefined): string | null | undefined {
  const ours = id !== undefined && HOST_ID.test(id)
  useEffect(() => (ours ? ask(id) : undefined), [id, ours])
  const name = useStore(hostNames, (s) => (ours ? s.names[id] : undefined))
  const settled = useStore(hostNames, (s) => ours && s.settled.includes(id))
  if (id === undefined) return undefined
  return name ?? (ours && !settled ? undefined : null)
}

/** What a `workspace_root` is called: its place's name, or its folder's. */
export function useRootTitle(root: string | undefined): string | undefined {
  const place = root === undefined ? undefined : placeOf(root)
  const name = useHostName(place)
  if (root === undefined) return undefined
  if (place === undefined) return basename(root)
  return name === undefined ? '…' : (name ?? pt('placeUnknown'))
}
