import { useEffect, useState, useRef } from 'react'
import { Eraser, Brush, Undo2 } from 'lucide-react'
import { Modal, Button, Notice, useApp } from './base.jsx'
import { api } from '../client.mjs'
async function load(src) {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}
function stroke(ctx, pattern, { width, mode, points }) {
  ctx.save()
  ctx.globalCompositeOperation = mode === 'erase' ? 'destination-out' : 'source-over'
  ctx.lineWidth = width
  ctx.strokeStyle = pattern
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(...points[0])
  for (const point of points.slice(1)) ctx.lineTo(...point)
  if (points.length === 1) ctx.lineTo(points[0][0] + 0.01, points[0][1])
  ctx.stroke()
  ctx.restore()
}
export default function Retouch({ file, close, apply }) {
  const { t, num } = useApp()
  const [width, resize] = useState(25),
    [mode, choose] = useState('erase'),
    [error, setError] = useState(''),
    [ready, setReady] = useState(false)
  const [actions, count] = useState(0)
  const canvas = useRef(),
    handle = useRef({ path: [], image: null, pattern: null, current: null })
  function replay() {
    const el = canvas.current,
      ctx = el.getContext('2d', { willReadFrequently: true }),
      h = handle.current
    ctx.clearRect(0, 0, el.width, el.height)
    ctx.drawImage(h.image, 0, 0, el.width, el.height)
    for (const step of h.path) stroke(ctx, h.pattern, step)
    count(h.path.length)
  }
  useEffect(() => {
    let mounted = true
    ;(async () => {
      const orig = await load(file.src)
      let mask
      try {
        mask = await load(
          await api('cutout', { example: file.example, data: file.data, media: file.media }),
        )
      } catch (e) {
        if (!['noSubject', 'modelError'].includes(e.code)) throw e
        mask = orig
        if (mounted) setError(e.code)
      }
      if (!mounted) return
      const el = canvas.current
      const r = Math.min(1, 1600 / Math.max(mask.width, mask.height))
      el.width = Math.round(mask.width * r)
      el.height = Math.round(mask.height * r)
      const source = document.createElement('canvas')
      source.width = el.width
      source.height = el.height
      source.getContext('2d').drawImage(orig, 0, 0, source.width, source.height)
      const h = handle.current
      h.pattern = el.getContext('2d', { willReadFrequently: true }).createPattern(source, 'no-repeat')
      h.image = mask
      h.original = orig
      h.mask = mask
      replay()
      setReady(true)
    })().catch((e) => {
      if (mounted) setError(typeof e.code === 'string' ? e.code : 'invalidImage')
    })
    return () => {
      mounted = false
    }
  }, [])
  function point(e) {
    const el = canvas.current,
      rect = el.getBoundingClientRect()
    return [
      ((e.clientX - rect.left) * el.width) / rect.width,
      ((e.clientY - rect.top) * el.height) / rect.height,
    ]
  }
  function begin(e) {
    if (!ready || e.button !== 0) return
    canvas.current.setPointerCapture(e.pointerId)
    const h = handle.current
    h.current = {
      width: (width * canvas.current.width) / canvas.current.getBoundingClientRect().width,
      mode,
      points: [point(e)],
    }
    h.path.push(h.current)
    stroke(canvas.current.getContext('2d'), h.pattern, h.current)
    count(h.path.length)
  }
  function draw(e) {
    const h = handle.current,
      step = h.current
    if (!step || !canvas.current.hasPointerCapture(e.pointerId)) return
    const xy = point(e)
    stroke(canvas.current.getContext('2d'), h.pattern, { ...step, points: [step.points.at(-1), xy] })
    step.points.push(xy)
  }
  function reset(key) {
    const h = handle.current
    h.path = []
    h.image = h[key]
    replay()
  }
  function submit() {
    const el = canvas.current
    const output = el.toDataURL('image/png')
    if (output.length > 8388608) {
      setError('fileSize')
      return
    }
    apply({ data: output, src: output, label: file.label, sample: !!(file.sample || file.example) })
  }
  return (
    <Modal title={t('refine')} close={close} wide>
      <div className="stack">
        <div className="row wrap">
          <Button
            icon={Eraser}
            variant={mode === 'erase' ? 'secondary' : ''}
            onClick={() => choose('erase')}
          >
            {t('erase')}
          </Button>
          <Button
            icon={Brush}
            variant={mode === 'repair' ? 'secondary' : ''}
            onClick={() => choose('repair')}
          >
            {t('repair')}
          </Button>
          <Button
            disabled={!actions}
            icon={Undo2}
            onClick={() => {
              handle.current.path.pop()
              replay()
            }}
          >
            {t('undo')}
          </Button>
          <label className="row">
            {t('brush')}{' '}
            <input
              type="range"
              min="2"
              max="90"
              value={width}
              onChange={(e) => resize(Number(e.target.value))}
            />
            {num(width)}
          </label>
        </div>
        {!ready && !error && <p>{t('loading')}</p>}
        {error && <Notice error>{t(error)}</Notice>}
        <div className="cutout">
          <canvas
            ref={canvas}
            onPointerDown={begin}
            onPointerMove={draw}
            onLostPointerCapture={() => (handle.current.current = null)}
            aria-label={t('refine')}
          />
        </div>
        <small>{t('maskHint')}</small>
        <div className="row wrap end">
          <Button disabled={!ready} onClick={() => reset('original')}>
            {t('original')}
          </Button>
          <Button disabled={!ready} onClick={() => reset('mask')}>
            {t('reset')}
          </Button>
          <Button variant="primary" disabled={!ready} onClick={submit}>
            {t('apply')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
