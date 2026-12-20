import { renderPool } from './render-pool.mjs'
import { assets } from './connectors.mjs'
import { fail, strict } from './store.mjs'
import { root } from './config.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
const shape = z.object({
  name: z.string().trim().max(100).default(''),
  batch: z.string().uuid().optional(),
  type: z.enum(['white', 'scene', 'feature', 'grid']),
  mode: z.enum(['auto', 'keep']).default('auto'),
  scene: z.enum(['studio', 'forest']).default('studio'),
  size: z.number().int().min(512).max(2400).default(1200),
  format: z.enum(['png', 'jpg']).default('png'),
  labels: z.array(z.string().trim().max(24)).max(4).default([]),
  text: z.string().trim().max(140).default(''),
  confirmed: z.boolean().default(false),
})
export function createJobs(s) {
  const pool = renderPool()
  let busy = false,
    stopped = false
  const queue = []
  async function drain() {
    if (busy || stopped) return
    busy = true
    try {
      while (queue.length && !stopped) {
        const { owner, id } = queue.shift()
        const job = s.get(owner, 'job', id)
        const change = (more) => s.save(owner, 'job', { ...job, ...more })
        try {
          change({ status: 'working', progress: 10 })
          const inputs = job.inputs.map((key) => s.media(owner, key).bytes)
          const { result, thumb } = await pool.submit(job, inputs, (progress) =>
            change({ status: 'working', progress }),
          )
          s.transaction(() => {
            const output = s.putMedia(owner, result, job.format === 'jpg' ? 'image/jpeg' : 'image/png')
            const preview = s.putMedia(owner, thumb, 'image/jpeg')
            change({ status: 'done', progress: 100, output, preview })
            s.audit(owner, id, 'renderDone', job.type)
          })
        } catch (e) {
          if (stopped) return
          const error = e.publicCode || 'renderError'
          change({ status: 'failed', error, progress: 0 })
          s.audit(owner, id, 'renderFailed', error)
        }
      }
    } finally {
      busy = false
    }
  }
  function enqueue(owner, job) {
    const status = s.save(owner, 'job', { ...job, status: 'queued', error: null, progress: 0 })
    s.audit(owner, status.id, 'renderStart', job.type)
    queue.push({ owner, id: status.id })
    setImmediate(() => drain().catch(() => console.error('Image task interrupted')))
    return status
  }
  function create(owner, data) {
    const parsed = shape.safeParse(data)
    strict(parsed.success, 'invalidJob')
    const job = parsed.data
    strict(
      Array.isArray(data.files) &&
        data.files.length <= 4 &&
        (job.type === 'grid' ? data.files.length >= 2 : data.files.length === 1),
      'selectImages',
    )
    if (job.type === 'grid')
      strict(
        job.labels.length === data.files.length && job.labels.every((v) => v && !/[\r\n]/.test(v)),
        'needLabels',
      )
    if (job.type === 'feature')
      strict(
        job.confirmed &&
          job.text &&
          job.text.split('\n').length <= 3 &&
          job.text.split('\n').every((v) => v.trim() && v.length <= 42),
        'confirmFeature',
      )
    strict(queue.length < 20, 'queueFull')
    const inputs = data.files.map((file) => source(owner, file))
    function mime(bytes) {
      if (bytes[0] === 137) return 'image/png'
      if (bytes[0] === 255) return 'image/jpeg'
      if (bytes.subarray(0, 4).toString() === 'RIFF') return 'image/webp'
      return 'application/octet-stream'
    }
    return s.transaction(() =>
      enqueue(owner, {
        ...job,
        inputs: inputs.map((bytes) => s.putMedia(owner, bytes, mime(bytes))),
        sample: data.files.some((f) => f.example || f.sample),
      }),
    )
  }
  function source(owner, file) {
    strict(file && typeof file === 'object', 'invalidImage')
    if (assets.includes(file.example))
      return fs.readFileSync(path.join(root, 'assets/examples', file.example + '.jpg'))
    if (file.media) return s.media(owner, file.media).bytes
    if (typeof file.data !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(file.data))
      fail('invalidImage')
    const raw = Buffer.from(file.data.split(',')[1], 'base64')
    strict(raw.length > 0 && raw.length <= 6 * 1024 * 1024, 'fileSize')
    return raw
  }
  async function preview(owner, file) {
    const raw = source(owner, file)
    try {
      const img = await pool.submit(null, [raw])
      return 'data:image/png;base64,' + img.toString('base64')
    } catch (e) {
      fail(e.publicCode || 'invalidImage')
    }
  }
  function retry(owner, data) {
    strict(queue.length < 20, 'queueFull')
    const job = s.get(owner, 'job', data.id)
    strict(job.status === 'failed', 'locked')
    if (data.mode === 'keep') job.mode = 'keep'
    return enqueue(owner, job)
  }
  function remove(owner, id) {
    const job = s.get(owner, 'job', id)
    strict(['done', 'failed'].includes(job.status), 'locked')
    s.transaction(() => {
      for (const key of [...job.inputs, job.preview, job.output].filter(Boolean))
        s.run('DELETE FROM media WHERE owner=? AND id=?', owner, key)
      s.remove(owner, 'job', id)
      s.audit(owner, id, 'removed')
    })
  }
  for (const { owner, id, kind } of s.rows(
    "SELECT owner,id,kind FROM records WHERE kind IN ('job','shipment') AND json_extract(content,'$.status') IN ('queued','working','syncing')",
  )) {
    const item = s.get(owner, kind, id)
    if (kind === 'job') enqueue(owner, item)
    else if (kind === 'shipment') {
      s.save(owner, kind, { ...item, status: 'failed', error: 'interrupted' })
      s.audit(owner, id, 'syncFailed', 'interrupted')
    }
  }
  return {
    create,
    retry,
    remove,
    preview,
    shutdown() {
      stopped = true
      pool.close()
    },
  }
}
