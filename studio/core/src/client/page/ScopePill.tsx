// "Where generations are filed": the pill shows the chat (and its workspace) new generations are attributed to; its menu lists the
// current chat, recent chats grouped by workspace, "No session", and "Follow the chat I came from" after a manual pick.
import { useEffect, useMemo, useState } from 'react'
import { api } from '../workbench/api.ts'
import { Chip, Menu, type MenuEntry } from '../../kit/index.ts'
import { IconChat, IconNoSession } from './icons.tsx'
import { pt } from './i18n.ts'
import { compactAgo, deriveScope, recentSessionGroups, scopeCounts, type HostData, type ScopeCounts } from './scope-resolve.ts'
import { bridgeStore, followChat, pickScope, useStudio } from './studio-store.ts'
import { useStore } from '../workbench/store.ts'
import { HELPER_TAGS } from '../gallery/helpers.ts'

export function ScopePill({ host: { sessions, workspaces: wsLike } }: { host: HostData }) {
  const scope = useStudio((s) => s.scope)
  const bridgeId = useStore(bridgeStore, (s) => s.sessionId)
  const [open, setOpen] = useState(false)

  // Per-chat / per-workspace counts from the host, fetched when the popover opens (no polling).
  const [counts, setCounts] = useState<ScopeCounts | undefined>()
  useEffect(() => {
    if (!open) return
    let live = true
    void api.scopes({ excludeTags: [...HELPER_TAGS] }).then((scopes) => { if (live) setCounts(scopeCounts(scopes)) }, () => {})
    return () => { live = false }
  }, [open])

  const groups = useMemo(() => recentSessionGroups(sessions, wsLike, { currentId: scope.sessionId, counts }), [sessions, wsLike, scope.sessionId, counts])
  const bridgeTitle = bridgeId === undefined ? undefined : (deriveScope(bridgeId, sessions, wsLike).sessionTitle ?? bridgeId.slice(0, 8))

  const hasSession = scope.sessionId !== undefined
  const label = hasSession ? (scope.sessionTitle ?? `Session ${scope.sessionId!.slice(0, 8)}`) : scope.source === 'none' ? pt('scopeUnknown') : pt('scopeNone')

  const pick = (id: string): void => {
    if (id === bridgeId) { followChat((sid) => deriveScope(sid, sessions, wsLike)); return }
    pickScope({ sessionId: id, ...deriveScope(id, sessions, wsLike) })
  }

  const follow = (): void => { followChat((sid) => deriveScope(sid, sessions, wsLike)) }
  const count = (n: number | undefined) => (n === undefined || n === 0 ? undefined : <span title={pt('scopeCountTitle', { n })}>{n}</span>)
  const none = scope.source !== 'none' && !hasSession
  const items: MenuEntry[] = [
    { type: 'label', id: 'head', text: pt('scopeHead') },
    ...(scope.source === 'none' ? [{ type: 'label' as const, id: 'why', text: pt('scopeUnknownSub') }] : []),
    ...(groups.length === 0 ? [{ type: 'label' as const, id: 'empty', text: pt('scopeNoSessions') }] : []),
    ...groups.flatMap((group): MenuEntry[] => {
      const rows = group.sessions.map((session) => ({
        id: `chat:${session.id}`, label: session.title, kind: 'radio' as const, checked: session.id === scope.sessionId, shortcut: count(session.count), icon: <IconChat size={16} />,
        description: [group.root === '' ? undefined : group.title, session.running ? pt('scopeRunning') : compactAgo(session.updatedAt)].filter((x) => x !== undefined && x !== '').join(' · '),
      }))
      return groups.length > 1 ? [{ type: 'section', id: `place:${group.root}`, label: group.count === undefined ? group.title : `${group.title} · ${String(group.count)}`, items: rows }] : rows
    }),
    { type: 'separator', id: 'line' },
    ...(scope.source === 'picked' && bridgeTitle !== undefined ? [{ id: 'follow', label: pt('scopeFollow'), icon: <IconChat size={16} />, description: pt('scopeFollowSub', { title: bridgeTitle }) }] : []),
    { id: 'none', label: pt('scopeNone'), kind: 'radio', checked: none, icon: <IconNoSession size={16} />, description: pt('scopeNoneSub'), shortcut: count(counts?.noSession) },
  ]
  return (
    <Menu label={pt('scopeHead')} align="end" open={open} onOpenChange={setOpen} items={items} onSelect={(id) => { if (id === 'follow') follow(); else if (id === 'none') pickScope(undefined); else pick(id.slice(5)) }}>
      <Chip chevron className="sv-scope" icon={hasSession ? <IconChat size={16} /> : <IconNoSession size={16} />} data-studio-scope="" aria-label={pt('scopeAria', { title: hasSession && scope.workspaceTitle !== undefined ? `${label} ${scope.workspaceTitle}` : label })}>{label}</Chip>
    </Menu>
  )
}
