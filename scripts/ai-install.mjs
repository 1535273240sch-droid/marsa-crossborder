import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { aiDir, assetsAI, digest, installed } from '../server/ai-local.mjs'
if (!aiDir || process.platform !== 'win32' || process.arch !== 'x64') throw Error('Windows x64 required')
if (installed()) {
  console.log('Local Qwen already installed. Restart MARSA.')
  process.exit(0)
}
fs.mkdirSync(path.dirname(aiDir), { recursive: true })
const temp = fs.mkdtempSync(path.join(path.dirname(aiDir), 'install-'))
const cache = process.argv[2]
for (const { file, url, sha } of Object.values(assetsAI)) {
  const to = path.join(temp, file)
  console.log('Checking', file, url)
  if (cache) fs.copyFileSync(path.join(cache, file), to)
  else
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        execFileSync(
          path.join(process.env.SystemRoot, 'System32', 'curl.exe'),
          [
            '--proto',
            '=https',
            '--proto-redir',
            '=https',
            '-fL',
            '-C',
            '-',
            '--connect-timeout',
            '30',
            '--max-time',
            '1800',
            '-o',
            to,
            url + (attempt ? '?download=true' : ''),
          ],
          { stdio: 'inherit', windowsHide: true },
        )
        break
      } catch (e) {
        if (fs.existsSync(to) && (await digest(to)) === sha) break
        if (attempt === 3) throw e
      }
    }
  if ((await digest(to)) !== sha) throw Error('SHA-256 mismatch: ' + file)
}
fs.mkdirSync(path.join(temp, 'runtime'))
execFileSync(
  path.join(process.env.SystemRoot, 'System32', 'tar.exe'),
  ['-xf', 'llama.zip', '-C', 'runtime'],
  { cwd: temp, windowsHide: true },
)
const manifest = {}
for (const f of fs.readdirSync(path.join(temp, 'runtime')))
  if (/\.(dll|exe)$/i.test(f)) manifest[f] = await digest(path.join(temp, 'runtime', f))
if (!manifest['llama-server.exe']) throw Error('Missing runtime')
fs.writeFileSync(path.join(temp, 'installed.json'), JSON.stringify(manifest))
fs.renameSync(temp, aiDir)
console.log('Qwen3 1.7B installed. Restart MARSA.', aiDir)
