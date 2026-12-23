// Studio's pages as Pi's tabs: Image · Video · Edit · Enhance · Restyle · Voice · Gallery. Left/Right walk and wrap, Home/End jump.
import { useEffect, useRef, type ReactElement } from 'react'
import { Tabs } from '@earendil-works/elanor-react'
import { IconEdit, IconEnhance, IconGallery, IconImage, IconRestyle, IconVideo, IconVoice } from './icons.tsx'
import { pt, type Key } from './i18n.ts'
import { MODES, type Mode } from './studio-store.ts'

const ICONS: Record<Mode, (p: { size?: number }) => ReactElement> = { image: IconImage, video: IconVideo, edit: IconEdit, enhance: IconEnhance, restyle: IconRestyle, voice: IconVoice, gallery: IconGallery }
export const dockLabel = (mode: Mode): string => pt(mode satisfies Key)

export function Dock({ mode, onChange }: { mode: Mode; onChange: (next: Mode) => void }) {
  const list = useRef<HTMLDivElement>(null)
  // Where the tabs don't fit they scroll: the open one stays in sight.
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }) }, [mode])
  return (
    <Tabs.Root className="sv-dock" value={mode} onValueChange={(next: Mode) => { if (next !== mode) onChange(next) }}>
      <Tabs.List ref={list} activateOnFocus aria-label={pt('dock')} className="sv-dock-list" data-studio-dock="">
        {MODES.map((value) => {
          const Icon = ICONS[value]
          return <Tabs.Tab key={value} value={value} id={`sv-dock-${value}`} aria-controls="sv-outlet" data-mode={value} className="sv-dock-item"><Icon size={16} />{dockLabel(value)}</Tabs.Tab>
        })}
        <Tabs.Indicator className="sv-dock-mark" />
      </Tabs.List>
    </Tabs.Root>
  )
}
