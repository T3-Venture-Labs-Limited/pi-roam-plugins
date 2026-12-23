// The Studio page: top bar + ModeOutlet. State lives in studio-store.ts; views are registered in mode-registry.ts. The host gives it its piece of
// the address (the mode, and the asset open in the Gallery), the sessions of the scope pill, and the way to the settings.
import { useEffect, useLayoutEffect } from 'react'
import { retainLive } from '../workbench/live.ts'
import { ModeOutlet } from './ModeOutlet.tsx'
import type { HostData } from './scope-resolve.ts'
import { useScopeSync } from './scope-sync.ts'
import { placeNow, samePlace, showPlace, setMode, useStudio, type StudioPlace } from './studio-store.ts'
import { TopBar } from './TopBar.tsx'

export interface StudioPageProps {
  host: HostData
  place: StudioPlace
  /** The page moved: `go` for a step Back should undo, `replace` for the address catching up. */
  onPlace: (place: StudioPlace, how: 'go' | 'replace') => void
  /** Open Studio's settings; left out for a reader who may not see them. */
  openSettings?: (() => void) | undefined
}

export function StudioPage({ host, place, onPlace, openSettings }: StudioPageProps) {
  const mode = useStudio((s) => s.mode)
  const asset = useStudio((s) => s.detail?.assetId)
  const scope = useStudio((s) => s.scope)
  useScopeSync(host)
  useEffect(() => retainLive(), [])

  // The address and the store say the same place. An address that moved (a link, Back, a reload) moves the store first; then the store's own
  // moves reach the address. A bare address takes the mode the person was in.
  useLayoutEffect(() => { if (place.mode !== undefined) showPlace(place) }, [place.mode, place.asset])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const now = placeNow(); if (!samePlace(now, place)) onPlace(now, place.mode === undefined ? 'replace' : 'go') }, [mode, asset])

  return (
    <div className="sv-page" data-studio-page="" data-mode={mode}>
      <TopBar mode={mode} onMode={setMode} openSettings={openSettings} host={host} />
      <ModeOutlet mode={mode} scope={scope} />
    </div>
  )
}
