import { fork } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { transport } from '../src/transport.mjs'
import { starting } from '../src/domain.mjs'
import { session } from './load-server.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const mode = process.argv[2] || 'stress'
const old = mode === 'baseline'
const seconds = mode === 'soak' ? Number(process.argv[3] || 86400) : 0
assert.ok(['baseline', 'stress', 'soak', 'office', 'burst'].includes(mode))
if (mode === 'soak') assert.ok(Number.isInteger(seconds) && seconds >= 30 && seconds <= 86400)
const dir = 'qa/run'
fs.mkdirSync(dir, { recursive: true })
const file = dir + '/perf-' + mode + (seconds ? '-' + seconds : '') + '-' + Date.now() + '.jsonl'
console.log(file)
let running, progress, summary
const emit = (data) => {
  const line = JSON.stringify({ time: new Date().toISOString(), ...data })
  fs.appendFileSync(file, line + '\n')
  if (seconds) {
    if (data.phase === 'running') running = data
    if (data.phase === 'minute') progress = data
    if (data.phase === 'duration') summary = data
    const status =
      data.phase === 'complete'
        ? '已完成，持续时间、写入次数和数据库完整性检查通过'
        : data.phase === 'failed'
          ? '未通过，请检查原始记录'
          : '运行中，尚未完成'
    fs.writeFileSync(
      file + '.md',
      [
        '# 泊岸 V2.6.0 持续稳定性测试',
        '',
        '**' + status + '**',
        '',
        '目标 ' +
          seconds +
          ' 秒，20 个独立模拟账号，每个账号 1,000 件商品，每 3 秒发起一轮工作台状态、商品分页、进度查询或保存利润方案。使用本机临时数据库，开启托管限流与正常调度。',
        '',
        '开始时间（UTC） ' + (running?.start || '准备中'),
        '',
        '最后记录（UTC） ' +
          new Date().toISOString() +
          '。若记录停止更新超过两分钟，请检查测试进程。中断记录不算通过。',
        '',
        '| 指标 | 实测 |',
        '| --- | ---: |',
        '| 已运行秒数 | ' + (summary?.seconds ?? progress?.elapsed ?? 0) + ' |',
        '| 累计成功操作 | ' + (progress?.ops || 0) + ' |',
        '| 已核对写入 | ' + (progress?.writes || 0) + ' |',
        '| 最近一分钟 P95（毫秒） | ' + (progress?.p95 ?? '待测') + ' |',
        '| 最近一分钟服务内存峰值（MiB） | ' + (progress?.peakMiB ?? '待测') + ' |',
        '| 全程分钟 P95 最大值（毫秒） | ' + (summary?.maxP95 ?? '待完成') + ' |',
        '| 服务内存峰值（MiB） | ' + (summary?.peakMiB ?? '待完成') + ' |',
        '| 最长轮次间隔（毫秒） | ' + (summary?.longestGapMs ?? '待完成') + ' |',
        '| SQLite 快速完整性检查 | ' + (data.integrity || '待完成') + ' |',
        '',
        '任意接口错误、写入条数不符、轮次完成度低于 95%、轮次间隔超过 60 秒、最终健康或完整性检查失败，均不会标记通过。',
        '',
      ].join('\n'),
    )
  }
  console.log(line)
}
const child = fork(new URL('./load-server.mjs', import.meta.url), [
  'fixture',
  seconds ? 'scheduled' : 'manual',
])
function receive(m) {
  return new Promise((resolve, reject) => {
    const done = (data) => {
      child.off('exit', exit)
      resolve(data)
    }
    const exit = () => {
      child.off('message', done)
      reject(Error('Fixture exited'))
    }
    child.once('message', done)
    child.once('exit', exit)
    if (m != null) child.send(m)
  })
}
const round = (x) => Math.round(x * 10) / 10
const measure = (a) => {
  a.sort((a, b) => a - b)
  const p = (q) => round(a[Math.ceil(a.length * q) - 1] || 0)
  return { p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) }
}
const sheet = {
  ...starting,
  price: 12,
  weight: 1,
  length: 3,
  width: 5,
  height: 10,
  rate: 0.5,
  perKg: 19,
  name: 'Isolated QA',
}
let exit = false
try {
  const base = await receive()
  assert.ok(base.startsWith('http://127.0.0.1:'))
  const call = transport(base, { pin: async () => null })
  const state = async (i, size) => {
    const value = await call('state', { mode: 'workbench' }, session(i))
    if (
      (old ? value.products.length : value.catalog?.total) !== size ||
      value.user.email !== 'bench-' + i + '@example.invalid'
    )
      throw Error('isolation')
    return value
  }
  let size
  async function seed(n, count) {
    size = count
    await receive({ n, size })
    const sample = await state(0, size)
    emit({ size, users: n, stateBytes: Buffer.byteLength(JSON.stringify(sample)) })
    for (let i = 0; i < 4; i++) await state(i, size)
  }
  async function run(n, rounds, test) {
    const times = [],
      errors = {}
    let writes = 0
    const before = await receive('start')
    const start = performance.now()
    await Promise.all(
      Array.from({ length: n }, async (_, i) => {
        for (let j = 0; j < rounds; j++) {
          const t = performance.now()
          try {
            if (test === 'mix' && (i + j) % 5 === 0) {
              const x = await call('saveSheet', sheet, session(i))
              if (!x.id) throw Error()
              writes++
            } else if (test === 'page') {
              const r = await call('catalogPage', { view: 'library', offset: 0 }, session(i))
              if (r.total !== size || r.items.length !== 24) throw Error()
            } else {
              await state(i, size)
              if (test === 'extension' && old) await call('badge', {}, session(i))
            }
            times.push(performance.now() - t)
          } catch (e) {
            const k = e.code || 'invalid'
            errors[k] = (errors[k] || 0) + 1
          }
        }
      }),
    )
    const elapsed = performance.now() - start
    const { sheets, ...stats } = await receive('end')
    emit({
      size,
      n,
      test,
      rounds,
      completed: times.length,
      errors,
      ...measure(times),
      ops: round((times.length * 1000) / elapsed),
      writes,
      saved: sheets - before.sheets,
      ...stats,
    })
    if (writes !== sheets - before.sheets || times.length !== rounds * n) exit = true
  }
  if (mode === 'baseline' || mode === 'stress') {
    for (const count of [100, 1000]) {
      await seed(20, count)
      for (const n of [1, 5, 20]) await run(n, Math.max(6, Math.ceil(60 / n)), 'state')
      await run(20, 6, 'extension')
      await run(20, 10, 'mix')
    }
    await seed(200, 100)
    for (const n of [50, 100, 200]) await run(n, 4, 'state')
    if (!old) {
      await seed(200, 1000)
      for (const n of [50, 100, 200]) {
        await run(n, 5, 'state')
        await run(n, 5, 'page')
        await run(n, 5, 'mix')
      }
    }
  } else if (mode === 'office') {
    await seed(20, 1000)
    await receive('hosted')
    const start = performance.now()
    let ok = 0,
      limited = 0
    await Promise.all(
      [0, 1].map(async (i) => {
        for (let k = 0; k < 66; k++) {
          await sleep(Math.max(0, start + k * 900 - performance.now()))
          try {
            await state(i, 1000)
            ok++
            await call('badge', {}, session(i))
            ok++
          } catch (e) {
            if (e.code !== 'rateLimited') throw e
            limited++
          }
        }
      }),
    )
    emit({ ok, limited, ms: round(performance.now() - start) })
    if (limited) exit = true
  } else if (mode === 'burst') {
    await seed(200, 100)
    await receive('hosted')
    for (const n of [50, 100, 200]) await run(n, 6, 'state')
  } else {
    await seed(20, 1000)
    await receive('hosted')
    const start = performance.now()
    const until = start + seconds * 1000
    let roundIndex = 0,
      ops = 0,
      writes = 0,
      maxP95 = 0,
      peakMiB = 0,
      prev = start,
      longestGap = 0
    emit({ phase: 'running', seconds, start: new Date().toISOString(), pid: process.pid })
    while (performance.now() < until) {
      const times = []
      const deadline = Math.min(until, performance.now() + 60000)
      while (performance.now() < deadline) {
        const tick = performance.now()
        longestGap = Math.max(longestGap, tick - prev)
        prev = tick
        await Promise.all(
          Array.from({ length: 20 }, async (_, i) => {
            const t = performance.now()
            if (i === roundIndex % 20 && roundIndex % 3 === 0) {
              const item = await call('saveSheet', sheet, session(i))
              assert.ok(item.id)
              writes++
            } else if ((i + roundIndex) % 4 === 0) {
              const r = await call(
                'catalogPage',
                { view: 'library', offset: 24 * (roundIndex % 40) },
                session(i),
              )
              assert.equal(r.total, 1000)
              assert.equal(r.items.length, 24)
            } else if ((i + roundIndex) % 3 === 0) {
              const r = await call('activity', {}, session(i))
              assert.ok(r.revision)
            } else await state(i, 1000)
            ops++
            times.push(performance.now() - t)
          }),
        )
        roundIndex++
        await sleep(Math.max(0, Math.min(tick + 3000, deadline) - performance.now()))
      }
      const stats = await receive('tick')
      assert.equal(stats.sheets, writes)
      const metrics = measure(times)
      peakMiB = Math.max(peakMiB, stats.peakMiB)
      maxP95 = Math.max(maxP95, metrics.p95)
      emit({
        phase: 'minute',
        elapsed: round((performance.now() - start) / 1000),
        ops,
        writes,
        ...metrics,
        ...stats,
      })
    }
    emit({
      phase: 'duration',
      seconds: round((performance.now() - start) / 1000),
      ops,
      writes,
      maxP95,
      peakMiB,
      longestGapMs: round(longestGap),
    })
    if (longestGap > 60000 || roundIndex < (seconds / 3) * 0.95) exit = true
  }
  const final = await receive('check')
  assert.equal(final.integrity, 'ok')
  assert.equal((await fetch(base + '/health')).status, 200)
  emit({ phase: exit ? 'failed' : 'complete', ...final })
  if (exit) process.exitCode = 1
} catch (e) {
  emit({ phase: 'failed', code: e.code || e.name })
  throw e
} finally {
  if (child.connected) child.send('stop')
}
