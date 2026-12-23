import type { ModeViewProps } from '../../page/mode-registry.ts'
import { StageView } from '../StageView.tsx'

export function VideoView({ scope }: ModeViewProps) { return <StageView mode="video" scope={scope} /> }
