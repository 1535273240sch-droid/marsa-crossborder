import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { zipSync, unzipSync } from 'fflate'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { request } from 'node:http'
import assert from 'node:assert/strict'
import { neutral, provision } from '../deploy/configure.mjs'
import { checkSite } from '../deploy/verify.mjs'
const version = JSON.parse(fs.readFileSync('package.json')).version
const name = 'Marsa-Cloud-' + version
const target = path.resolve(process.env.MARSA_RELEASE_DIR || 'release')
fs.mkdirSync(target, { recursive: true })
fs.mkdirSync('.scratch', { recursive: true })
const dir = fs.mkdtempSync(path.resolve('.scratch', 'marsa-prepare-'))
const web = path.join(dir, 'web-template')
try {
  execFileSync(process.execPath, ['scripts/build.mjs'], {
    env: { ...process.env, MARSA_BUILD_DIR: web, MARSA_EXTENSION_ORIGIN: 'https://' + neutral },
  })
  fs.copyFileSync('docs/licenses/packages.txt', path.join(web, 'NOTICE.txt'))
  const entries = Object.create(null)
  function add(file, key = file) {
    const st = fs.lstatSync(file)
    assert.ok(
      !st.isSymbolicLink() &&
        !/(^|\/)(?:\.env.*|\.git|node_modules|data|config\.local\.json|.*\.(?:key|pem|sqlite.*|log|pfx|p12)|noon_credentials.*|client_secret.*)$/i.test(
          key,
        ),
      'unsafe input',
    )
    if (st.isDirectory()) for (const n of fs.readdirSync(file)) add(path.join(file, n), key + '/' + n)
    else entries[name + '/' + key] = fs.readFileSync(file)
  }
  for (const file of [
    'server',
    'models',
    'assets',
    'deploy',
    'src/domain.mjs',
    'src/noon.mjs',
    'src/noon-observation.mjs',
    'src/noon-modules.mjs',
    'src/finance.mjs',
    'src/fulfillment.mjs',
    'src/advisor.mjs',
    'src/discussions.mjs',
    'src/insight-rank.mjs',
    'src/selection.mjs',
    'package.json',
    'package-lock.json',
    'scripts/lifecycle.mjs',
    'scripts/backup.mjs',
    'scripts/ops.mjs',
    'scripts/check-noon-setup.mjs',
    'docs/licenses',
    'docs/NOON授权配置示例.json',
    'docs/NOON授权与同步2.7.md',
    'docs/部署与验收3.4.md',
    'docs/releases/v3.4.0.md',
    'docs/releases/v3.4.1.md',
    'docs/releases/v3.5.0.md',
    'docs/选品交付与验收3.5.md',
  ])
    add(file)
  add(web, 'web-template')
  const file = path.join(target, name + '.zip')
  fs.writeFileSync(file, zipSync(entries, { level: 5 }))
  const bytes = fs.readFileSync(file),
    unpacked = unzipSync(bytes)
  for (const [key, value] of Object.entries(unpacked)) {
    assert.deepEqual(entries[key], Buffer.from(value))
    const dst = path.join(dir, key)
    fs.mkdirSync(path.dirname(dst), { recursive: true })
    fs.writeFileSync(dst, value)
  }
  const output = path.join(dir, 'candidate')
  // Synthetic DNS names, no network calls. Verify the final bytes from the archive.
  const host = 'app.fixture.testdomain',
    cb = 'auth.fixture.testdomain'
  provision(output, host, cb, path.join(dir, name))
  const manifest = JSON.parse(fs.readFileSync(path.join(output, 'dist', 'manifest.json')))
  assert.equal(manifest.version, version)
  assert.equal(
    checkSite({ publicOrigin: 'https://' + host }, manifest, {
      MARSA_SIGNUP_CODE: 'offline-fixture-only-not-a-secret',
    }),
    false,
  )
  assert.equal(
    fs.readFileSync(path.join(output, 'callback.txt'), 'utf8').trim(),
    'https://' + cb + '/noon-auth/callback',
  )
  assert.ok(!fs.readFileSync(path.join(output, 'dist', 'app.js'), 'utf8').includes(neutral))
  // Exercise the extracted server with the workspace's existing dependencies and a loopback-only listener.
  const base = path.join(dir, name)
  fs.cpSync(path.join(output, 'dist'), path.join(base, 'dist'), { recursive: true })
  const { start } = await import(pathToFileURL(path.join(base, 'server', 'http.mjs')))
  const { readConfig } = await import(pathToFileURL(path.join(base, 'server', 'config.mjs')))
  const config = {
    ...readConfig(path.join(output, 'bootstrap.json'), { isolated: true }),
    publicOrigin: 'https://' + host,
  }
  const app = await start({ port: 0, dir: path.join(dir, 'isolated'), schedule: false, config })
  try {
    const get = (name, route) =>
      new Promise((resolve, reject) => {
        request(app.base + route, { headers: { Host: name } }, (res) => {
          const chunks = []
          res.on('data', (x) => chunks.push(x))
          res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }))
        })
          .on('error', reject)
          .end()
      })
    assert.equal((await get(host, '/')).status, 200)
    assert.ok((await get(host, '/app.js')).body.includes('https://' + host))
    assert.equal((await get(host, '/health')).status, 200)
    assert.equal((await get(cb, '/')).status, 403)
    assert.equal((await get(cb, '/noon-auth/callback')).status, 404)
    assert.equal((await get(host, '/noon-auth/callback')).status, 404)
    assert.equal((await get(host, '/config.local.json')).status, 404)
    console.log('PASS extracted workbench, domain-bound JS, health, host separation and closed OAuth')
  } finally {
    await app.stop()
  }
  fs.writeFileSync(
    file + '.sha256',
    createHash('sha256').update(bytes).digest('hex') + '  ' + name + '.zip\n',
  )
  console.log(
    'PASS cloud archive, domain-specific extension, NOON route template and offline checks',
    Object.keys(entries).length,
  )
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
