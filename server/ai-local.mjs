import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { fail } from './store.mjs'

export const assetsAI = {
  engine: {
    file: 'llama.zip',
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b7350/llama-b7350-bin-win-cpu-x64.zip',
    sha: '9c4fe03512bbfc4b317900efd600f9f99952dff23ef353ca9e77ccdda84ff575',
  },
  model: {
    file: 'qwen3.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/d7f544eead698dbd1f15126ef60b45a1e1933222/Qwen3-1.7B-Q4_K_M.gguf',
    sha: 'b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897',
  },
}
export const aiDir = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Marsa', 'ai', 'qwen3-17-b7350')
  : ''
export const modelPath = path.join(aiDir, assetsAI.model.file)
export const enginePath = path.join(aiDir, 'runtime', 'llama-server.exe')
export async function digest(file) {
  const h = createHash('sha256')
  for await (const b of fs.createReadStream(file)) h.update(b)
  return h.digest('hex')
}
export const installed = () =>
  process.platform === 'win32' &&
  !!aiDir &&
  [modelPath, enginePath, path.join(aiDir, 'installed.json')].every((f) => fs.existsSync(f))

async function loopbackPort() {
  const s = createServer()
  await new Promise((ok, bad) => s.once('error', bad).listen(0, '127.0.0.1', ok))
  const port = s.address().port
  await new Promise((ok) => s.close(ok))
  return port
}

// One CPU worker per MARSA service. Only this child process is ever stopped.
export function localRunner() {
  let child,
    timer,
    session,
    starting,
    closed = false
  function stop() {
    clearTimeout(timer)
    if (child && child.exitCode == null) child.kill()
    child = null
    session = null
  }
  const shutdown = () => {
    closed = true
    stop()
    process.off('exit', stop)
  }
  async function launch() {
    if (!installed() || closed) fail('aLocal')
    const files = JSON.parse(fs.readFileSync(path.join(aiDir, 'installed.json'), 'utf8'))
    if ((await digest(modelPath)) !== assetsAI.model.sha) fail('aLocal')
    for (const f of fs.readdirSync(path.dirname(enginePath))) {
      if (/\.(dll|exe)$/i.test(f) && files[f] !== (await digest(path.join(path.dirname(enginePath), f))))
        fail('aLocal')
    }
    const port = await loopbackPort(),
      token = randomBytes(32).toString('hex')
    if (closed) fail('aLocal')
    const base = 'http://127.0.0.1:' + port
    const p = spawn(
      enginePath,
      [
        '--model',
        modelPath,
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '--chat-template-kwargs',
        '{"enable_thinking":false}',
        '--reasoning-budget',
        '0',
        '--parallel',
        '1',
        '-c',
        '4096',
        '-t',
        '3',
        '--no-webui',
        '--alias',
        'marsa-local',
      ],
      {
        windowsHide: true,
        stdio: 'ignore',
        cwd: path.dirname(enginePath),
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          LLAMA_API_KEY: token,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
        },
      },
    )
    child = p
    process.off('exit', stop)
    process.once('exit', stop)
    const reset = () => {
      if (child === p) {
        child = null
        session = null
      }
    }
    p.once('exit', reset)
    p.once('error', reset)
    for (let i = 0; i < 130 && child === p; i++) {
      await delay(250)
      try {
        const r = await fetch(base + '/v1/models', {
          headers: { Authorization: 'Bearer ' + token },
          redirect: 'error',
          signal: AbortSignal.timeout(800),
        })
        if (r.ok && (await r.json()).data?.some((x) => x.id === 'marsa-local') && child === p) {
          const probe = await fetch(base + '/v1/chat/completions', {
            method: 'POST',
            body: '{}',
            redirect: 'error',
            signal: AbortSignal.timeout(800),
          })
          if (probe.status !== 401) break
          session = { url: base + '/v1/chat/completions', token }
          return session
        }
        await r.body?.cancel()
      } catch {}
    }
    stop()
    fail('aLocal')
  }
  return {
    shutdown,
    async ready() {
      clearTimeout(timer)
      try {
        if (!session)
          await (starting ??= launch().finally(() => {
            starting = null
          }))
        if (!session) fail('aLocal')
        timer = setTimeout(stop, 240000)
        timer.unref()
        return session
      } catch {
        stop()
        fail('aLocal')
      }
    },
  }
}
