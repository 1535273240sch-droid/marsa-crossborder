import fs from 'node:fs'
import sharp from 'sharp'
import { build } from 'esbuild'
import path from 'node:path'
const dir = 'dist'
fs.mkdirSync(dir, { recursive: true })
fs.cpSync('public', dir, { recursive: true })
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
  define: { 'process.env.NODE_ENV': '"production"' },
})
console.log('MARSA · MV3 extension built in dist/')
