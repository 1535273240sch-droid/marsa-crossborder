import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const target = 'docs/验收附件'
const chrome = fs.readFileSync('qa/browser-tests.txt', 'utf8')
const checks = fs.readFileSync('qa/service-tests.txt', 'utf8')
const layout = JSON.parse(fs.readFileSync('qa/run/layout.json'))
assert.equal(layout.length, 80)
assert.ok(layout.every((test) => test.overflow <= 2 && !test.clipped.length && !test.crushed.length))
assert.match(chrome, /PASS relogin/)
assert.match(chrome, /PASS V2 MV3/)
assert.match(chrome, /PASS V2 marketplace/)
assert.match(checks, /pass (?:2[3-9]|[3-9]\d|\d{3,})\b/)
assert.match(checks, /fail 0/)
fs.mkdirSync(target, { recursive: true })
const copy = (file) => fs.copyFileSync('qa/' + file, path.join(target, path.basename(file)))
for (const file of ['browser-tests.txt', 'service-tests.txt', 'run/layout.json']) copy(file)
for (const shot of [
  'team-board',
  'store-drafts',
  'board-ar',
  'batch-zip',
  'catalog',
  'hot-ar',
  'popup-captured',
  'calculator',
  'shipping-mixed',
  'shipping-ar',
  'studio',
  'retouch',
  'supply-zh',
  'settings-ar',
  'login',
])
  copy('run/' + shot + '.png')
for (const img of ['white.png', 'scene-forest.jpg', 'scene-studio.png', 'grid.png', 'feature.png'])
  copy('products/' + img)
console.log('Evidence checked and copied to', target)
