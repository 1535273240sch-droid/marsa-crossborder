import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { zipSync } from 'fflate'
import './build.mjs'
if (process.env.MARSA_BUILD_DIR || process.env.MARSA_EXTENSION_ORIGIN)
  throw Error('Clear cloud build settings before creating a local package')
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
if (process.platform !== 'win32' || process.arch !== 'x64' || process.versions.node.split('.')[0] !== '24')
  throw Error('Build on Windows x64 using Node.js 24')
const name = 'Marsa-Windows-x64-' + version
const root = path.resolve(process.env.MARSA_RELEASE_DIR || 'release')
fs.mkdirSync(root, { recursive: true })
const hash = (b) => createHash('sha256').update(b).digest('hex')
function collect(dir, base = '', include = () => true, out = {}) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const key = base + item.name
    if (!include(key)) continue
    if (item.isSymbolicLink()) throw Error('Symlinks are excluded from the release')
    if (item.isDirectory()) collect(path.join(dir, item.name), key + '/', include, out)
    else out[key] = fs.readFileSync(path.join(dir, item.name))
  }
  return out
}
function writeZip(filename, entries) {
  const archive = zipSync(entries, { level: 5 })
  fs.writeFileSync(path.join(root, filename), archive)
  console.log(filename, Object.keys(entries).length, 'entries', Math.round(archive.length / 1024) + ' KiB')
  return hash(archive) + '  ' + filename
}
const runtime = [
  '@napi-rs/canvas',
  '@napi-rs/canvas-win32-x64-msvc',
  '@img/sharp-win32-x64',
  '@img/colour',
  'detect-libc',
  'sharp',
  'semver',
  'onnxruntime-node',
  'onnxruntime-common',
  'csv-parse',
  'decimal.js',
  'jose',
  'zod',
]
let licenses = ''
for (const p of [...runtime, 'react', 'react-dom', 'lucide-react', 'scheduler', 'fflate']) {
  const folder = 'node_modules/' + p
  const meta = JSON.parse(fs.readFileSync(folder + '/package.json', 'utf8'))
  const license = fs.readdirSync(folder).find((f) => /^licen[cs]e/i.test(f))
  licenses +=
    '\n\n' +
    p +
    ' ' +
    meta.version +
    '  ' +
    meta.license +
    '\n\n' +
    (license ? fs.readFileSync(folder + '/' + license, 'utf8') : 'See bundled notices for ' + p)
}
fs.writeFileSync('docs/licenses/packages.txt', licenses)
fs.writeFileSync('dist/NOTICE.txt', licenses)
const ext = collect('dist')
const allowed = new Set([
  ...fs.readdirSync('public'),
  ...fs.readdirSync('assets/examples').map((x) => 'examples/' + x),
  'icon16.png',
  'icon32.png',
  'icon48.png',
  'icon128.png',
  'NOTICE.txt',
  'app.css',
  'app.js',
  'worker.js',
  'noon-watch.js',
  'noon-module.js',
  'popup.html',
])
if (Object.keys(ext).some((k) => !allowed.has(k)) || Object.keys(ext).length !== allowed.size)
  throw Error('Unrecognized or missing file in extension build')
for (const file of Object.keys(ext))
  if (!/^(?:examples\/)?[a-zA-Z0-9-]+\.(?:css|js|json|svg|png|jpg|txt|html)$/.test(file))
    throw Error('Blocked extension entry')
const manifest = JSON.parse(ext['manifest.json'])
if (
  JSON.stringify(manifest.content_scripts) !==
  JSON.stringify([
    {
      matches: ['https://welcome.noon.partners/*', 'https://noon-store.noon.partners/*'],
      js: ['noon-watch.js'],
      run_at: 'document_idle',
      world: 'ISOLATED',
      all_frames: false,
    },
    {
      matches: [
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
      js: ['noon-module.js'],
      run_at: 'document_idle',
      world: 'ISOLATED',
      all_frames: false,
    },
  ])
)
  throw Error('Unexpected automatic store access')
if (manifest.version !== version || manifest.manifest_version !== 3) throw Error('Version mismatch')
if (
  manifest.host_permissions?.join(',') !== 'http://127.0.0.1/*' ||
  manifest.permissions.slice().sort().join() !== 'activeTab,alarms,scripting,storage' ||
  manifest.optional_permissions?.join() !== 'notifications'
)
  throw Error('Unexpected browser access')
for (const [key, bytes] of Object.entries(ext)) {
  if (
    key.endsWith('.html') &&
    /<script[^>]+(?:src=["'](?:https?:|\/\/|data:)|onload=)/i.test(bytes.toString())
  )
    throw Error('External script blocked')
}
const lines = [writeZip('Marsa-Extension-' + version + '.zip', ext)]
const files = {}
for (const dir of ['dist', 'server', 'assets', 'models', 'docs']) collect(dir, dir + '/', () => true, files)
for (const file of [
  'CHANGELOG.md',
  'config.example.json',
  'package.json',
  'src/domain.mjs',
  'src/noon.mjs',
  'src/noon-observation.mjs',
  'src/noon-modules.mjs',
  'src/fulfillment.mjs',
  'src/finance.mjs',
  'src/advisor.mjs',
  'src/insight-rank.mjs',
  'src/selection.mjs',
  'src/discussions.mjs',
  'scripts/ai-install.mjs',
  'scripts/verify-market.mjs',
  '安装本地AI.cmd',
  'scripts/backup.mjs',
  'scripts/check-noon-setup.mjs',
  '检查NOON接入.cmd',
  '检查社媒接入.cmd',
  'scripts/check-discussions.mjs',
  'deploy/Caddyfile.noon.example',
  'scripts/ops.mjs',
  'scripts/voucher.mjs',
  'scripts/sandbox.mjs',
  'scripts/launcher.mjs',
  'scripts/lifecycle.mjs',
  '启动泊岸.cmd',
  '启动集成沙箱.cmd',
  '备份数据.cmd',
  '停止泊岸.cmd',
  'README.md',
]) {
  if (!fs.existsSync(file)) throw Error('Missing ' + file)
  files[file] = file.endsWith('.cmd')
    ? Buffer.from(fs.readFileSync(file, 'utf8').replace(/\r?\n/g, '\r\n'))
    : fs.readFileSync(file)
}
// Developer-only links in a candidate point to the corresponding path in the source archive.
for (const [file, bytes] of Object.entries(files)) {
  if (!file.endsWith('.md')) continue
  files[file] = Buffer.from(
    bytes.toString('utf8').replace(/\]\(([^)\n]+)\)/g, (whole, target) => {
      if (/^(?:https?:|#)/.test(target)) return whole
      const key = path.posix.normalize(path.posix.join(path.posix.dirname(file), target.split('#')[0]))
      if (files[key] || Object.keys(files).some((k) => k.startsWith(key.replace(/\/$/, '') + '/')))
        return whole
      if (process.env.GITHUB_REF !== 'refs/tags/v' + version) return ']（源码包内 ' + key + '）'
      return (
        '](' +
        'https://github.com/1535273240sch-droid/marsa-crossborder/' +
        (key.endsWith('/') ? 'tree/' : 'blob/') +
        'v' +
        version +
        '/' +
        key +
        ')'
      )
    }),
  )
}
files['runtime/node.exe'] = fs.readFileSync(process.execPath)
for (const p of runtime) {
  const prefix = 'node_modules/' + p + '/'
  collect(
    'node_modules/' + p,
    prefix,
    (key) => {
      if (p === 'onnxruntime-node') {
        const rel = key.slice(prefix.length)
        return /^(?:package\.json|dist(?:\/.*)?|bin(?:\/napi-v6(?:\/win32(?:\/x64(?:\/.*)?)?)?)?)$/.test(
          rel,
        )
      }
      return true
    },
    files,
  )
}
for (const file of Object.keys(files)) {
  if (/(^|\/)(?:config\.local\.json|data|\.env|transport\.pem|\.git|.*\.sqlite.*)$/.test(file))
    throw Error('Unexpected private file ' + file)
  const dest = path.join(root, name, file)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, files[file])
}
lines.push(
  writeZip(name + '.zip', Object.fromEntries(Object.entries(files).map(([k, v]) => [name + '/' + k, v]))),
)
fs.writeFileSync(path.join(root, 'SHA256SUMS.txt'), lines.join('\n') + '\n')
console.log(lines.join('\n'))
