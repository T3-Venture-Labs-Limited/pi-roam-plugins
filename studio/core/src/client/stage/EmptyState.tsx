// Nothing on the stage: the prompt box, example prompts that fill it when pressed, and the latest work.
import type { ReactNode } from 'react'
import { Button } from '../../kit/index.ts'
import { IconArrowRight } from '../page/icons.tsx'
import { updateDraft, useStudio, type MakeMode, type Scope } from '../page/studio-store.ts'
import { useExamples, type Example } from './examples.ts'
import { ts } from './i18n.ts'
import { RecentRail } from './RecentRail.tsx'

export interface EmptyStateProps {
  mode: Extract<MakeMode, 'image' | 'video'>
  scope: Scope
  /** The hero prompt box. */
  children?: ReactNode
}

export function ScopeSentence({ scope }: { scope: Scope }) {
  if (scope.source === 'picked' && scope.sessionId === undefined) return <>{ts('emptyFiledNone')}</>
  if (scope.sessionId === undefined) return <>{ts('emptyFiledUnknown')}</>
  const title = scope.sessionTitle
  if (title === undefined) return <>{ts('emptyFiledPrefix')} <b>{ts('scopeOtherSession')}</b>.</>
  return <>{ts('emptyFiledPrefix')} <b>{title}</b>{scope.workspaceTitle !== undefined && <> {ts('emptyFiledIn')} <b>{scope.workspaceTitle}</b></>}.</>
}

export function EmptyState({ mode, scope, children }: EmptyStateProps) {
  const modelId = useStudio((s) => s.drafts[mode].modelId)
  const examples = useExamples(mode, modelId)
  const use = (example: Example): void => {
    updateDraft(mode, { prompt: example.prompt })
    requestAnimationFrame(() => { document.querySelector<HTMLTextAreaElement>('[data-composer-card] textarea')?.focus() })
  }
  return (
    <div className="svs-empty" data-empty={mode}>
      <div className="svs-empty-in">
        <header>
          <h1>{ts(mode === 'video' ? 'emptyVideoTitle' : 'emptyImageTitle')}</h1>
          <p><span>{ts(mode === 'video' ? 'emptyVideoSub' : 'emptyImageSub')}</span> <ScopeSentence scope={scope} /></p>
        </header>
        {children}
        <section aria-label={ts('examples')}>
          <h2>{ts('examples')}</h2>
          <ul className="svs-examples">
            {examples.map((example) => (
              <li key={example.id}><Button size="sm" className="svs-example" aria-label={ts('exampleUse', { caption: example.caption })} title={example.prompt} onClick={() => { use(example) }}><span>{example.caption}</span><IconArrowRight size={16} /></Button></li>
            ))}
          </ul>
        </section>
        <RecentRail mode={mode} scope={scope} limit={12} />
      </div>
    </div>
  )
}
