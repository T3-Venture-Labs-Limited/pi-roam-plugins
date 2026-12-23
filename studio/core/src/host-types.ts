/** The few names the original took from DSH's packages, as plain types: Studio's core runs without DSH. */

export type ImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

/** An image kept outside Studio, by reference (what a tool result names). */
export interface ImageAttachmentRef { attachmentId: string; mediaType: ImageMediaType; bytes: number; width: number; height: number; name?: string; originalDimensions?: { width: number; height: number } }
