// Text labels for the simple view: type a few words, get them as big as the
// label allows, without any size or position settings. Drawn at the
// selected printer's resolution, so it prints through the image path like
// the nametag (any printer type).
//
// - Fixed-size labels: the text fills the label, laid out along its long
//   side. A single line of several words is also tried wrapped onto up to
//   four lines; whichever gives the biggest letters wins.
// - Wide endless rolls: the text runs across the roll and the label is only
//   as long as the text needs. Letters are capped at a third of the roll
//   width, so a short word doesn't turn into a long strip of paper.
// - Narrow endless tape (under 30mm): the text runs along the tape at full
//   height, like a label maker.

import { state } from './app-state'
import { loadFont } from './editor'
import type { PrinterInfo } from './types'

const LINE_HEIGHT = 1.15     // line pitch, in font sizes
const NARROW_TAPE_MM = 30    // narrower endless rolls get the text along the tape
const MAX_WRAP_LINES = 4
const PREFERRED_FONT = 'Hack-Bold'

// Bold and plain: reads well on a thermal print. Falls back to whatever
// fonts the server offers.
function labelFont(): string {
  const names = state.fonts.map(f => f.name)
  if (names.includes(PREFERRED_FONT)) return PREFERRED_FONT
  return names.includes(state.fontName) ? state.fontName : (names[0] ?? '')
}

const mmToPx = (mm: number, dpi: number): number => Math.round((mm / 25.4) * dpi)

// Measures text at 100px; every size below scales from that.
function measurer(family: string): (text: string) => number {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = `100px ${family}`
  return text => ctx.measureText(text).width || 1
}

// The split of `words` onto at most `lines` lines with the narrowest widest
// line: binary search on the line width, filling lines greedily.
function wrap(words: string[], lines: number, width: (t: string) => number): string[] {
  const fill = (max: number): string[] => {
    const out: string[] = []
    let cur = ''
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w
      if (cur && width(next) > max) { out.push(cur); cur = w } else cur = next
    }
    if (cur) out.push(cur)
    return out
  }
  let lo = Math.max(...words.map(width))
  let hi = width(words.join(' '))
  for (let i = 0; i < 24 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2
    if (fill(mid).length <= lines) hi = mid
    else lo = mid
  }
  return fill(hi)
}

// The layouts worth trying: the lines as typed, and for one line of several
// words, that line wrapped onto 2..MAX_WRAP_LINES lines.
function candidateLayouts(lines: string[], width: (t: string) => number): string[][] {
  const out = [lines]
  if (lines.length === 1) {
    const words = lines[0].split(/\s+/).filter(Boolean)
    for (let k = 2; k <= Math.min(MAX_WRAP_LINES, words.length); k++) out.push(wrap(words, k, width))
  }
  return out
}

// The layout giving the biggest font size; more lines only when it is
// clearly bigger (5%), so short text stays on one line.
function bestLayout(layouts: string[][], sizeFor: (lines: string[]) => number): { lines: string[]; size: number } {
  let best = { lines: layouts[0], size: sizeFor(layouts[0]) }
  for (const lines of layouts.slice(1)) {
    const size = sizeFor(lines)
    if (size > best.size * 1.05) best = { lines, size }
  }
  return best
}

function drawLines(ctx: CanvasRenderingContext2D, lines: string[], family: string, size: number, cx: number, cy: number): void {
  ctx.font = `${size}px ${family}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const pitch = size * LINE_HEIGHT
  const top = cy - (lines.length * pitch) / 2
  lines.forEach((line, i) => ctx.fillText(line, cx, top + (i + 0.5) * pitch))
}

function whiteCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  return [c, ctx]
}

// Turns a landscape drawing a quarter turn, so its height runs across the roll.
function toPortrait(art: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = art.height
  out.height = art.width
  const ctx = out.getContext('2d')!
  ctx.translate(0, out.height)
  ctx.rotate(-Math.PI / 2)
  ctx.drawImage(art, 0, 0)
  return out
}

export async function renderTextLabel(printer: PrinterInfo, text: string, opts: { placeholder?: boolean } = {}): Promise<HTMLCanvasElement> {
  const fontName = labelFont()
  const info = state.fonts.find(f => f.name === fontName)
  if (info) await loadFont(info)
  const family = fontName ? `'${fontName}', sans-serif` : 'sans-serif'
  const width = measurer(family)

  const typed = text.split('\n').map(l => l.trim()).filter(Boolean)
  const lines = typed.length ? typed : ['Your text']
  const ink = opts.placeholder ? '#bbb' : '#000'
  const widest = (ls: string[]): number => Math.max(...ls.map(width))

  const rollPx = mmToPx(printer.label.width, printer.dpi)
  const endless = !(printer.label.length > 0)

  // Narrow tape: along the tape, full height, as long as it needs.
  if (endless && printer.label.width < NARROW_TAPE_MM) {
    const pad = rollPx * 0.1
    const size = (rollPx - 2 * pad) / (lines.length * LINE_HEIGHT)
    const length = (widest(lines) * size) / 100 + 2 * rollPx * 0.25
    const [art, ctx] = whiteCanvas(length, rollPx)
    ctx.fillStyle = ink
    drawLines(ctx, lines, family, size, art.width / 2, art.height / 2)
    return toPortrait(art)
  }

  // Wide roll: across the roll, wrapped if that makes it bigger, capped size.
  if (endless) {
    const pad = rollPx * 0.06
    const availW = rollPx - 2 * pad
    const cap = rollPx / 3
    const best = bestLayout(candidateLayouts(lines, width), ls => Math.min((availW * 100) / widest(ls), cap))
    const length = best.lines.length * best.size * LINE_HEIGHT + 2 * pad + rollPx * 0.04
    const [out, ctx] = whiteCanvas(rollPx, length)
    ctx.fillStyle = ink
    drawLines(ctx, best.lines, family, best.size, out.width / 2, out.height / 2)
    return out
  }

  // Fixed label: fill it, along its long side.
  const hPx = mmToPx(printer.label.length, printer.dpi)
  const portrait = hPx > rollPx
  const LW = portrait ? hPx : rollPx
  const LH = portrait ? rollPx : hPx
  // Round labels lose their corners: keep to the middle.
  const pad = LH * (printer.label.isRound ? 0.16 : 0.07)
  const availW = LW - 2 * pad
  const availH = LH - 2 * pad
  const best = bestLayout(candidateLayouts(lines, width), ls =>
    Math.min((availW * 100) / widest(ls), availH / (ls.length * LINE_HEIGHT)))
  const [art, ctx] = whiteCanvas(LW, LH)
  ctx.fillStyle = ink
  drawLines(ctx, best.lines, family, best.size, LW / 2, LH / 2)
  return portrait ? toPortrait(art) : art
}
