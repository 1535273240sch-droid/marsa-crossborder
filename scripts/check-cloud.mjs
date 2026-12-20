// End-to-end HTTPS smoke test. Ephemeral CA and isolated local listener, no system trust-store changes.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:https'
import { request } from 'node:http'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import tls from 'node:tls'
import { start } from '../server/http.mjs'
import { transport } from '../src/transport.mjs'
import { readConfig } from '../server/config.mjs'

const dir = fs.mkdtempSync(path.join(tmpdir(), 'marsa-tls-'))
let app, proxy
try {
  const cert = path.join(dir, 'test-cert.pem'),
    key = path.join(dir, 'test-key.pem')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-noenc',
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'pipe', windowsHide: true },
  )
  tls.setDefaultCACertificates([...tls.getCACertificates(), fs.readFileSync(cert, 'utf8')])
  proxy = createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    const upstream = request(
      app.base + req.url,
      { headers: { ...req.headers, 'x-real-ip': req.socket.remoteAddress }, method: req.method },
      (r) => {
        res.writeHead(r.statusCode, r.headers)
        r.pipe(res)
      },
    )
    upstream.on('error', () => {
      res.writeHead(502)
      res.end()
    })
    req.pipe(upstream)
  })
  await new Promise((ok, no) => proxy.once('error', no).listen(0, '127.0.0.1', ok))
  const origin = 'https://127.0.0.1:' + proxy.address().port
  process.env.MARSA_PUBLIC_ORIGIN = origin
  const signup = (process.env.MARSA_SIGNUP_CODE = randomBytes(24).toString('hex'))
  app = await start({ port: 0, dir, config: readConfig(path.join(dir, 'empty.json')), schedule: false })
  assert.equal((await fetch(origin + '/')).status, 200)
  assert.equal(
    (await fetch(origin + '/key', { headers: { Origin: 'https://invalid.example' } })).status,
    403,
  )
  assert.equal((await fetch(origin + '/key', { headers: { Origin: origin } })).status, 200)
  const dest = path.join(dir, 'cloud-dist')
  execFileSync(process.execPath, ['scripts/build.mjs'], {
    env: { ...process.env, MARSA_BUILD_DIR: dest, MARSA_EXTENSION_ORIGIN: origin },
  })
  const manifest = JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8'))
  assert.deepEqual(manifest.host_permissions, ['https://127.0.0.1/*'])
  assert.equal(manifest.content_scripts, undefined)
  assert.ok(manifest.content_security_policy.extension_pages.includes(origin))
  for (const file of ['app.js', 'worker.js', 'manifest.json']) {
    const code = fs.readFileSync(path.join(dest, file), 'utf8')
    assert.ok(!code.includes(signup))
    assert.ok(code.includes(origin))
  }
  const call = transport(origin, { pin: () => null })
  const auth = await call('register', {
    email: 'local@tls.test',
    password: randomBytes(18).toString('hex'),
    signup,
  })
  await call('team', { op: 'create', title: 'QA' }, auth.token)
  const state = await call('state', {}, auth.token)
  assert.equal(state.team.title, 'QA')
  assert.equal(state.cfg.hosted, true)
  console.log(
    'PASS local TLS reverse proxy, trusted test certificate, custom HTTPS extension build, registration and encrypted team session',
  )
} finally {
  if (proxy) await new Promise((done) => proxy.close(done))
  if (app) await app.stop()
  fs.rmSync(dir, { recursive: true, force: true })
}
