// The Studio prompt box (owner: prompt). Views render <PromptBox mode=… /> and read results from the store.
export { PromptBox } from './PromptBox.tsx'
export type { PromptBoxProps } from './PromptBox.tsx'
export { openStudioSettings } from './settings.ts'
export { UI as PROMPT_PARAM, BRUSH as PROMPT_BRUSH, STRENGTH as PROMPT_STRENGTH, type EditMode } from './params.ts'
export { editModeOf, resolveMode as resolvePromptMode } from './logic.ts'
