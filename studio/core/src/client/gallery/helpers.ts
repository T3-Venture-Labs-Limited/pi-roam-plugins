// Helper images: the masks and grown canvases the Edit mode stores as assets (tagged `mask` / `outpaint`). They are plumbing, not results,
// so the Gallery hides them unless the user asks ("Show helper images" in the ⋯ menu) or filters by one of those tags explicitly.
import { helperStore } from '../page/studio-store.ts'
import { useStore } from '../workbench/store.ts'

export const HELPER_TAGS: readonly string[] = ['mask', 'outpaint']

export const isHelperAsset = (asset: { tags?: readonly string[] | undefined }): boolean => (asset.tags ?? []).some((tag) => HELPER_TAGS.includes(tag))

/** True when helper images should be listed: the toggle is on, or the tag filter names one of them. */
export function useShowHelpers(tagFilter?: string): boolean {
  const show = useStore(helperStore, (s) => s.show)
  return show || (tagFilter !== undefined && HELPER_TAGS.includes(tagFilter))
}
