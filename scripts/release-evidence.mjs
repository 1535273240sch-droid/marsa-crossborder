import { zipSync, unzipSync } from 'fflate'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const version = JSON.parse(fs.readFileSync('package.json')).version
const qa = {}
for (const name of [
  'service',
  'browser',
  'cloud',
  'package',
  'noon-2.1',
  'fulfillment-2.2',
  'finance-2.3',
  'advisor-2.4',
  'insights-2.5',
]) {
  const file = 'qa/' + name + '-tests.txt'
  qa[file] = fs.readFileSync(file)
}
assert.match(qa['qa/insights-2.5-tests.txt'].toString(), /PASS packed V2.5/)
assert.match(qa['qa/advisor-2.4-tests.txt'].toString(), /PASS packed V2.4/)
qa['qa/local-model-2.4.txt'] = fs.readFileSync('qa/local-model-2.4.txt')
assert.match(qa['qa/finance-2.3-tests.txt'].toString(), /PASS packed V2.3/)
assert.match(qa['qa/fulfillment-2.2-tests.txt'].toString(), /PASS packed V2.2 orders/)
assert.match(
  qa['qa/fulfillment-2.2-tests.txt'].toString(),
  /PASS official mode against in-memory transport/,
)
assert.match(qa['qa/noon-2.1-tests.txt'].toString(), /PASS packed NOON store/)
assert.match(qa['qa/noon-2.1-tests.txt'].toString(), /PASS XLSX template roundtrip/)
assert.match(qa['qa/package-tests.txt'].toString(), /PASS isolated integration sandbox/)
assert.match(qa['qa/cloud-tests.txt'].toString(), /PASS local TLS/)
assert.match(qa['qa/browser-tests.txt'].toString(), /PASS V2 MV3/)
for (const dir of ['qa/run/', 'qa/products/']) {
  for (const f of fs.readdirSync(dir)) {
    if (!/^[\w-]+\.(png|jpg)$/.test(f) && f !== 'layout.json') continue
    if (/^(insights-real-|selection-340-|public-market-(AE|SA))/.test(f)) continue
    if (['failure.png', 'catalog-ar.png', 'popup-ar.png'].includes(f)) continue
    qa[dir + f] = fs.readFileSync(dir + f)
  }
}
const data = zipSync(qa, { level: 5 })
for (const [file, bytes] of Object.entries(unzipSync(data))) assert.deepEqual(Buffer.from(bytes), qa[file])
fs.writeFileSync('release/Marsa-QA-' + version + '.zip', data)
const src = unzipSync(fs.readFileSync('release/Marsa-Source-' + version + '.zip'))
const git = execFileSync('git', ['ls-files', '-z']).toString().split('\0').filter(Boolean)
const root = 'Marsa-Source-' + version + '/'
assert.equal(Object.keys(src).length, git.length)
for (const file of git) assert.deepEqual(Buffer.from(src[root + file]), fs.readFileSync(file), file)
const sums = ['Windows-x64', 'Extension', 'Source', 'QA', 'Cloud'].map((kind) => {
  const zip = 'Marsa-' + kind + '-' + version + '.zip'
  const bytes = fs.readFileSync('release/' + zip)
  return createHash('sha256').update(bytes).digest('hex') + '  ' + zip
})
const dir = 'release/v' + version
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(dir + '/SHA256SUMS.txt', sums.join('\n') + '\n')
console.log('Source files verified:', git.length, 'QA entries verified:', Object.keys(qa).length)
console.log(sums.join('\n'))
