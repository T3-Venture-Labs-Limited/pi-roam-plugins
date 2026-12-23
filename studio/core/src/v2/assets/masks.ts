/**
 * Mask and canvas helpers for inpaint/outpaint. The studio's canonical mask is a PNG with the exact size of its source image:
 * WHITE = repaint, BLACK = keep (the MaskEditor exports this). Adapters ask for the polarity their model needs.
 * Everything here needs sharp (optional dependency); without it the helpers throw an AdapterError('unsupported').
 */
import { AdapterError, type InpaintMode, type MaskPolarity, type ParamSpec } from '../contracts.ts'
import { loadSharp } from './media.ts'

interface SharpInstance {
  metadata(): Promise<{ width?: number; height?: number; hasAlpha?: boolean }>
  resize(o: object): SharpInstance
  extend(o: object): SharpInstance
  composite(layers: object[]): SharpInstance
  greyscale(): SharpInstance
  negate(o?: object): SharpInstance
  threshold(v?: number, o?: object): SharpInstance
  flatten(o: object): SharpInstance
  ensureAlpha(a?: number): SharpInstance
  removeAlpha(): SharpInstance
  blur(s?: number): SharpInstance
  png(o?: object): SharpInstance
  jpeg(o?: object): SharpInstance
  raw(): SharpInstance
  toColourspace(c: string): SharpInstance
  toBuffer(): Promise<Uint8Array>
  toBuffer(o: { resolveWithObject: true }): Promise<{ data: Uint8Array; info: { width: number; height: number; channels: number } }>
}
type SharpFn = (input?: Uint8Array | object, options?: object) => SharpInstance

async function sharp(): Promise<SharpFn> {
  const s = await loadSharp()
  if (s === undefined) throw new AdapterError('unsupported', 'Mask and canvas tools need the sharp image library, which is not available in this installation')
  return s as unknown as SharpFn
}

export interface MaskStats { width: number; height: number; editedFraction: number }

/**
 * Normalise an uploaded mask to the canonical form for `size`: single-channel-looking RGB PNG, white = repaint, hard-edged (threshold 128),
 * same pixel size as the source (nearest-neighbour resize when the editor exported another size, so edges stay crisp).
 * Transparent pixels count as "keep". An optional `feather` (px) is applied by `maskForModel`, not here.
 */
export async function normalizeMask(bytes: Uint8Array, size: { width: number; height: number }, options: { alphaMeansEdit?: boolean } = {}): Promise<{ png: Uint8Array; stats: MaskStats }> {
  const s = await sharp()
  const meta = await s(bytes).metadata().catch(() => { throw new AdapterError('invalid', 'The mask is not a readable image') })
  if (meta.width === undefined || meta.height === undefined) throw new AdapterError('invalid', 'The mask has no dimensions')
  let img = s(bytes)
  if (meta.width !== size.width || meta.height !== size.height) img = img.resize({ width: size.width, height: size.height, fit: 'fill', kernel: 'nearest' })
  // Alpha masks (painted strokes on transparency): opaque = edit. Luma masks: bright = edit.
  const useAlpha = options.alphaMeansEdit ?? (meta.hasAlpha === true)
  let grey: Uint8Array
  if (useAlpha) {
    const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    grey = new Uint8Array(info.width * info.height)
    for (let i = 0; i < grey.length; i++) grey[i] = data[i * 4 + 3]! >= 128 ? 255 : 0
  } else {
    const { data, info } = await img.flatten({ background: { r: 0, g: 0, b: 0 } }).greyscale().raw().toBuffer({ resolveWithObject: true })
    grey = new Uint8Array(info.width * info.height)
    for (let i = 0; i < grey.length; i++) grey[i] = data[i * info.channels]! >= 128 ? 255 : 0
  }
  let edited = 0
  for (const v of grey) if (v === 255) edited++
  const png = await s(grey, { raw: { width: size.width, height: size.height, channels: 1 } }).png({ compressionLevel: 9 }).toBuffer()
  return { png, stats: { ...size, editedFraction: edited / grey.length } }
}

/** The mask in the polarity (and edge softness) a model wants, from a canonical white=repaint mask. */
export async function maskForModel(canonical: Uint8Array, polarity: MaskPolarity | undefined, options: { feather?: number } = {}): Promise<Uint8Array> {
  const s = await sharp()
  let img = s(canonical)
  if (options.feather !== undefined && options.feather > 0.3) img = img.blur(options.feather)
  if (polarity === 'black-edit') img = img.negate({ alpha: false })
  if (polarity === 'alpha') {
    // Transparent = repaint (OpenAI-style edit masks): white -> alpha 0, black -> alpha 255 over the source colours.
    const { data, info } = await s(canonical).greyscale().raw().toBuffer({ resolveWithObject: true })
    const rgba = new Uint8Array(info.width * info.height * 4)
    for (let i = 0; i < info.width * info.height; i++) { const v = data[i * info.channels]!; rgba[i * 4] = 0; rgba[i * 4 + 1] = 0; rgba[i * 4 + 2] = 0; rgba[i * 4 + 3] = v >= 128 ? 0 : 255 }
    return await s(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()
  }
  return await img.png().toBuffer()
}

/** `overlay-prompt` mode for models without a mask input: paint the area semi-transparent magenta over the source and ask for it by colour. */
export async function overlayForPrompt(source: Uint8Array, canonicalMask: Uint8Array): Promise<{ png: Uint8Array; instruction: string }> {
  const s = await sharp()
  const meta = await s(source).metadata()
  const w = meta.width!; const h = meta.height!
  const { data, info } = await s(canonicalMask).resize({ width: w, height: h, fit: 'fill', kernel: 'nearest' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const tint = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) { const on = data[i * info.channels]! >= 128; tint[i * 4] = 255; tint[i * 4 + 1] = 0; tint[i * 4 + 2] = 255; tint[i * 4 + 3] = on ? 150 : 0 }
  const overlay = await s(tint, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer()
  const png = await s(source).composite([{ input: overlay }]).png().toBuffer()
  return { png, instruction: 'Only change the area highlighted in magenta in the first image and remove the magenta tint; keep everything else exactly as it is.' }
}

/** `markup` mode (OpenRouter gpt-image): a transparent PNG the same size as the source with the edit area marked in an opaque colour. */
export async function markupFromMask(canonicalMask: Uint8Array): Promise<Uint8Array> {
  const s = await sharp()
  const { data, info } = await s(canonicalMask).greyscale().raw().toBuffer({ resolveWithObject: true })
  const px = info.width * info.height
  const rgba = new Uint8Array(px * 4)
  for (let i = 0; i < px; i++) { const on = data[i * info.channels]! >= 128; rgba[i * 4] = 255; rgba[i * 4 + 1] = 40; rgba[i * 4 + 2] = 40; rgba[i * 4 + 3] = on ? 200 : 0 }
  return await s(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()
}

/** Where a picture lies on the canvas a model is asked to fill (pixels of the picture), and the model's name for that canvas' shape. */
export interface Frame { width: number; height: number; left: number; top: number; ratio?: string }

const named = (value: string): number | undefined => { const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(value); return m === null || Number(m[2]) === 0 ? undefined : Number(m[1]) / Number(m[2]) }
/** Two shapes this close count as one: nobody sees the stretch. */
const SAME = 0.02

/** The offered shape closest to `size`, and how far off it is (0: the same); undefined when no `w:h` is offered. */
export function closestRatio(size: { width: number; height: number }, offered: readonly string[]): { ratio: string; off: number } | undefined {
  let best: { ratio: string; off: number } | undefined
  for (const ratio of offered) {
    const r = named(ratio); if (r === undefined) continue
    const off = Math.abs(Math.log(r / (size.width / size.height)))
    if (best === undefined || off < best.off) best = { ratio, off }
  }
  return best
}

/**
 * The canvas for repainting a picture of `size` with a model that answers in the shapes it offers: the picture itself where one fits, else the
 * picture with a margin in the closest shape. An answer in another shape than asked can't be laid back over the picture.
 */
export function frameFor(size: { width: number; height: number }, params: readonly ParamSpec[]): Frame {
  const spec = params.find(p => p.key === 'aspect_ratio')
  const best = spec?.type === 'enum' ? closestRatio(size, spec.values) : undefined
  if (best === undefined || best.off < SAME) return { ...size, left: 0, top: 0, ...(best === undefined ? {} : { ratio: best.ratio }) }
  const r = named(best.ratio)!
  const width = Math.max(size.width, Math.round(size.height * r)); const height = Math.max(size.height, Math.round(size.width / r))
  return { width, height, left: Math.floor((width - size.width) / 2), top: Math.floor((height - size.height) / 2), ratio: best.ratio }
}
const padded = (frame: Frame, size: { width: number; height: number }): boolean => frame.width !== size.width || frame.height !== size.height

/** The picture and its canonical mask on `frame`: the margin repeats the edge of both, so that nothing new ends right where the answer is trimmed. */
export async function onFrame(source: Uint8Array, mask: Uint8Array, size: { width: number; height: number }, frame: Frame): Promise<{ source: Uint8Array; mask: Uint8Array } | undefined> {
  if (!padded(frame, size)) return undefined
  const s = await sharp()
  const sides = { left: frame.left, top: frame.top, right: frame.width - size.width - frame.left, bottom: frame.height - size.height - frame.top }
  return {
    source: await s(source).extend({ ...sides, extendWith: 'copy' }).png().toBuffer(),
    mask: await s(mask).extend({ ...sides, extendWith: 'copy' }).png().toBuffer(),
  }
}

/**
 * How much to add to the model's picture, on a coarse grid, so that its light and colour meet the original's at the seam: the difference where
 * both show the same, carried on smoothly into the repainted area. Nothing where the model drew something else altogether.
 */
function toneShift(orig: Uint8Array, gen: (i: number, c: number) => number, keep: (i: number) => boolean, w: number, h: number): ((x: number, y: number, c: number) => number) | undefined {
  const cell = Math.max(1, Math.ceil(Math.max(w, h) / 64)); const gw = Math.ceil(w / cell); const gh = Math.ceil(h / cell)
  const sum = [0, 1, 2].map(() => new Float32Array(gw * gh)); const off = new Float32Array(gw * gh); const n = new Float32Array(gw * gh)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!keep(i)) continue
    const g = Math.floor(y / cell) * gw + Math.floor(x / cell); n[g]!++
    for (let c = 0; c < 3; c++) { const d = orig[i * 4 + c]! - gen(i, c); sum[c]![g]! += d; off[g]! += Math.abs(d) / 3 }
  }
  const known = new Uint8Array(gw * gh); let kept = 0; let same = 0
  for (let g = 0; g < known.length; g++) { if (n[g]! < cell * cell / 4) continue; kept++; if (off[g]! / n[g]! < 40) { known[g] = 1; same++ } }
  if (same === 0 || same < kept / 2) return undefined
  const grid = sum.map((total) => {
    const v = new Float32Array(gw * gh); let mean = 0
    for (let g = 0; g < v.length; g++) if (known[g] === 1) { v[g] = total[g]! / n[g]!; mean += v[g]! / same }
    for (let g = 0; g < v.length; g++) if (known[g] !== 1) v[g] = mean
    for (let pass = 0; pass < 400; pass++) for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const g = y * gw + x; if (known[g] === 1) continue
      v[g] = (v[x > 0 ? g - 1 : g]! + v[x < gw - 1 ? g + 1 : g]! + v[y > 0 ? g - gw : g]! + v[y < gh - 1 ? g + gw : g]!) / 4
    }
    return v
  })
  return (x, y, c) => {
    const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / cell - 0.5)); const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / cell - 0.5))
    const x0 = Math.floor(fx); const y0 = Math.floor(fy); const x1 = Math.min(gw - 1, x0 + 1); const y1 = Math.min(gh - 1, y0 + 1); const v = grid[c]!
    const top = v[y0 * gw + x0]! * (1 - fx + x0) + v[y0 * gw + x1]! * (fx - x0); const low = v[y1 * gw + x0]! * (1 - fx + x0) + v[y1 * gw + x1]! * (fx - x0)
    return top * (1 - fy + y0) + low * (fy - y0)
  }
}

/**
 * Put the model's output back over the original everywhere the mask says "keep". Models that regenerate the whole frame
 * (every markup/overlay-prompt model, and some mask models) otherwise drift in the untouched area. `feather` blends the seam. `frame`: where the
 * original lies in the model's picture (`onFrame`). `matchTone`: bring the new part to the light and colour around it.
 */
export async function compositeBack(original: Uint8Array, generated: Uint8Array, canonicalMask: Uint8Array, options: { feather?: number; frame?: Frame; matchTone?: boolean } = {}): Promise<Uint8Array> {
  const s = await sharp()
  const meta = await s(original).metadata()
  const w = meta.width!; const h = meta.height!
  const frame = options.frame ?? { width: w, height: h, left: 0, top: 0 }
  const gen = await s(generated).resize({ width: frame.width, height: frame.height, fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const orig = await s(original).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let m = s(canonicalMask).resize({ width: w, height: h, fit: 'fill', kernel: 'nearest' }).greyscale()
  if (options.feather !== undefined && options.feather > 0.3) m = m.blur(options.feather)
  const mask = await m.raw().toBuffer({ resolveWithObject: true })
  const out = new Uint8Array(w * h * 4)
  const made = (i: number, c: number): number => gen.data[((Math.floor(i / w) + frame.top) * frame.width + (i % w) + frame.left) * 4 + c]!
  const shift = options.matchTone === true ? toneShift(orig.data, made, i => mask.data[i * mask.info.channels] === 0, w, h) : undefined
  for (let i = 0; i < w * h; i++) {
    const a = mask.data[i * mask.info.channels]! / 255
    for (let c = 0; c < 4; c++) {
      const tone = a > 0 && c < 3 && shift !== undefined ? shift(i % w, Math.floor(i / w), c) : 0
      out[i * 4 + c] = Math.min(255, Math.max(0, Math.round((made(i, c) + tone) * a + orig.data[i * 4 + c]! * (1 - a))))
    }
  }
  return await s(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer()
}

export interface Expansion { top?: number; right?: number; bottom?: number; left?: number }

/**
 * Outpaint preparation: grow the canvas of `source` by the given pixels. Returns the expanded image (new area filled by edge
 * replication so models see plausible context rather than a hard border) and the canonical mask (white = new area, plus a small
 * `overlap` band of existing pixels so the seam is repainted coherently).
 */
export async function expandCanvas(source: Uint8Array, by: Expansion, options: { overlap?: number } = {}): Promise<{ image: Uint8Array; mask: Uint8Array; width: number; height: number }> {
  const s = await sharp()
  const meta = await s(source).metadata()
  const w = meta.width; const h = meta.height
  if (w === undefined || h === undefined) throw new AdapterError('invalid', 'The source image has no dimensions')
  const top = Math.round(by.top ?? 0); const right = Math.round(by.right ?? 0); const bottom = Math.round(by.bottom ?? 0); const left = Math.round(by.left ?? 0)
  if ([top, right, bottom, left].some(v => v < 0 || !Number.isFinite(v))) throw new AdapterError('invalid', 'Expansion values must be zero or positive')
  if (top + right + bottom + left === 0) throw new AdapterError('invalid', 'Choose at least one side to expand')
  const nw = w + left + right; const nh = h + top + bottom
  if (nw > 8192 || nh > 8192) throw new AdapterError('invalid', `The expanded image would be ${String(nw)}x${String(nh)}; the limit is 8192 px per side`)
  const overlap = Math.max(0, Math.min(options.overlap ?? 16, Math.floor(Math.min(w, h) / 4)))
  const image = await s(source).extend({ top, bottom, left, right, extendWith: 'copy' }).png().toBuffer()
  const m = new Uint8Array(nw * nh)
  const x0 = left + (left > 0 ? overlap : 0); const x1 = left + w - (right > 0 ? overlap : 0)
  const y0 = top + (top > 0 ? overlap : 0); const y1 = top + h - (bottom > 0 ? overlap : 0)
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) m[y * nw + x] = x >= x0 && x < x1 && y >= y0 && y < y1 ? 0 : 255
  const mask = await s(m, { raw: { width: nw, height: nh, channels: 1 } }).png({ compressionLevel: 9 }).toBuffer()
  return { image, mask, width: nw, height: nh }
}

/** How a model consumes the mask, decided from its descriptor: the single place inpaint routing is defined. */
export function inpaintRoute(model: { inpaintMode?: InpaintMode; maskPolarity?: MaskPolarity }): { mode: InpaintMode; polarity: MaskPolarity } {
  return { mode: model.inpaintMode ?? 'mask', polarity: model.maskPolarity ?? 'white-edit' }
}
