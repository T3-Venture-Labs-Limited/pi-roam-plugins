// A mode view of the stage (image, video): stage area in the centre, RecentRail on the right edge, the prompt box docked at the bottom.
// With nothing on the stage the area shows the EmptyState: the prompt box (its hero variant), examples and the latest work.
import { useStudio, type MakeMode, type Scope } from '../page/studio-store.ts'
import { useBatch } from './data.ts'
import { EmptyState } from './EmptyState.tsx'
import { PromptSlot } from './prompt-slot.tsx'
import { RecentRail } from './RecentRail.tsx'
import { ResultStageView } from './ResultStage.tsx'
import { StageToasts } from './toast.tsx'

export interface StageViewProps { mode: Extract<MakeMode, 'image' | 'video'>; scope: Scope }

export function StageView({ mode, scope }: StageViewProps) {
  const batch = useBatch(mode)
  const hasStage = useStudio((s) => s.stage[mode].jobIds.length > 0 || s.stage[mode].assetIds.length > 0)
  const empty = !hasStage || batch.view.phase === 'empty'
  return (
    <div className="svs-view" data-svs-view={mode} data-empty={empty ? 'true' : 'false'}>
      <div className="svs-body">
        {empty
          ? <EmptyState mode={mode} scope={scope}><PromptSlot mode={mode} variant="hero" /></EmptyState>
          : <ResultStageView mode={mode} scope={scope} batch={batch} />}
        {!empty && <RecentRail mode={mode} scope={scope} />}
      </div>
      {!empty && <div className="svs-dock"><PromptSlot mode={mode} variant="docked" /></div>}
      <StageToasts />
    </div>
  )
}
