// Debounced on-screen preview, shared by every control panel that can
// affect the rendered label (image, text overlay, barcode, printer choice).
// One view owns the preview at a time (the expert Label tab or the simple
// view, see setPreviewTarget), each with its own canvas and renderer.
import { renderLabel } from './editor'
import { state } from './app-state'
import type { PrinterInfo } from './types'

export type PreviewRenderer = (printer: PrinterInfo) => Promise<HTMLCanvasElement>

// Render the on-screen preview as plain grayscale instead of the actual
// dithered print pattern -- a dither is a print-resolution pattern that
// aliases badly once the browser scales it down to fit the preview box,
// making the preview look worse than the actual print. Print/Download
// still render pixel-for-pixel what gets sent to the printer.
const defaultRenderer: PreviewRenderer = printer => renderLabel(state, printer, { preview: true })

let previewTimer: number | null = null
let previewCanvas: HTMLCanvasElement | null = null
let renderer: PreviewRenderer = defaultRenderer
let previewRendering = false
let previewPending = false

export function setPreviewTarget(canvas: HTMLCanvasElement, render: PreviewRenderer = defaultRenderer): void {
  previewCanvas = canvas
  renderer = render
}

export function setPreviewCanvas(canvas: HTMLCanvasElement): void {
  setPreviewTarget(canvas)
}

export function schedulePreview(): void {
  if (previewTimer !== null) clearTimeout(previewTimer)
  previewTimer = window.setTimeout(() => updatePreview(), 300)
}

async function updatePreview(): Promise<void> {
  if (!previewCanvas) return
  const printer = state.printers[state.selectedPrinterIndex]
  if (!printer) {
    const ctx = previewCanvas.getContext('2d')!
    ctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height)
    return
  }

  // A change that comes in mid-render is drawn right after, not dropped.
  if (previewRendering) { previewPending = true; return }
  previewRendering = true
  const canvas = previewCanvas
  try {
    const rendered = await renderer(printer)
    canvas.width = rendered.width
    canvas.height = rendered.height
    canvas.getContext('2d')!.drawImage(rendered, 0, 0)
  } catch (e) {
    console.error('Preview render error:', e)
  } finally {
    previewRendering = false
    if (previewPending) {
      previewPending = false
      void updatePreview()
    }
  }
}
