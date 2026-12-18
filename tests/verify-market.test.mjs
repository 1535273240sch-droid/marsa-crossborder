import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyMarket } from '../scripts/verify-market.mjs'
import { apiClient } from '../server/noon-api.mjs'
import { desktopAuth } from '../server/market-oauth.mjs'

const me = 'private-owner'
const noon = 'NOON 报表目录和仓库'
const account = {
  country: 'SA',
  warehouse: 'private-site',
  system: 'FBPI',
  keyId: 'private-key-id',
  project: 'private-project',
  writes: ['stock'],
}
const warehouse = {
  warehouse_code: account.warehouse,
  fulfillment_system_code: 'fbpi',
  country_code: 'sa',
  is_active: true,
}
const catalog = { export_categories: [{ export_category_code: 'private-code' }] }
function settings() {
  return {
    timeout: 3000,
    noonAccounts: [account],
    market: {
      googleTrends: true,
      googleAds: { owners: [me], refreshTokenEnv: 'TEST_ONLY', refreshToken: 'private-token' },
    },
  }
}
const readers = () => ({ reportTypes: async () => catalog, warehouses: async () => [warehouse] })
function sample(_cfg, _owner, country, op) {
  const source = { collect: 'google_rss', suggest: 'google_ads', feed: 'noon_search' }[op]
  return {
    source,
    from: '2026-01-01',
    to: '2026-01-02',
    rows: [{ source, country, term: 'private-term', volume: 10, observedAt: '2026-01-02T10:10:00Z' }],
  }
}
const run = (overrides = {}) =>
  verifyMarket({ load: settings, client: readers, pull: sample, pause: async () => {}, ...overrides })

test('NOON verifier performs only login and the two read-only calls, even for write-enabled bindings', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const paths = []
  const send = async (url, init) => {
    const path = new URL(url).pathname
    paths.push(init.method + ' ' + path)
    if (path === '/identity/public/v1/api/login')
      return new Response(null, { headers: { 'set-cookie': 'session=private-cookie; Secure' } })
    if (init.headers.Cookie !== 'session=private-cookie') return new Response(null, { status: 401 })
    if (path === '/impex/v1/export/category/list') return Response.json(catalog)
    if (path === '/warehouse-platform/v1/warehouses/list') return Response.json({ warehouses: [warehouse] })
    return new Response(null, { status: 400 })
  }
  const result = await run({ client: (b, timeout) => apiClient({ ...b, privateKey }, timeout, send) })
  assert.equal(result.exitCode, 0)
  assert.deepEqual(paths, [
    'POST /identity/public/v1/api/login',
    'GET /impex/v1/export/category/list',
    'POST /warehouse-platform/v1/warehouses/list',
  ])
  assert.deepEqual(Object.keys(result.statuses), [
    noon,
    'Google Trends SA',
    'Google Trends AE',
    'Google Ads SA',
    'Google Ads AE',
  ])
  assert.ok(Object.values(result.statuses).every((x) => x === '通过'))
  assert.doesNotMatch(JSON.stringify(result), /private|https?:/)
})

test('readiness fails on any unusable NOON binding or missing authorization, never leaking account details', async () => {
  for (const bad of [
    { reportTypes: async () => ({ export_categories: [] }) },
    { reportTypes: async () => ({ export_categories: [{}] }) },
    { warehouses: async () => [] },
    { warehouses: async () => [{ ...warehouse, is_active: false }] },
    { warehouses: async () => [{ ...warehouse, warehouse_code: 'other' }] },
    { warehouses: async () => [{ ...warehouse, country_code: 'AE' }] },
    { warehouses: async () => [{ ...warehouse, fulfillment_system_code: 'direct_ship' }] },
  ]) {
    const cfg = settings()
    cfg.noonAccounts.push({ ...account, warehouse: 'second-private-site' })
    const result = await run({
      load: () => cfg,
      client: (b) =>
        b === account
          ? { ...readers(), ...bad }
          : { ...readers(), warehouses: async () => [{ ...warehouse, warehouse_code: b.warehouse }] },
    })
    assert.equal(result.exitCode, 1)
    assert.equal(result.statuses[noon], '无有效数据')
  }
  const opt = settings()
  opt.noonAccounts = [{ ...account, marketReports: [{ code: 'unavailable' }] }]
  assert.equal((await run({ load: () => opt })).exitCode, 1)
  const result = await run({
    client: () => ({
      reportTypes: () => {
        throw Object.assign(Error('private-cookie'), { publicCode: 'fAuth' })
      },
    }),
  })
  assert.equal(result.exitCode, 1)
  assert.equal(result.statuses[noon], '缺授权')
  assert.doesNotMatch(JSON.stringify(result), /private/)
})

test('desktop OAuth reads existing credentials without starting, saving, clearing or disconnecting', async () => {
  for (const token of [undefined, 'private-refresh']) {
    const cfg = settings()
    cfg.market.googleAds = { owners: [me] }
    const actions = []
    const auth = (c) =>
      desktopAuth(c, {
        vault: () => ({
          read() {
            actions.push('read')
            return token
          },
          save() {
            actions.push('save')
          },
          clear() {
            actions.push('clear')
          },
        }),
      })
    const queried = []
    const result = await run({
      load: () => cfg,
      auth,
      pull: (c, owner, country, op, seed) => {
        if (op === 'suggest') queried.push([owner, country, seed])
        return sample(c, owner, country, op)
      },
    })
    assert.deepEqual(actions, ['read'])
    assert.deepEqual(
      queried,
      token
        ? [
            [me, 'SA', 'مصباح مكتب'],
            [me, 'AE', 'desk lamp'],
          ]
        : [],
    )
    assert.equal(result.exitCode, token ? 0 : 1)
    assert.equal(result.statuses['Google Ads SA'], token ? '通过' : '缺授权')
  }
})

test('configured feed verifies both markets for all authorized owners and aggregates failures', async () => {
  const cfg = settings()
  cfg.market.keywordFeed = { owners: [me, 'second-owner'] }
  const calls = []
  const result = await run({
    load: () => cfg,
    pull: (c, owner, country, op) => {
      const data = sample(c, owner, country, op)
      if (op === 'feed') {
        calls.push([owner, country])
        if (owner === me && country === 'SA') data.rows = []
        if (owner !== me && country === 'AE') throw Error('private report https://example.invalid/')
      }
      return data
    },
  })
  assert.deepEqual(calls, [
    [me, 'SA'],
    ['second-owner', 'SA'],
    [me, 'AE'],
    ['second-owner', 'AE'],
  ])
  assert.equal(result.exitCode, 1)
  assert.equal(result.statuses['授权网关 SA'], '无有效数据')
  assert.equal(result.statuses['授权网关 AE'], '失败')
  assert.doesNotMatch(JSON.stringify(result), /private|https?:|owner/)
})

test('misconfiguration, denied access, country mixups, and empty keyword data cannot pass readiness', async () => {
  for (const load of [
    () => {
      throw Error('private')
    },
    () => ({ ...settings(), sandbox: true }),
  ]) {
    const result = await run({ load })
    assert.deepEqual(result, { statuses: { 配置: '失败' }, exitCode: 1 })
  }
  const cfg = settings()
  cfg.noonAccounts = []
  delete cfg.market.googleAds
  const missing = await run({ load: () => cfg })
  assert.equal(missing.exitCode, 1)
  assert.equal(missing.statuses[noon], '缺授权')
  assert.equal(missing.statuses['Google Ads SA'], '缺授权')
  assert.equal(missing.statuses['Google Trends AE'], '通过')
  cfg.noonAccounts = [{ ...account, writes: ['sandboxOrder'] }]
  const sandboxOnly = await run({ load: () => cfg, client: () => assert.fail('sandbox account probed') })
  assert.equal(sandboxOnly.statuses[noon], '缺授权')
  const invalid = await run({
    pull: (c, owner, country, op) => {
      const data = sample(c, owner, country, op)
      if (op === 'collect') data.rows[0].country = 'US'
      else delete data.rows[0].volume
      return data
    },
  })
  assert.equal(invalid.exitCode, 1)
  assert.equal(invalid.statuses['Google Trends SA'], '无有效数据')
  assert.equal(invalid.statuses['Google Ads AE'], '无有效数据')
})

test('standalone CLI exits nonzero on absent credentials and redacts config failures without networking', () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'marsa-market-'))
  try {
    const file = join(dir.path, 'private-config.json')
    for (const content of ['{"market":{"googleTrends":false}}', '{"private-secret":']) {
      writeFileSync(file, content)
      const child = spawnSync(process.execPath, ['--no-warnings', 'scripts/verify-market.mjs'], {
        windowsHide: true,
        encoding: 'utf8',
        env: { MARSA_CONFIG: file },
        timeout: 15000,
      })
      assert.equal(child.status, 1)
      assert.equal(child.stderr, '')
      assert.match(child.stdout, /缺授权|失败/)
      assert.doesNotMatch(child.stdout, /private|https?:|\.json|Error|通过/)
    }
  } finally {
    dir.remove()
  }
})
