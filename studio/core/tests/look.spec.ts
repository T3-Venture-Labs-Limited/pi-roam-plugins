// The page looks like the rest of Pi as long as its sheets take their colours, corners and text sizes from Pi's tokens. What lies on a
// photograph or a film (white marks, dark glass) is the same in every theme and is fenced in its sheet: `artwork:start` … `artwork:end` around
// rules, `artwork:ok` on one line.
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..')
const SHEETS = ['web.css', ...globSync('core/src/**/*.css', { cwd: ROOT })]

const NOT_PIS: readonly [string, RegExp][] = [
  ['a colour', /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|:\s*(white|black)\b/i],
  ['a corner', /border(?:-[a-z]+)*-radius:(?!\s*(?:0|inherit|50%|var\(--semantic-dimension-radius-)[^;]*;)/],
  ['a text size', /font(?:-size)?:(?!\s*(?:0|inherit|var\(--semantic-))[^;]*\d/],
  ['a name of ohmydsh', /--dsw-/],
]

/** The sheet's lines outside its artwork, comments blanked, each with its number. */
function lines(sheet: string): { at: string; text: string }[] {
  let art = false
  return readFileSync(join(ROOT, sheet), 'utf8').split('\n').flatMap((line, i) => {
    if (line.includes('artwork:start')) art = true
    const skip = art || line.includes('artwork:ok')
    if (line.includes('artwork:end')) art = false
    return skip ? [] : [{ at: `${sheet}:${String(i + 1)}`, text: line.replace(/\/\*.*?\*\//g, '') }]
  })
}

describe('the sheets use Pi\'s tokens', () => {
  it.each(SHEETS)('%s', (sheet) => {
    const found = lines(sheet).flatMap(({ at, text }) => NOT_PIS.filter(([, wrong]) => wrong.test(text)).map(([what]) => `${at} has ${what} of its own: ${text.trim().slice(0, 90)}`))
    expect(found).toEqual([])
  })
})
