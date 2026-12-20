import path from 'node:path'
import fs from 'node:fs'
import { zipSync, unzipSync } from 'fflate'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const root = 'Marsa-Source-' + JSON.parse(fs.readFileSync('package.json')).version
const files = {}
function add(file) {
  const entry = fs.lstatSync(file)
  assert.ok(!entry.isSymbolicLink())
  if (entry.isDirectory()) {
    for (const name of fs.readdirSync(file)) add(file + '/' + name)
  } else {
    assert.ok(
      !/(?:^|\/)(?:\.env.*|config\.local\.json|data|.*\.sqlite.*|.*\.pem|node_modules|\.git)$/.test(file),
    )
    files[root + '/' + file] = fs.readFileSync(file)
  }
}
for (const entry of [
  'deploy',
  '.github',
  'CONTRIBUTING.md',
  'qa/cloud-tests.txt',
  'qa/noon-2.1-tests.txt',
  'qa/fulfillment-2.2-tests.txt',
  'qa/finance-2.3-tests.txt',
  'qa/advisor-2.4-tests.txt',
  'qa/insights-2.5-tests.txt',
  'qa/local-model-2.4.txt',
  'src',
  'server',
  'tests',
  'scripts',
  'public',
  'models',
  'assets',
  'docs',
  'README.md',
  'CHANGELOG.md',
  'reference',
  '.gitattributes',
  'package.json',
  'package-lock.json',
  'config.example.json',
  '启动泊岸.cmd',
  '检查NOON接入.cmd',
  '检查社媒接入.cmd',
  '安装本地AI.cmd',
  '启动集成沙箱.cmd',
  '停止泊岸.cmd',
  '备份数据.cmd',
  '.gitignore',
  '.prettierrc.json',
  'qa/browser-tests.txt',
  'qa/service-tests.txt',
  'qa/package-tests.txt',
])
  add(entry)
const release = path.resolve(process.env.MARSA_RELEASE_DIR || 'release')
fs.mkdirSync(release, { recursive: true })
const target = path.join(release, root + '.zip')
fs.writeFileSync(target, zipSync(files, { level: 6 }))
const contents = fs.readFileSync(target),
  test = unzipSync(contents)
for (const [file, bytes] of Object.entries(files)) assert.deepEqual(Buffer.from(test[file]), bytes)
const sha = createHash('sha256').update(contents).digest('hex')
fs.writeFileSync(target + '.sha256', sha + '  ' + root + '.zip\n')
console.log('Verified', Object.keys(files).length, 'source entries,', contents.length, 'bytes', sha)
