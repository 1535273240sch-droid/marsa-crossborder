import { zipSync, unzipSync } from 'fflate'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const version = JSON.parse(fs.readFileSync('package.json')).version
const release = path.resolve(process.env.MARSA_RELEASE_DIR || 'release')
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
// Never glob an operator's QA directory. Include only isolated synthetic screens
// from the selection test. Public data workbooks and real store views stay local.
for (const part of [
  'start',
  'zh',
  'ar',
  'zh-mobile',
  'ar-mobile',
  'quotes',
  'cost',
  'cost-ar',
  'brief-ar-demo',
]) {
  const file = 'qa/run/selection-350-' + part + '.png'
  assert.ok(!fs.lstatSync(file).isSymbolicLink())
  const png = fs.readFileSync(file)
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  qa[file] = png
}
for (const file of [
  'qa/selection-3.5.md',
  'docs/选品交付与验收3.5.md',
  'docs/releases/v' + version + '.md',
])
  qa[file] = fs.readFileSync(file)
const data = zipSync(qa, { level: 5 })
for (const [file, bytes] of Object.entries(unzipSync(data))) assert.deepEqual(Buffer.from(bytes), qa[file])
fs.writeFileSync(path.join(release, 'Marsa-QA-' + version + '.zip'), data)
const src = unzipSync(fs.readFileSync(path.join(release, 'Marsa-Source-' + version + '.zip')))
const git = execFileSync('git', ['ls-files', '-z']).toString().split('\0').filter(Boolean)
const root = 'Marsa-Source-' + version + '/'
assert.equal(Object.keys(src).length, git.length)
for (const file of git) assert.deepEqual(Buffer.from(src[root + file]), fs.readFileSync(file), file)
const sums = ['Windows-x64', 'Extension', 'Source', 'QA', 'Cloud'].map((kind) => {
  const zip = 'Marsa-' + kind + '-' + version + '.zip'
  const bytes = fs.readFileSync(path.join(release, zip))
  return createHash('sha256').update(bytes).digest('hex') + '  ' + zip
})
const dir = path.join(release, 'v' + version)
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(dir + '/SHA256SUMS.txt', sums.join('\n') + '\n')
console.log('Source files verified:', git.length, 'QA entries verified:', Object.keys(qa).length)
console.log(sums.join('\n'))
