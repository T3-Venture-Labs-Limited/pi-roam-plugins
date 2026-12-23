// A recording with its play button, position and time, for the Voice page, the Gallery and a chat's card. One plays at a time: starting
// another, or leaving the one that plays, stops it. Nothing is loaded before the first press.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { IconButton, Slider } from '../../kit/index.ts'
import { fileUrl } from '../workbench/api.ts'
import { duration } from '../workbench/format.ts'
import type { AssetRecord } from '../workbench/types.ts'
import { IconPause, IconPlay } from './icons.tsx'
import { ts } from './i18n.ts'

/** Stops the recording that plays now. */
let stopCurrent: (() => void) | undefined

export interface Playing { on: boolean; at: number; length: number; failed: boolean; toggle: () => void; seek: (seconds: number) => void }

/** Plays an asset's sound; the sound goes with the component. */
export function useRecording(asset: Pick<AssetRecord, 'id' | 'durationMs'>): Playing {
  const audio = useRef<HTMLAudioElement | undefined>(undefined)
  const [on, setOn] = useState(false)
  const [at, setAt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [length, setLength] = useState((asset.durationMs ?? 0) / 1000)
  const stop = useCallback(() => { audio.current?.pause() }, [])
  const element = useCallback((): HTMLAudioElement => {
    if (audio.current !== undefined) return audio.current
    const made = new Audio(fileUrl(asset.id))
    made.preload = 'metadata'
    made.addEventListener('timeupdate', () => { setAt(made.currentTime) })
    made.addEventListener('durationchange', () => { if (Number.isFinite(made.duration)) setLength(made.duration) })
    made.addEventListener('pause', () => { setOn(false); if (stopCurrent === stop) stopCurrent = undefined })
    made.addEventListener('ended', () => { made.currentTime = 0; setAt(0) })
    made.addEventListener('error', () => { setFailed(true); setOn(false) })
    audio.current = made
    return made
  }, [asset.id, stop])
  useEffect(() => () => { audio.current?.pause(); audio.current = undefined }, [asset.id])
  const toggle = useCallback(() => {
    const sound = element()
    if (!sound.paused) { sound.pause(); return }
    if (stopCurrent !== stop) stopCurrent?.()
    stopCurrent = stop
    setFailed(false); setOn(true)
    sound.play().catch(() => { setOn(false) })
  }, [element, stop])
  const seek = useCallback((seconds: number) => { element().currentTime = seconds; setAt(seconds) }, [element])
  return { on, at, length, failed, toggle, seek }
}

export function PlayButton({ playing, title, size = 'sm', className }: { playing: Playing; title: string; size?: 'sm' | 'md'; className?: string }) {
  return <IconButton size={size} {...(className === undefined ? {} : { className })} label={`${playing.on ? ts('pause') : ts('play')}: ${title}`} icon={playing.on ? <IconPause size={16} /> : <IconPlay size={16} />} data-recording-play="" onClick={(event) => { event.stopPropagation(); playing.toggle() }} />
}

const clock = (seconds: number): string => duration(seconds * 1000)
/** The first words of what is said: what a recording is called. */
export const recordingTitle = (asset: Pick<AssetRecord, 'title' | 'prompt'>): string => { const text = (asset.title ?? asset.prompt ?? ts('recording')).replace(/\s+/g, ' ').trim(); return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text }
/** Who speaks, as the service calls the voice. */
export const voiceOf = (asset: Pick<AssetRecord, 'params'>): string | undefined => { const voice = asset.params?.['voice']; return typeof voice === 'string' && voice !== '' ? voice.charAt(0).toUpperCase() + voice.slice(1) : undefined }

/** One recording as a row: play, its words, who speaks, the position; `actions` at its end. */
export function Recording({ asset, actions, onOpen }: { asset: AssetRecord; actions?: ReactNode; onOpen?: () => void }) {
  const playing = useRecording(asset)
  const title = recordingTitle(asset)
  const voice = voiceOf(asset)
  return (
    <div className="svs-rec" data-recording={asset.id} data-playing={playing.on ? '' : undefined}>
      <PlayButton playing={playing} title={title} size="md" />
      <div className="svs-rec-main">
        {onOpen === undefined ? <p className="svs-rec-text" title={asset.prompt}>{title}</p> : <button type="button" className="svs-rec-text" title={asset.prompt} onClick={onOpen}>{title}</button>}
        <div className="svs-rec-line">
          {voice !== undefined && <span className="svs-rec-voice">{voice}</span>}
          <Slider className="svs-rec-seek" label={ts('seek')} min={0} max={Math.max(0.1, playing.length)} step={0.1} value={Math.min(playing.at, Math.max(0.1, playing.length))} valueText={clock} onChange={playing.seek} />
          <span className="svs-rec-time">{clock(playing.at)} / {clock(playing.length)}</span>
        </div>
        {playing.failed && <p className="svs-rec-bad" role="alert">{ts('recordingFailed')}</p>}
      </div>
      {actions !== undefined && <div className="svs-rec-acts">{actions}</div>}
    </div>
  )
}
