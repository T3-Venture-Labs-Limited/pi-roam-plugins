import type { ModeViewProps } from '../../page/mode-registry.ts'
import { StageView } from '../StageView.tsx'

export function ImageView({ scope }: ModeViewProps) { return <StageView mode="image" scope={scope} /> }
