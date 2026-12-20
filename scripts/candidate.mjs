// Prepare an isolated, non-release artifact. Never archive the running portable directory.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
assert.match(version, /^\d+\.\d+\.\d+$/)
assert.equal(JSON.parse(fs.readFileSync('public/manifest.json', 'utf8')).version, version)
const sha = git('rev-parse', 'HEAD')
if (process.env.GITHUB_SHA) assert.equal(sha, process.env.GITHUB_SHA)
const repo = process.env.GITHUB_REPOSITORY || '1535273240sch-droid/marsa-crossborder'
assert.match(repo, /^[\w.-]+\/[\w.-]+$/)
const build = process.env.GITHUB_RUN_ID
if (build) assert.match(build, /^\d+$/)
const url = 'https://github.com/' + repo
const release = path.resolve(process.env.MARSA_RELEASE_DIR || 'release')
const sumfile = path.join(release, 'v' + version, 'SHA256SUMS.txt')
const hashes = fs.readFileSync(sumfile, 'utf8').trim().split(/\r?\n/)
const kinds = ['Windows-x64', 'Extension', 'Source', 'QA', 'Cloud']
assert.equal(hashes.length, kinds.length)
const files = []
for (const kind of kinds) {
  const name = 'Marsa-' + kind + '-' + version + '.zip'
  const src = path.join(release, name)
  assert.ok(fs.lstatSync(src).isFile())
  const bytes = fs.statSync(src).size
  assert.ok(bytes > 0)
  const hash = createHash('sha256')
  for await (const part of fs.createReadStream(src)) hash.update(part)
  const digest = hash.digest('hex')
  assert.ok(hashes.includes(digest + '  ' + name), 'SHA-256 mismatch: ' + name)
  files.push({ name, bytes, sha256: digest })
}
const docFiles = [
  'releases/v' + version + '.md',
  '选品交付与验收3.5.md',
  '部署与验收3.4.md',
  '开发交接.md',
  '接口联调矩阵.md',
  '甲方授权清单.md',
  '社媒讨论与选品2.8.md',
  '社媒讨论验收2.8.md',
  '市场需求验收.md',
]
for (const file of docFiles) assert.ok(fs.statSync('docs/' + file).size > 0)
const info = {
  version,
  channel: 'candidate',
  commit: sha,
  tree: git('rev-parse', 'HEAD^{tree}'),
  workflow: build ? url + '/actions/runs/' + build : null,
  runtime: process.version,
  platform: process.platform,
  arch: process.arch,
  merchantAcceptance: 'pending',
  files,
}
const dir = fs.mkdtempSync(path.join(release, 'candidate-'))
for (const { name } of files) fs.copyFileSync(path.join(release, name), path.join(dir, name))
fs.copyFileSync(sumfile, path.join(dir, 'SHA256SUMS.txt'))
fs.writeFileSync(path.join(dir, 'BUILD.json'), JSON.stringify(info, null, 2) + '\n')
const heading = '# 泊岸 MARSA v' + version + ' 候选构建'
const guide = [
  heading,
  '',
  '**仅供开发与验收。商户授权和实账验收尚未完成。** 此构建未创建正式标签、发布 GitHub Release 或提交扩展商店。',
  '',
  '1. Windows x64 用户完整解压 ' +
    files[0].name +
    '，先在 Chrome 或 Edge 的扩展管理页启用开发者模式，加载该目录中的 dist，再双击同目录下的「启动泊岸.cmd」。无需注册或登录泊岸。',
  '2. 进入「今日选品」，先选市场，再点「一键采集选品」。单独的 ' +
    files[1].name +
    ' 需要配套服务，Windows 用户只需第一包，不要重复加载。',
  '3. 二次开发请取 ' + files[2].name + ' 或克隆候选分支。按 docs/开发交接.md 安装依赖和回归。',
  '4. ' +
    files[3].name +
    ' 收录验收记录和测试截图。历史记录含本机实测，当前 CI 的步骤及输出请以本次 Actions 日志为准。',
  '5. ' +
    files[4].name +
    ' 用于团队云端自托管，先阅读 docs/选品交付与验收3.5.md 和 docs/部署与验收3.4.md。本机免登录工作区不能对公网开放。',
  '6. SHA256SUMS.txt 对应以上五个内部压缩包。不要转发已运行的目录、授权文件、用户数据库或真实业务截图。',
  '',
  '## 版本与资料',
  '',
  '- [构建提交](' + url + '/commit/' + sha + ')',
  ...(info.workflow ? ['- [本次构建日志](' + info.workflow + ')'] : []),
  ...docFiles.map(
    (f) => '- [' + f.replace(/\.md$/, '') + '](' + url + '/blob/' + sha + '/docs/' + encodeURI(f) + ')',
  ),
  '',
  '## SHA-256',
  '',
  ...files.map((f) => '- ' + f.name + '　' + f.sha256),
  '',
].join('\n')
fs.writeFileSync(path.join(dir, '先读我.md'), guide)
if (process.env.GITHUB_OUTPUT)
  fs.appendFileSync(process.env.GITHUB_OUTPUT, 'dir=' + dir + '\nversion=' + version + '\n')
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, guide + '\n')
console.log('Verified candidate bundle', dir, JSON.stringify(info))
