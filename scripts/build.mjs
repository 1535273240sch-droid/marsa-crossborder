import fs from 'node:fs'
import sharp from 'sharp'
import { build } from 'esbuild'
import path from 'node:path'
const dir = process.env.MARSA_BUILD_DIR || 'dist'
const cloud = process.env.MARSA_EXTENSION_ORIGIN || ''
if (cloud && (!cloud.startsWith('https://') || new URL(cloud).origin !== cloud))
  throw Error('Use a single HTTPS origin without a trailing slash')
fs.mkdirSync(dir, { recursive: true })
fs.cpSync('public', dir, { recursive: true })
if (cloud) {
  const manifest = JSON.parse(fs.readFileSync(dir + '/manifest.json'))
  manifest.host_permissions = [new URL(cloud).protocol + '//' + new URL(cloud).hostname + '/*']
  manifest.content_security_policy.extension_pages =
    manifest.content_security_policy.extension_pages.replace('http://127.0.0.1:47821;', cloud + ';')
  fs.writeFileSync(dir + '/manifest.json', JSON.stringify(manifest, null, 2))
}
fs.cpSync('assets/examples', dir + '/examples', { recursive: true })
fs.copyFileSync(dir + '/index.html', dir + '/popup.html')
for (const size of [16, 32, 48, 128]) {
  await sharp('public/mark.svg', { density: 240 })
    .resize(size)
    .png()
    .toFile(path.join(dir, 'icon' + size + '.png'))
}
await build({
  entryPoints: { app: 'src/app.jsx', worker: 'src/worker.mjs' },
  outdir: dir,
  bundle: true,
  external: ['./voyage.jpg'],
  platform: 'browser',
  target: 'chrome120',
  jsx: 'automatic',
  minify: true,
  legalComments: 'eof',
  define: { __MARSA_ORIGIN__: JSON.stringify(cloud), 'process.env.NODE_ENV': '"production"' },
})
console.log('MARSA · MV3 extension built in dist/')
