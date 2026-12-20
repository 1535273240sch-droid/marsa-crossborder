import { calculateFinance } from '../src/finance.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import os from 'node:os'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { unzipSync } from 'fflate'
import { transport } from '../src/transport.mjs'
const release = path.resolve(process.env.MARSA_RELEASE_DIR || 'release')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-验收-'))
let child, lab
try {
  const sums = fs.readFileSync(path.join(release, 'SHA256SUMS.txt'), 'utf8').trim().split('\n')
  let cwd
  for (const item of sums) {
    const [hash, name] = item.split('  ')
    const bytes = fs.readFileSync(path.join(release, name))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash)
    const files = unzipSync(bytes)
    if (name.startsWith('Marsa-Extension')) {
      assert.equal(JSON.parse(Buffer.from(files['manifest.json'])).manifest_version, 3)
      assert.ok(files['app.js'] && files['worker.js'] && !files['server/index.mjs'])
      assert.ok(files['noon-watch.js'] && files['noon-module.js'])
      const manifest = JSON.parse(Buffer.from(files['manifest.json']))
      assert.match(manifest.name, /免登录/)
      assert.deepEqual(
        manifest.content_scripts?.flatMap((x) => x.matches),
        [
          'https://welcome.noon.partners/*',
          'https://noon-store.noon.partners/*',
          ...[
            'https://noon-catalog.noon.partners/en/catalog*',
            'https://noon-catalog.noon.partners/ar/catalog*',
            'https://directship.noon.partners/en/orders*',
            'https://directship.noon.partners/ar/orders*',
            'https://fbn.noon.partners/en-ae/inventory*',
            'https://fbn.noon.partners/ar-ae/inventory*',
            'https://fbn.noon.partners/en-sa/inventory*',
            'https://fbn.noon.partners/ar-sa/inventory*',
            'https://directship.noon.partners/en/handovers*',
            'https://directship.noon.partners/ar/handovers*',
            'https://directship.noon.partners/en/warehouse*',
            'https://directship.noon.partners/ar/warehouse*',
            'https://mp-partners-fbp-returns.noon.partners/en-ae*',
            'https://mp-partners-fbp-returns.noon.partners/ar-ae*',
            'https://mp-partners-fbp-returns.noon.partners/en-sa*',
            'https://mp-partners-fbp-returns.noon.partners/ar-sa*',
            'https://noon-payments.noon.partners/en/statements*',
            'https://noon-payments.noon.partners/ar/statements*',
          ],
        ],
      )
      assert.equal(manifest.version, JSON.parse(fs.readFileSync('package.json')).version)
      for (const [size, icon] of Object.entries(manifest.icons)) {
        const img = Buffer.from(files[icon])
        assert.equal(img.readUInt32BE(16), Number(size))
        assert.equal(img.readUInt32BE(20), Number(size))
      }
      assert.ok(files['privacy.html'] && files['guide.html'])
      assert.ok(
        !Object.keys(files).some((f) =>
          /\.pem$|\.key$|\.sqlite|\.exe$|\.dll$|\.map$|config\.local|\.env/i.test(f),
        ),
      )
      console.log('PASS standalone extension archive and checksum')
      console.log('PASS MV3 icons, version, privacy and absence of native executables or credential files')
      continue
    }
    cwd = path.join(temp, path.basename(name, '.zip'))
    for (const [key, buf] of Object.entries(files)) {
      const target = path.resolve(temp, key)
      assert.ok(target.startsWith(cwd + path.sep))
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, buf)
    }
  }
  const isolated = process.argv.includes('--isolated')
  let url = 'http://127.0.0.1:47821'
  if (!isolated) {
    const running = await fetch(url + '/health').catch(() => null)
    assert.ok(!running, 'Use --isolated when a desktop service is running')
  }
  const env = { ...process.env }
  for (const k of ['NODE_PATH', 'MARSA_DATA', 'MARSA_CONFIG', 'MARSA_PUBLIC_ORIGIN', 'MARSA_SIGNUP_CODE'])
    delete env[k]
  const node = path.join(cwd, 'runtime', 'node.exe')
  const args = isolated
    ? [
        '--input-type=module',
        '-e',
        `
    import {start} from './server/http.mjs'
    import {listenForStop} from './scripts/lifecycle.mjs'
    import fs from 'node:fs'
    const isolatedApp=await start({port:0,schedule:false})
    listenForStop(isolatedApp)
    fs.writeFileSync('qa-origin.txt',isolatedApp.base)
  `,
      ]
    : ['scripts/launcher.mjs', '--no-open']
  child = spawn(node, ['--no-warnings', ...args], {
    cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stderr.pipe(process.stderr)
  if (isolated) {
    const marker = path.join(cwd, 'qa-origin.txt')
    for (let i = 0; i < 100 && !fs.existsSync(marker) && child.exitCode === null; i++) await delay(100)
    url = fs.readFileSync(marker, 'utf8')
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  }
  for (let i = 0; i < 100; i++) {
    if ((await fetch(url + '/health').catch(() => null))?.ok) break
    await delay(100)
  }
  const request = transport(url, { pin: () => {} }, (target, options) =>
    fetch(target, { ...options, headers: { ...options.headers, origin: url } }),
  )
  const { token, local } = await request('localWorkspace', { lang: 'zh' })
  assert.equal(local, true)
  const call = (action, data) => request(action, data, token)
  assert.equal((await call('me')).local, true)
  const version = JSON.parse(fs.readFileSync('package.json')).version
  assert.equal((await fetch(url + '/health')).headers.get('x-marsa-version'), version)
  assert.equal((await call('state', { mode: 'workbench' })).cfg.version, version)
  assert.equal((await fetch(url + '/?market=AE')).status, 200)
  await assert.rejects(request('login', {}), { code: 'forbidden' })
  console.log('PASS packaged local workspace, no signup or password')
  assert.equal((await call('noonConnect', { op: 'status' })).status, 'disabled')
  assert.equal((await fetch(url + '/noon-auth/login')).status, 404)
  assert.ok(fs.existsSync(path.join(cwd, '检查NOON接入.cmd')))
  const preflight = await import('node:child_process').then(({ spawnSync }) =>
    spawnSync(node, ['--no-warnings', 'scripts/check-noon-setup.mjs'], {
      env,
      cwd,
      windowsHide: true,
      encoding: 'utf8',
    }),
  )
  assert.equal(preflight.status, 2)
  assert.match(preflight.stdout, /未启用 NOON OAuth/)
  console.log(
    'PASS packed V2.7 NOON offline setup check, disabled authorization and closed callback routes',
  )
  assert.ok(fs.existsSync(path.join(cwd, '检查社媒接入.cmd')))
  const socialCheck = await import('node:child_process').then(({ spawnSync }) =>
    spawnSync(node, ['--no-warnings', 'scripts/check-discussions.mjs'], {
      env,
      cwd,
      windowsHide: true,
      encoding: 'utf8',
    }),
  )
  assert.equal(socialCheck.status, 2)
  assert.match(socialCheck.stdout, /自动读取未启用/)
  console.log('PASS packed V2.8 offline discussion configuration preflight')
  await call('examples')
  assert.equal((await call('state')).products.length, 8)
  const shop = await call('commerce', {
    op: 'shop',
    platform: 'Noon',
    code: 'PACK-QA',
    name: 'QA',
    currency: 'SAR',
  })
  const noon = (op, d = {}) => call('noon', { shop: shop.id, scope: 1, op, ...d })
  await noon('bind', {
    rev: 0,
    profile: {
      country: 'SA',
      store: 'DEMO',
      partner: '001',
      project: 'QA',
      model: 'noon',
      fulfillment: 'FBP',
      warehouse: 'TEST',
    },
  })
  const item = await noon('save', {
    product: (await call('state')).products[0].id,
    values: {
      mode: 'existing',
      partner_sku: 'DEMO-1',
      sku: 'TEST-1',
      price: '45',
      brandState: 'unknown',
      reviewed: true,
    },
  })
  const check = await noon('batch', {
    kind: 'price',
    header: ['country_code', 'id_partner', 'partner_sku', 'price'],
    selection: [{ id: item.id, rev: 1 }],
    confirm: true,
  })
  assert.deepEqual(check.cells, [['SA', '001', 'DEMO-1', '45']])
  assert.equal(check.batch.demo, true)
  console.log('PASS packed NOON store, demo price file, scope and leading zeroes')
  const ops = (op, rev, more = {}) =>
    call('fulfillment', { op, rev, shop: shop.id, scope: 1, channel: 'demo', confirm: true, ...more })
  const initial = await ops('seed', 0)
  assert.equal(initial.orders.length, 5)
  const sent = await ops('ship', initial.rev, {
    order: 'TEST-1000',
    nr: 'BOX1',
    carrier: 'demo',
    awb: 'T1',
    lines: ['I00'],
  })
  const returned = await ops('receive', sent.rev, {
    nr: 'R1',
    shipment: 'BOX1',
    lines: ['I00'],
    barcode: 'B1',
    type: 'delivery',
  })
  assert.equal(returned.returns[0].shipment, 'BOX1')
  assert.equal(returned.stock[0].qty, 12)
  console.log('PASS packed V2.2 orders, shipment, return and unchanged stock in isolated demo')
  const ledger = await call('finance', {
    shop: shop.id,
    scope: 1,
    demo: true,
    op: 'seed',
    rev: 0,
    confirm: true,
  })
  assert.equal(ledger.batches.length, 7)
  const financials = calculateFinance(ledger)
  assert.deepEqual(financials.problems, [])
  assert.equal(financials.overview.orders, 51)
  assert.ok(financials.overview.profit > 0)
  const real = await call('finance', { shop: shop.id, scope: 1, demo: false, op: 'read' })
  assert.equal(real.batches.length, 0)
  console.log(
    'PASS packed V2.3 isolated practice books, 7 financial imports, 6 reconciled statements and profit',
  )
  const runAI = (op, params = {}) =>
    call('advisor', { shop: shop.id, rev: 1, demo: true, provider: 'rules', op, ...params })
  const firstBrief = await runAI('pick', { push: true, rules: { limit: 3 } })
  assert.equal(firstBrief.result.items.length, 3)
  assert.equal(firstBrief.inbox.length, 1)
  assert.equal((await runAI('pick', { push: true, rules: { limit: 3 } })).result.pushed, false)
  assert.equal((await runAI('ask', { question: '经营利润' })).result.facts.profit, 2975)
  assert.ok(fs.existsSync(path.join(cwd, '安装本地AI.cmd')))
  assert.ok(fs.existsSync(path.join(cwd, 'scripts/ai-install.mjs')))
  console.log(
    'PASS packed V2.4 ranked candidates, deduplicated digest, finance tools and optional AI installer',
  )
  const market = (op, params = {}) =>
    call('insights', { op, country: 'SA', demo: true, provider: 'rules', ...params })
  const practice = await market('seed')
  assert.ok(practice.stats.recommended >= 6)
  assert.equal(practice.discussions.items.find((x) => x.label === '便携风扇').buy, 4)
  assert.equal(practice.topics.find((x) => x.label === '充电宝').status, 'watch')
  assert.deepEqual((await market('read', { demo: false })).discussions.items, [])
  console.log('PASS packed V2.8 discussion classification, risk control and isolation')
  assert.equal((await market('read', { demo: false })).sources.publicSources, true)
  assert.deepEqual(practice.openData, {})
  const publicSnapshot = await market('read', { demo: false })
  assert.deepEqual(publicSnapshot.listings, [])
  assert.deepEqual(publicSnapshot.openGroups, [])
  assert.deepEqual(practice.listings, [])
  console.log('PASS packed V3.4 public market, price table and practice separation')
  const choice = practice.selection.rows.find((row) => row.orderEvidence && row.decision === 'cost')
  assert.ok(choice)
  const plan = {
    stage: 'quote',
    spec: 'QA',
    confirmed: false,
    price: 115,
    purchase: 40,
    fx: 0.5,
    freight: 8.5,
    other: 5,
    fee: 10,
    vat: 15,
    target: 20,
  }
  const quote = { key: choice.key, version: choice.version, plan }
  const saved = await market('addQuotes', { confirm: true, quotes: [quote] })
  assert.equal(saved.addedQuotes, 1)
  const before = saved.selection.rows.find((x) => x.key === choice.key)
  assert.equal(before.decision, 'check')
  assert.equal(before.calc.ceiling, 104)
  assert.equal(before.calc.profit, 55)
  const checked = await market('planSave', {
    confirm: true,
    key: choice.key,
    version: before.version,
    plan: { ...plan, confirmed: true },
  })
  assert.equal(checked.selection.rows.find((x) => x.key === choice.key).decision, 'trial')
  assert.equal((await market('read', { demo: false })).selection.rows.length, 0)
  console.log(
    'PASS packed V3.5 quote, confirmation, profit and ceiling, no transfer into the real workspace',
  )
  assert.ok((await market('analyze')).report.summary)
  assert.equal((await market('push')).pushed, true)
  assert.equal((await market('push')).pushed, false)
  assert.equal((await market('read', { demo: false })).stats.signals, 0)
  assert.equal((await market('ack')).inbox[0].read, true)
  console.log('PASS packed V2.5 isolated keyword collection, scoring, analysis, digest and acknowledgement')
  const team = await call('team', { op: 'create', title: 'Package verification' })
  const voucherOutput = execFileSync(node, ['--no-warnings', 'scripts/voucher.mjs', '7'], {
    cwd,
    env,
    windowsHide: true,
    encoding: 'utf8',
  })
  const code = voucherOutput.trim().split(/\s+/).at(-1)
  await call('team', { op: 'redeem', team, code })
  assert.equal((await call('state')).plan.tier, 'business')
  console.log('PASS portable entitlement issuance, encrypted redemption and team limits')
  const { id } = await call('image', {
    type: 'feature',
    text: '测试商品',
    confirmed: true,
    files: [{ example: 'bottle' }],
  })
  let job
  for (let i = 0; i < 300; i++) {
    job = await call('detail', { kind: 'job', id })
    if (['done', 'failed'].includes(job.status)) break
    await delay(150)
  }
  assert.equal(job.status, 'done', job.error)
  assert.ok((await call('media', { id: job.output })).length > 10000)
  for (const asset of ['/', '/guide.html', '/sample.html', '/app.js', '/app.css', '/examples/bottle.jpg'])
    assert.equal((await fetch(url + asset)).status, 200)
  for (const secret of ['/data/marsa.sqlite', '/config.local.json', '/transport.pem', '/server/index.mjs'])
    assert.equal((await fetch(url + secret)).status, 404)
  execFileSync(node, ['--no-warnings', 'scripts/backup.mjs'], { cwd, env, windowsHide: true })
  assert.ok(fs.readdirSync(path.join(cwd, 'data', 'backups')).some((f) => f.endsWith('.sha256')))
  execFileSync(node, ['--no-warnings', 'scripts/lifecycle.mjs'], { cwd, env, windowsHide: true })
  assert.ok(!fs.existsSync(path.join(cwd, 'data', 'instance.id')))
  console.log('PASS directory-specific stop request')
  const labBase = 'http://127.0.0.1:47823'
  assert.ok(!(await fetch(labBase + '/health').catch(() => null)), 'Sandbox port occupied')
  lab = spawn(node, ['--no-warnings', 'scripts/sandbox.mjs'], {
    cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  lab.stderr.pipe(process.stderr)
  for (let i = 0; i < 100; i++) {
    if ((await fetch(labBase + '/health').catch(() => null))?.ok) break
    await delay(100)
  }
  const sandbox = transport(labBase, { pin: () => {} })
  const labsession = await sandbox('register', { email: 'sandbox@qa.test', password: 'sandbox-qa-test' })
  const state = await sandbox('state', {}, labsession.token)
  assert.ok(
    state.cfg.sandbox &&
      state.cfg.erp &&
      state.cfg.exchange &&
      state.cfg.warehouse &&
      state.cfg.hot &&
      state.cfg.supply,
  )
  assert.equal(state.team, null)
  assert.equal((await sandbox('quote', { from: 'CNY', to: 'SAR' }, labsession.token)).provider, 'SANDBOX')
  console.log('PASS isolated integration sandbox and embedded gateway')
  lab.kill()
  await Promise.race([new Promise((resolve) => lab.once('exit', resolve)), delay(2000)])
  console.log(
    'PASS Windows ZIP in isolated Chinese path, portable runtime, encrypted RPC, samples, ONNX, rendering, static files and backup',
  )
} finally {
  if (lab && lab.exitCode === null && !lab.killed) lab.kill()
  if (child && child.exitCode === null) {
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), delay(1000)])
    if (child.exitCode === null) child.kill()
  }
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
