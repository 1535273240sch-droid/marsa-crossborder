import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'
import { openStore, now } from '../server/store.mjs'
import { createJobs } from '../server/jobs.mjs'
test('F4 · real photos, source size, white corners, two scenes, Arabic, ordered grid, failed retry and cleanup', async (t) => {
  const s = openStore(':memory:'),
    owner = 'qa'
  s.run('INSERT INTO users VALUES(?,?,?,?,?,?)', owner, 'files@qa.test', 'hash', 'hash', '{}', now())
  t.after(() => s.db.close())
  const jobs = createJobs(s)
  t.after(()=>jobs.shutdown())
  const outputDir = path.resolve('qa/products')
  fs.mkdirSync(outputDir, { recursive: true })
  async function wait(id) {
    let job
    for (let i = 0; i < 250; i++) {
      job = s.get(owner, 'job', id)
      if (['done', 'failed'].includes(job.status)) return job
      await delay(40)
    }
    throw Error('render timed out')
  }
  const source = fs.readFileSync('assets/examples/bottle.jpg')
  const file = { data: 'data:image/jpeg;base64,' + source.toString('base64') }
  const tests = [
    { type: 'white', files: [file] },
    { type: 'scene', scene: 'forest', format: 'jpg', files: [file] },
    { type: 'scene', scene: 'studio', files: [{ example: 'headset' }] },
    { type: 'feature', text: '手提购物袋\nحقيبة تسوّق', confirmed: true, files: [{ example: 'bag' }] },
    {
      type: 'grid',
      files: [{ example: 'bottle' }, { example: 'mug' }],
      labels: ['雾绿 · 随行杯', '白釉 · 马克杯'],
    },
  ]
  for (const entry of tests) {
    const queued = jobs.create(owner, entry)
    assert.equal(queued.status, 'queued')
    const j = await wait(queued.id)
    assert.equal(j.status, 'done', j.error)
    assert.equal(j.progress, 100)
    const { bytes, mime } = s.media(owner, j.output)
    const meta = await sharp(bytes).metadata()
    assert.equal(meta.width, 1200)
    assert.equal(meta.height, 1200)
    assert.equal(mime, entry.format === 'jpg' ? 'image/jpeg' : 'image/png')
    fs.writeFileSync(
      path.join(outputDir, entry.type + (entry.scene ? '-' + entry.scene : '') + '.' + j.format),
      bytes,
    )
    if (entry.type === 'white') {
      const p = await sharp(bytes).removeAlpha().raw().toBuffer()
      for (const index of [0, 1199, 1199 * 1200, 1200 * 1200 - 1])
        assert.deepEqual([...p.subarray(index * 3, index * 3 + 3)], [255, 255, 255])
      assert.ok(p[(600 * 1200 + 600) * 3] < 180)
    }
    if (entry.type === 'grid') {
      assert.deepEqual(j.labels, entry.labels)
      const colors = await sharp(bytes).removeAlpha().raw().toBuffer()
      const left = (460 * 1200 + 300) * 3,
        right = (460 * 1200 + 900) * 3
      assert.ok(colors[left] < 160 && colors[right] > 175)
    }
  }
  const bad = jobs.create(owner, { type: 'white', files: [{ data: 'data:image/png;base64,YmFk' }] })
  const failed = await wait(bad.id)
  assert.equal(failed.error, 'invalidImage')
  const retry = await wait(jobs.retry(owner, { id: bad.id }).id)
  assert.equal(retry.status, 'failed')
  assert.equal(s.first("SELECT count(*) AS total FROM audit WHERE action='renderFailed'").total, 2)
  jobs.remove(owner, bad.id)
  assert.throws(() => s.media(owner, failed.inputs[0]), /forbidden/)
  assert.throws(
    () => jobs.create(owner, { type: 'grid', files: [file, file], labels: ['one'] }),
    /needLabels/,
  )
  assert.throws(
    () => jobs.create(owner, { type: 'feature', files: [file], text: 'No approval' }),
    /confirmFeature/,
  )
  assert.throws(() => jobs.create(owner, { type: 'white', files: [], size: 1 }), /invalidJob/)
  assert.equal(s.list(owner, 'job').length, tests.length)
})
