// Keeps the store's scope honest while the page is open: names and place follow the host (renames, moves), and a hand-picked session that is
// gone (or no longer the reader's) falls back to following the session they came from.
import { useEffect } from 'react'
import { pt } from './i18n.ts'
import { deriveScope, type HostData } from './scope-resolve.ts'
import { followChat, getState, refreshScope, useStudio } from './studio-store.ts'

export function useScopeSync({ sessions, workspaces }: HostData): void {
  const sessionId = useStudio((s) => s.scope.sessionId)
  const source = useStudio((s) => s.scope.source)

  useEffect(() => {
    if (sessionId === undefined) return
    if (sessions.byId?.[sessionId] === undefined) {
      if (!sessions.settled.includes(sessionId)) return
      if (source === 'picked') followChat((sid) => deriveScope(sid, sessions, workspaces))
      else refreshScope({ source: getState().scope.source, sessionId, sessionTitle: pt('sessionUnknown') })
      return
    }
    refreshScope({ source: getState().scope.source, sessionId, ...deriveScope(sessionId, sessions, workspaces) })
  }, [sessions, workspaces, sessionId, source])
}
