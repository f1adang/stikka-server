// Simple view: the default screen. Pick a printer, pick what to print (an
// upload, a random cat or dog, a webcam photo, a nametag or a text label),
// print. All the
// fine tuning (levels, text, barcodes, ZPL, ...) lives in expert mode (see
// ui.ts), whose settings still apply here.

import * as api from './api'
import { state } from './app-state'
import { renderLabel } from './editor'
import { handleFileUpload, loadRandomImage } from './image-controls'
import { renderNametag } from './nametag-tab'
import { renderTextLabel } from './text-label'
import { schedulePreview, setPreviewTarget } from './preview'
import type { PrinterInfo } from './types'
import { el, btn } from './dom-helpers'

type TileId = 'upload' | 'cat' | 'dog' | 'webcam' | 'nametag' | 'text'
type Mode = 'image' | 'nametag' | 'text'

// 24×24 line icons, drawn in the tile's text colour.
const ICONS: Record<TileId, string> = {
  upload: '<path d="M12 15V4M7 9l5-5 5 5"/><path d="M4 15v5h16v-5"/>',
  cat: '<path d="M4 3l4.5 4h7L20 3v10a8 8 0 0 1-16 0z"/><circle cx="9" cy="12.5" r="1"/><circle cx="15" cy="12.5" r="1"/><path d="M11 16h2l-1 1z"/>',
  dog: '<path d="M6 5h12v9a6 6 0 0 1-12 0z"/><path d="M6 5C3 5 2 9 2 13l4-1M18 5c3 0 4 4 4 8l-4-1"/><circle cx="9.5" cy="10.5" r="1"/><circle cx="14.5" cy="10.5" r="1"/><path d="M10.5 15h3l-1.5 1.5z"/>',
  webcam: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
  nametag: '<rect x="2" y="5" width="20" height="14"/><path d="M2 10h20M6 15h12"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
}

function icon(id: TileId): HTMLElement {
  const span = el('span', { class: 'simple-tile-icon', 'aria-hidden': 'true' })
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${ICONS[id]}</svg>`
  return span
}

export interface SimpleView {
  root: HTMLElement
  // Makes this view's canvas the preview target and redraws it.
  activate(): void
}

export function buildSimpleView(opts: {
  webcam: { open: () => void }
  printerSel: HTMLSelectElement
  printerStateEl: HTMLElement
  nametagEnabled: boolean
}): SimpleView {
  let mode: Mode = 'image'

  // ── Preview ──
  const canvas = el('canvas', { class: 'preview-canvas' })
  const hint = el('div', { class: 'simple-hint' }, 'Pick something to print below')
  const preview = el('div', { class: 'preview-wrap simple-preview' }, canvas, hint)

  // ── Nametag fields ──
  const nameInput = el('input', { type: 'text', class: 'text-input', placeholder: 'Your name', maxlength: '40', autocomplete: 'off', enterkeyhint: 'done' })
  const subtitleInput = el('input', { type: 'text', class: 'text-input', placeholder: 'Second line (optional)', maxlength: '40', autocomplete: 'off', enterkeyhint: 'done' })
  const nametagFields = el('div', { class: 'simple-fields hidden' }, nameInput, subtitleInput)
  nameInput.addEventListener('input', schedulePreview)
  subtitleInput.addEventListener('input', schedulePreview)
  const nametagFont = (): string => {
    const names = state.fonts.map(f => f.name)
    return names.includes(state.fontName) ? state.fontName : (names[0] ?? 'sans-serif')
  }
  const nametagOptions = () => ({
    name: nameInput.value.trim(),
    subtitle: subtitleInput.value.trim(),
    fontName: nametagFont(),
  })

  // ── Text label field ──
  const labelInput = el('textarea', { class: 'text-input', placeholder: 'Label text: one or more lines', maxlength: '200', autocomplete: 'off' })
  labelInput.rows = 3
  const labelFields = el('div', { class: 'simple-fields hidden' }, labelInput)
  labelInput.addEventListener('input', schedulePreview)

  // ── Tiles ──
  const uploadInput = el('input', { type: 'file', accept: 'image/*,.pdf', class: 'hidden' })
  uploadInput.addEventListener('change', () => {
    const f = uploadInput.files?.[0]
    uploadInput.value = '' // so picking the same file again still fires
    if (f) { setMode('image'); void handleFileUpload(f) }
  })

  const tiles = new Map<TileId, HTMLButtonElement>()
  function tile(id: TileId, label: string, onClick: () => void | Promise<void>): HTMLButtonElement {
    const b = el('button', { class: 'simple-tile', type: 'button' }, icon(id), el('span', { class: 'simple-tile-label' }, label))
    b.addEventListener('click', async () => {
      if (b.classList.contains('busy')) return
      b.classList.add('busy')
      try { await onClick() } finally { b.classList.remove('busy') }
    })
    tiles.set(id, b)
    return b
  }

  const tileRow = el('div', { class: 'simple-tiles' },
    tile('upload', 'Upload', () => uploadInput.click()),
    tile('cat', 'Cat', () => { setMode('image'); return loadRandomImage('cat') }),
    tile('dog', 'Dog', () => { setMode('image'); return loadRandomImage('dog') }),
    tile('webcam', 'Webcam', () => { setMode('image'); opts.webcam.open() }),
    ...(opts.nametagEnabled ? [tile('nametag', 'Nametag', () => { setMode('nametag'); nameInput.focus() })] : []),
    tile('text', 'Label', () => { setMode('text'); labelInput.focus() }),
    uploadInput,
  )
  tileRow.style.setProperty('--tile-count', String(tiles.size))

  // Drop an image anywhere on the preview.
  preview.addEventListener('dragover', e => { e.preventDefault(); preview.classList.add('drag-over') })
  preview.addEventListener('dragleave', () => preview.classList.remove('drag-over'))
  preview.addEventListener('drop', e => {
    e.preventDefault()
    preview.classList.remove('drag-over')
    const f = e.dataTransfer?.files[0]
    if (f) { setMode('image'); void handleFileUpload(f) }
  })

  function setMode(m: Mode): void {
    mode = m
    nametagFields.classList.toggle('hidden', m !== 'nametag')
    labelFields.classList.toggle('hidden', m !== 'text')
    syncUI()
    schedulePreview()
  }

  // Tile highlight and the empty-preview hint follow what is on the label.
  function syncUI(): void {
    const active = mode !== 'image' ? mode : state.sourceImageURL ? state.imageSourceKind : null
    for (const [id, b] of tiles) b.classList.toggle('active', id === active)
    hint.classList.toggle('hidden', mode !== 'image' || !!state.sourceImageURL)
  }

  async function render(printer: PrinterInfo): Promise<HTMLCanvasElement> {
    syncUI()
    if (mode === 'nametag') {
      const o = nametagOptions()
      return renderNametag(printer, { ...o, placeholder: !o.name })
    }
    if (mode === 'text') return renderTextLabel(printer, labelInput.value, { placeholder: !labelInput.value.trim() })
    return renderLabel(state, printer, { preview: true })
  }

  // ── Print ──
  const statusEl = el('div', { class: 'status-msg hidden' })
  let statusTimer: number | null = null
  function showStatus(msg: string, ok: boolean, autoDismissMs = 3500): void {
    if (statusTimer !== null) clearTimeout(statusTimer)
    statusEl.textContent = msg
    statusEl.className = 'status-msg ' + (ok ? 'status-ok' : 'status-err')
    if (autoDismissMs > 0) statusTimer = window.setTimeout(() => statusEl.classList.add('hidden'), autoDismissMs)
  }

  const printBtn = btn('Print', 'btn btn-primary btn-large simple-print', async () => {
    const printer = state.printers[state.selectedPrinterIndex]
    if (!printer) { showStatus('No printer online.', false); return }
    if (mode === 'nametag' && !nameInput.value.trim()) { showStatus('Enter a name first.', false); nameInput.focus(); return }
    if (mode === 'text' && !labelInput.value.trim()) { showStatus('Enter the label text first.', false); labelInput.focus(); return }
    if (mode === 'image' && !state.sourceImageURL) { showStatus('Pick something to print first.', false); return }
    printBtn.disabled = true
    statusEl.classList.add('hidden')
    try {
      const rendered = mode === 'nametag' ? await renderNametag(printer, nametagOptions())
        : mode === 'text' ? await renderTextLabel(printer, labelInput.value)
        : await renderLabel(state, printer)
      await api.printImage(printer.index, rendered.toDataURL('image/png'))
      // Print statistics have no counter for text labels: they count as prints without an image.
      await api.recordPrint(mode === 'nametag' ? 'nametag' : mode === 'text' ? 'none' : state.imageSourceKind, printer.index)
      showStatus('Sent to the printer!', true)
    } catch (e) {
      showStatus('Print error: ' + (e instanceof Error ? e.message : String(e)), false, 0)
    } finally {
      printBtn.disabled = false
    }
  })
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') nameInput.blur() })
  subtitleInput.addEventListener('keydown', e => { if (e.key === 'Enter') subtitleInput.blur() })

  const root = el('div', { class: 'simple-view' },
    el('div', { class: 'printer-row' }, opts.printerSel),
    opts.printerStateEl,
    preview,
    tileRow,
    nametagFields,
    labelFields,
    printBtn,
    statusEl,
  )

  return {
    root,
    activate() {
      setPreviewTarget(canvas, render)
      syncUI()
      schedulePreview()
    },
  }
}
