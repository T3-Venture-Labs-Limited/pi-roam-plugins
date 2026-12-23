// English-only typed dictionary for the page shell (top bar, dock, scope, jobs). A missing key is a compile error; a locale would swap `en`.
export const en = {
  studio: 'Studio',
  loading: 'Loading Studio…',
  // dock
  dock: 'Studio mode', image: 'Image', video: 'Video', edit: 'Edit', enhance: 'Enhance', restyle: 'Restyle', voice: 'Voice', gallery: 'Gallery',
  // scope pill
  scopeAria: '{title}, filing scope. Choose where new generations are filed.',
  scopeHead: 'File new generations in', scopeNone: 'No session', scopeNoneSub: 'Only in the Gallery, under All sessions',
  scopeUnknown: 'No session yet', scopeUnknownSub: 'Open a session to file generations under it. Until then they are in the Gallery only.',
  scopeFollow: 'This session', scopeFollowSub: 'Back to {title}',
  scopeNoSessions: 'No sessions yet.', scopeNoWorkspace: 'No project', scopeCurrent: 'Current', scopeRunning: 'running', scopeCountTitle: '{n} in the Gallery', sessionUnknown: 'A session that isn’t here',
  placeUnknown: 'A project that isn’t here',
  // jobs
  jobs: 'Jobs', jobsRunning: '{n} running', jobsNeedsAttention: 'Needs attention', jobsRunningHead: 'Running · {n}', jobsQueuedHead: 'Queued', jobsFinishedHead: 'Finished',
  jobsEmpty: 'Nothing running. Jobs you start show up here.', jobsClearFinished: 'Clear finished', jobsShowResult: 'Show result', jobsCancel: 'Cancel', jobsRetry: 'Retry',
  jobGenerating: 'Generating', jobQueued: 'Waiting for a slot', jobSubmitting: 'Starting…', jobFinalizing: 'Finishing…', jobDone: 'Done {ago}', jobFailed: 'Failed', jobCanceled: 'Canceled', jobAttention: 'Needs attention',
  jobCancelFailed: 'Could not cancel the job', jobRetryFailed: 'Could not retry the job',
  // settings
  settings: 'Studio settings', settingsUnavailable: 'Only an Admin of this Pi sees Studio’s settings',
  // placeholder views
  placeholderTitle: '{mode}', placeholderBody: 'This view is not built yet.',
  crashed: 'This view crashed.', reload: 'Try again',
} as const
export type Key = keyof typeof en

export function pt(key: Key, vars?: Readonly<Record<string, string | number>>): string {
  let text: string = en[key]
  if (vars !== undefined) for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value))
  return text
}
