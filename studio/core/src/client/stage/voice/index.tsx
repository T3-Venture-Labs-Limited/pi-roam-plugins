// The Voice page: a text goes in, a recording comes out. The recordings of the current scope are a list, the newest first, with the one being
// made on top; the prompt box holds the text and the voice.
import { useMemo } from 'react'
import { Button, IconButton } from '../../../kit/index.ts'
import { dismissJobs, useLive } from '../../workbench/live.ts'
import { isActive, type AssetRecord, type JobView } from '../../workbench/types.ts'
import type { ModeViewProps } from '../../page/mode-registry.ts'
import { IconClose, IconRetry, IconSpinner, IconVoice } from '../../page/icons.tsx'
import { openDetail, reuse } from '../../page/studio-store.ts'
import { cancelJob, downloadAsset, retryJob } from '../actions.ts'
import { useDeleteFlow } from '../delete-flow.tsx'
import { ScopeSentence } from '../EmptyState.tsx'
import { IconDownload, IconTrash } from '../icons.tsx'
import { ts } from '../i18n.ts'
import { PromptSlot } from '../prompt-slot.tsx'
import { Recording, recordingTitle } from '../Recording.tsx'
import { useRecent } from '../RecentRail.tsx'
import { StageToasts } from '../toast.tsx'

const LIMIT = 30

/** The speech jobs worth a line: under way, or ended without a recording and not put away yet. */
export function speechJobs(jobs: Readonly<Record<string, JobView>>): JobView[] {
  return Object.values(jobs).filter((job) => job.op === 'speak' && (isActive(job.state) || job.state === 'failed' || job.state === 'needs_attention')).sort((a, b) => b.createdAt - a.createdAt).slice(0, 5)
}

function JobLine({ job }: { job: JobView }) {
  const active = isActive(job.state)
  return (
    <div className="svs-rec" data-speech-job={job.state} role={active ? 'status' : 'alert'}>
      <span className="svs-rec-ic">{active ? <IconSpinner size={16} className="sv-spin" /> : <IconVoice size={16} />}</span>
      <div className="svs-rec-main">
        <p className="svs-rec-text">{recordingTitle(job)}</p>
        <p className={active ? 'svs-rec-note' : 'svs-rec-bad'}>{active ? ts('speaking') : (job.error?.message ?? ts('failedUnknown'))}</p>
      </div>
      <div className="svs-rec-acts">
        {active
          ? <Button size="sm" onClick={() => { void cancelJob(job.id) }}>{ts('cancel')}</Button>
          : <><Button size="sm" variant="outline" onClick={() => { void retryJob('voice', job.id).then(() => { dismissJobs([job.id]) }) }}>{ts('retry')}</Button><IconButton label={ts('dismiss')} icon={<IconClose size={16} />} onClick={() => { dismissJobs([job.id]) }} /></>}
      </div>
    </div>
  )
}

function Acts({ asset, onDelete }: { asset: AssetRecord; onDelete: (assets: readonly AssetRecord[]) => void }) {
  return (
    <>
      <IconButton label={`${ts('download')}: ${recordingTitle(asset)}`} title={ts('download')} icon={<IconDownload size={16} />} onClick={() => { downloadAsset(asset) }} />
      <IconButton label={`${ts('reuse')}: ${recordingTitle(asset)}`} title={ts('reuse')} icon={<IconRetry size={16} />} onClick={() => { void reuse(asset) }} />
      <IconButton label={`${ts('delete')}: ${recordingTitle(asset)}`} title={ts('delete')} icon={<IconTrash size={16} />} onClick={() => { onDelete([asset]) }} />
    </>
  )
}

export function VoiceView({ scope }: ModeViewProps) {
  const recordings = useRecent('voice', scope, LIMIT)
  const { jobs } = useLive()
  const speaking = useMemo(() => speechJobs(jobs), [jobs])
  const { ask, dialog } = useDeleteFlow('voice')
  const empty = recordings.length === 0 && speaking.length === 0
  return (
    <div className="svs-view" data-svs-view="voice" data-empty={empty ? 'true' : 'false'}>
      <div className="svs-body">
        {empty ? (
          <div className="svs-empty" data-empty="voice">
            <div className="svs-empty-in">
              <header>
                <h1>{ts('emptyVoiceTitle')}</h1>
                <p><span>{ts('emptyVoiceSub')}</span> <ScopeSentence scope={scope} /></p>
              </header>
              <PromptSlot mode="voice" variant="hero" />
            </div>
          </div>
        ) : (
          <div className="svs-recs" role="list" aria-label={ts('recordings')}>
            {speaking.map((job) => <div key={job.id} role="listitem"><JobLine job={job} /></div>)}
            {recordings.map((asset) => <div key={asset.id} role="listitem"><Recording asset={asset} onOpen={() => { openDetail(asset.id) }} actions={<Acts asset={asset} onDelete={ask} />} /></div>)}
          </div>
        )}
      </div>
      {!empty && <div className="svs-dock"><PromptSlot mode="voice" variant="docked" /></div>}
      {dialog}
      <StageToasts />
    </div>
  )
}
