// Jobs indicator: idle "Jobs", busy spinner + "N running". The popover lists running / queued / needs-attention / recently finished jobs with
// progress, cancel (or retry), and a link to the result (puts it on the stage of its mode).
import { useMemo, useState } from 'react'
import { api, thumbUrl } from '../workbench/api.ts'
import { usd, ago } from '../workbench/format.ts'
import { dismissJobs, upsertJob, useLive } from '../workbench/live.ts'
import type { JobView } from '../workbench/types.ts'
import { Button, IconButton, Popover, useDisclosure } from '../../kit/index.ts'
import { IconClose, IconJobs, IconRetry, IconSpinner } from './icons.tsx'
import { walkItems } from './arrow-walk.ts'
import { pt } from './i18n.ts'
import { groupJobs, jobStatus, jobTitle, runningCount, showJob } from './jobs-util.ts'

function JobRow({ job, onShow, onError }: { job: JobView; onShow: (job: JobView) => void; onError: (message: string) => void }) {
  const active = job.state === 'queued' || job.state === 'submitting' || job.state === 'running' || job.state === 'finalizing'
  const retryable = job.state === 'failed' || job.state === 'canceled' || job.state === 'needs_attention'
  const pct = job.progress === undefined ? undefined : Math.round(job.progress * 100)
  const cost = job.state === 'succeeded' && job.costUsd !== undefined ? ` · ${usd(job.costUsd)}` : ''
  const shows = job.assetIds.length > 0
  const body = (
    <>
      {job.assetIds[0] === undefined || job.op === 'speak' ? <span className="sv-job-thumb sv-job-thumb--empty" aria-hidden="true" /> : <img className="sv-job-thumb" src={thumbUrl(job.assetIds[0], 80)} alt="" loading="lazy" />}
      <span className="sv-job-main">
        <span className="sv-job-t">{jobTitle(job)}</span>
        <span className={`sv-job-s${job.state === 'failed' || job.state === 'needs_attention' ? ' is-bad' : ''}`}>{jobStatus(job, ago(job.finishedAt ?? job.updatedAt))}{cost}</span>
        {job.state === 'running' && <span className={`sv-bar${pct === undefined ? ' is-indeterminate' : ''}`} role="progressbar" aria-label={jobTitle(job)} aria-valuemin={0} aria-valuemax={100} {...(pct === undefined ? {} : { 'aria-valuenow': pct })}><i style={pct === undefined ? undefined : { width: `${String(pct)}%` }} /></span>}
      </span>
    </>
  )
  const cancel = (): void => { void api.cancel(job.id).then((r) => { upsertJob(r.job) }, () => { onError(pt('jobCancelFailed')) }) }
  const retry = (): void => { void api.retry(job.id).then((r) => { upsertJob(r.job) }, () => { onError(pt('jobRetryFailed')) }) }
  return (
    <div className={`sv-job${active ? '' : ' is-done'}`} data-state={job.state}>
      {shows
        ? <button type="button" className="sv-job-body" title={pt('jobsShowResult')} onClick={() => { onShow(job) }}>{body}</button>
        : <div className="sv-job-body">{body}</div>}
      {active && <IconButton label={`${pt('jobsCancel')}: ${jobTitle(job)}`} icon={<IconClose size={14} />} onClick={cancel} />}
      {retryable && <IconButton label={`${pt('jobsRetry')}: ${jobTitle(job)}`} icon={<IconRetry size={14} />} onClick={retry} />}
    </div>
  )
}

export function JobsIndicator() {
  const { jobs } = useLive()
  const { open, setOpen, anchorRef, toggle } = useDisclosure()
  const [error, setError] = useState<string | undefined>()
  const groups = useMemo(() => groupJobs(jobs), [jobs])
  const running = runningCount(jobs)
  const busy = running > 0
  const empty = groups.attention.length + groups.running.length + groups.queued.length + groups.finished.length === 0
  const onOpenChange = (next: boolean): void => { setOpen(next); if (!next) setError(undefined) }
  const show = (job: JobView): void => { onOpenChange(false); showJob(job) }
  const rows = (list: JobView[]) => list.map((job) => <JobRow key={job.id} job={job} onShow={show} onError={setError} />)

  return (
    <span className="sv-anchor">
      <Button size="sm" className="sv-quiet" ref={anchorRef as React.RefObject<HTMLButtonElement>} icon={busy ? <IconSpinner size={16} className="sv-spin" /> : <IconJobs size={16} />} data-studio-jobs="" data-busy={busy ? '' : undefined} onClick={toggle}>
        {busy ? pt('jobsRunning', { n: running }) : pt('jobs')}
      </Button>
      <Popover open={open} onOpenChange={onOpenChange} anchor={anchorRef} side="bottom" align="end" label={pt('jobs')} className="sv-pop sv-pop-jobs" onKeyDown={walkItems}>
        {empty && <p className="sv-pop-hint">{pt('jobsEmpty')}</p>}
        {groups.running.length > 0 && <><div className="sv-pop-head">{pt('jobsRunningHead', { n: groups.running.length })}</div>{rows(groups.running)}</>}
        {groups.queued.length > 0 && <><div className="sv-pop-head">{pt('jobsQueuedHead')}</div>{rows(groups.queued)}</>}
        {groups.attention.length > 0 && <><div className="sv-pop-head">{pt('jobsNeedsAttention')}</div>{rows(groups.attention)}</>}
        {groups.finished.length > 0 && (
          <>
            <div className="sv-pop-head sv-pop-head--row"><span>{pt('jobsFinishedHead')}</span><Button size="sm" onClick={() => { dismissJobs(groups.finished.map((j) => j.id)) }}>{pt('jobsClearFinished')}</Button></div>
            {rows(groups.finished)}
          </>
        )}
        {error !== undefined && <p className="sv-pop-hint is-bad" role="alert">{error}</p>}
      </Popover>
    </span>
  )
}
