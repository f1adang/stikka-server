import { el, btn } from './dom-helpers'

export function buildWebcamDialog(onCapture: (dataURL: string) => void): { dialog: HTMLDialogElement; open: () => void } {
  const video = document.createElement('video')
  video.className = 'webcam-video'
  video.autoplay = true
  video.playsInline = true
  video.muted = true
  const countdownEl = el('div', { class: 'countdown hidden' })
  const captureBtn = btn('Capture', 'btn btn-brand', () => doCapture())
  const cancelBtn = btn('Cancel', 'btn btn-outline', () => {
    stopStream()
    dialog.close()
  })
  const cameraSelect = el('select', { class: 'hidden' })

  const dialog = el('dialog', { class: 'webcam-dialog' },
    el('div', { class: 'webcam-content' },
      el('h3', {}, 'Take a Photo'),
      video,
      countdownEl,
      cameraSelect,
      el('div', { class: 'webcam-actions' }, cancelBtn, captureBtn),
    ),
  )

  let stream: MediaStream | null = null
  // Bumped on every start/stop so a slow getUserMedia from an earlier
  // request can't overwrite the stream of a later one.
  let generation = 0

  function stopStream(): void {
    generation++
    video.srcObject = null
    stream?.getTracks().forEach(t => t.stop())
    stream = null
  }

  async function getStream(deviceId?: string): Promise<MediaStream> {
    if (!deviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } })
      } catch {
        return await navigator.mediaDevices.getUserMedia({ video: true })
      }
    }
    // A specific camera was picked: never fall back to { video: true }, which
    // on iOS silently hands back the front camera. iOS releases the previous
    // camera asynchronously, so the first attempt right after stop() can
    // fail; give it a moment and retry before giving up.
    const constraints = { video: { deviceId: { exact: deviceId } } }
    try {
      return await navigator.mediaDevices.getUserMedia(constraints)
    } catch {
      await new Promise(r => setTimeout(r, 300))
      return await navigator.mediaDevices.getUserMedia(constraints)
    }
  }

  async function startStream(deviceId?: string): Promise<void> {
    stopStream()
    const gen = generation
    const s = await getStream(deviceId)
    if (gen !== generation) {
      s.getTracks().forEach(t => t.stop())
      return
    }
    stream = s
    video.srcObject = s
    video.play().catch(() => {})

    // List the cameras (labels are only available once permission is
    // granted) and show the one actually in use as selected; rebuilding the
    // options otherwise resets the select to the first entry.
    const activeId = s.getVideoTracks()[0]?.getSettings().deviceId ?? deviceId
    const devices = await navigator.mediaDevices.enumerateDevices()
    if (gen !== generation) return
    const cameras = devices.filter(d => d.kind === 'videoinput')
    cameraSelect.replaceChildren(...cameras.map((c, i) =>
      el('option', { value: c.deviceId }, c.label || `Camera ${i + 1}`)))
    if (activeId && cameras.some(c => c.deviceId === activeId)) cameraSelect.value = activeId
    cameraSelect.classList.toggle('hidden', cameras.length <= 1)
  }

  cameraSelect.addEventListener('change', () => {
    startStream(cameraSelect.value).catch(e => {
      alert('Could not switch camera: ' + (e as Error).message)
    })
  })

  async function doCapture(): Promise<void> {
    captureBtn.disabled = true
    countdownEl.classList.remove('hidden')
    for (const n of [3, 2, 1]) {
      countdownEl.textContent = String(n)
      await new Promise(r => setTimeout(r, 1000))
    }
    countdownEl.classList.add('hidden')

    const v = video as HTMLVideoElement
    if (!v.videoWidth) {
      alert('No webcam frame available yet. Try again.')
      captureBtn.disabled = false
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')!.drawImage(v, 0, 0)
    const dataURL = canvas.toDataURL('image/png')
    stopStream()
    dialog.close()
    onCapture(dataURL)
    captureBtn.disabled = false
  }

  function open(): void {
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      alert('Camera access requires HTTPS.')
      return
    }
    dialog.showModal()
    startStream().catch(e => {
      dialog.close()
      alert('Could not access webcam: ' + e.message)
    })
  }

  document.body.append(dialog)
  return { dialog, open }
}
