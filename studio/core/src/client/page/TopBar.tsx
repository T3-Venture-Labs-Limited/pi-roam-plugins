// Studio's one row under Pi's own bar: its pages, and at the end the chat new media go under, the jobs and the settings. Where it is narrow the
// pages take the row and the rest a second one.
import { IconButton } from '../../kit/index.ts'
import { Dock } from './Dock.tsx'
import { IconSettings } from './icons.tsx'
import { pt } from './i18n.ts'
import { JobsIndicator } from './JobsIndicator.tsx'
import type { HostData } from './scope-resolve.ts'
import { ScopePill } from './ScopePill.tsx'
import type { Mode } from './studio-store.ts'

export interface TopBarProps {
  host: HostData
  mode: Mode
  onMode: (mode: Mode) => void
  /** Opens Studio's settings; left out for a reader who may not see them. */
  openSettings?: (() => void) | undefined
}

export function TopBar({ mode, onMode, openSettings, host }: TopBarProps) {
  return (
    <header className="sv-top" data-studio-topbar="">
      <Dock mode={mode} onChange={onMode} />
      <div className="sv-top-end">
        <ScopePill host={host} />
        <JobsIndicator />
        {openSettings === undefined ? null : <IconButton label={pt('settings')} icon={<IconSettings size={16} />} data-studio-settings="" onClick={openSettings} />}
      </div>
    </header>
  )
}
