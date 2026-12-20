import fs from 'node:fs'
import sharp from 'sharp'
import { build } from 'esbuild'
import path from 'node:path'
const dir = process.env.MARSA_BUILD_DIR || 'dist'
const cloud = process.env.MARSA_EXTENSION_ORIGIN || ''
const personal = process.argv.includes('--personal')
if (personal && cloud) throw Error('The no-account bundle only supports the local workspace.')
if (cloud && (!cloud.startsWith('https://') || new URL(cloud).origin !== cloud))
  throw Error('Use a single HTTPS origin without a trailing slash')
fs.mkdirSync(dir, { recursive: true })
fs.cpSync('public', dir, { recursive: true })
if (personal) {
  const manifest = JSON.parse(fs.readFileSync(dir + '/manifest.json', 'utf8'))
  manifest.version_name = manifest.version + ' · 本机免登录候选版'
  manifest.name = '泊岸 MARSA · 本机免登录版'
  fs.writeFileSync(dir + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n')
}
if (cloud) {
  const manifest = JSON.parse(fs.readFileSync(dir + '/manifest.json'))
  delete manifest.content_scripts
  manifest.description =
    '面向中东卖家的独立运营助手。采集市场关键词、按品类选品、辅助 NOON 商品与订单管理、对账及利润核算。需连接已部署的团队 HTTPS 服务，部分功能需商户授权。'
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
  entryPoints: {
    app: 'src/app.jsx',
    worker: 'src/worker.mjs',
    ...(!cloud ? { 'noon-watch': 'src/noon-watch.mjs', 'noon-module': 'src/noon-module.mjs' } : {}),
  },
  outdir: dir,
  bundle: true,
  external: ['./voyage.jpg'],
  platform: 'browser',
  target: 'chrome120',
  jsx: 'automatic',
  minify: true,
  legalComments: 'eof',
  define: {
    __MARSA_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync('package.json', 'utf8')).version),
    __MARSA_ORIGIN__: JSON.stringify(cloud),
    __MARSA_PERSONAL__: JSON.stringify(personal),
    'process.env.NODE_ENV': '"production"',
  },
})
console.log('MARSA · MV3 ' + (personal ? 'personal' : cloud ? 'hosted' : 'desktop') + ' build complete')
