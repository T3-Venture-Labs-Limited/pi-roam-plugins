import { describe, expect, it } from 'vitest'
import { compactAgo, deriveScope, scopeCounts, normalisePath, recentSessionGroups, workspaceOf } from '../../../src/client/page/scope-resolve.ts'

const byId = {
  a: { id: 'a', displayTitle: 'Spring visuals', cwd: '/w/shop/', updatedAt: 3000 },
  b: { id: 'b', displayTitle: 'Landing hero', cwd: '/w/shop', updatedAt: 2000 },
  c: { id: 'c', displayTitle: 'Studio redesign', cwd: '/w/ohmydsh', updatedAt: 1000, running: true },
  d: { id: 'd', displayTitle: 'blank', cwd: '/w/shop', updatedAt: 4000, blank: true },
  e: { id: 'e', displayTitle: 'child', cwd: '/w/shop', updatedAt: 5000, origin: 'subagent' },
  f: { id: 'f', displayTitle: 'no cwd', updatedAt: 500 },
}
const workspaces = [{ path: '/w/shop', title: 'shop', sessionIds: ['a', 'b'] }, { path: '/w/ohmydsh', title: 'ohmydsh', sessionIds: ['c'] }]

describe('scope resolution', () => {
  it('normalises paths', () => { expect(normalisePath('/w/a///')).toBe('/w/a'); expect(normalisePath('/')).toBe('/') })

  it('finds a session workspace by cwd, membership, or basename', () => {
    expect(workspaceOf('a', byId.a, workspaces)).toEqual({ root: '/w/shop', title: 'shop' })
    expect(workspaceOf('x', { id: 'x', cwd: '/other/proj' }, workspaces)).toEqual({ root: '/other/proj', title: 'proj' })
    expect(workspaceOf('f', byId.f, [{ path: '/q', title: 'q', sessionIds: ['f'] }])).toEqual({ root: '/q', title: 'q' })
    expect(workspaceOf('z', undefined, [])).toEqual({})
  })

  it('derives titles and workspace for the scope', () => {
    expect(deriveScope('a', { byId }, { items: workspaces })).toEqual({ sessionTitle: 'Spring visuals', workspaceRoot: '/w/shop', workspaceTitle: 'shop' })
    expect(deriveScope('unknown', { byId }, { items: workspaces })).toEqual({})
  })

  it('groups recent chats by workspace, newest first, skipping blanks and subagents', () => {
    const groups = recentSessionGroups({ ids: ['a', 'b', 'c', 'd', 'e', 'f'], byId }, { items: workspaces })
    expect(groups.map((g) => [g.title, g.sessions.map((s) => s.id)])).toEqual([['shop', ['a', 'b']], ['ohmydsh', ['c']], ['No workspace', ['f']]])
    expect(groups[1]!.sessions[0]!.running).toBe(true)
  })

  it('always includes the current session even beyond the limit', () => {
    const groups = recentSessionGroups({ ids: ['a', 'b', 'c'], byId }, { items: workspaces }, { limit: 1, currentId: 'c' })
    expect(groups.flatMap((g) => g.sessions.map((s) => s.id)).sort()).toEqual(['c'])
  })

  it('lists the current chat even when it is a blank draft', () => {
    const groups = recentSessionGroups({ ids: ['a', 'd'], byId }, { items: workspaces }, { currentId: 'd' })
    expect(groups.flatMap((g) => g.sessions.map((s) => s.id)).sort()).toEqual(['a', 'd'])
  })

  it('formats compact ages', () => {
    const now = 1_000_000_000
    expect(compactAgo(now - 10_000, now)).toBe('now')
    expect(compactAgo(now - 120_000, now)).toBe('2m')
    expect(compactAgo(now - 3_600_000 * 3, now)).toBe('3h')
    expect(compactAgo(now - 86_400_000 * 2, now)).toBe('2d')
    expect(compactAgo(0, now)).toBe('')
  })
})

describe('GET /scopes integration', () => {
  const scopes = { sessions: [{ id: 'a', title: 'Spring visuals', count: 12 }, { id: 'gone', title: 'Untitled session', count: 3 }], workspaces: [{ root: '/w/shop/', title: 'shop', count: 52 }], noSession: 4 }

  it('indexes counts by id and normalised workspace root', () => {
    expect(scopeCounts(scopes)).toEqual({ sessions: { a: 12, gone: 3 }, workspaces: { '/w/shop': 52 }, noSession: 4 })
    expect(scopeCounts(undefined)).toBeUndefined()
  })

  it('puts counts on rows and groups', () => {
    const groups = recentSessionGroups({ ids: ['a', 'b', 'c'], byId }, { items: workspaces }, { counts: scopeCounts(scopes) })
    expect(groups[0]).toMatchObject({ title: 'shop', count: 52 })
    expect(groups[0]!.sessions.find((s) => s.id === 'a')?.count).toBe(12)
    expect(groups[0]!.sessions.find((s) => s.id === 'b')?.count).toBeUndefined()
    expect(groups[1]!.count).toBeUndefined()
  })
})
