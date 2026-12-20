import { chromium } from 'playwright'
import { start } from '../server/http.mjs'
import { readConfig, unpackedId } from '../server/config.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
export const shots = path.resolve('qa/run')
export async function harness(run, fixture = {}, { device = false, offline = false } = {}) {
  fs.mkdirSync(shots, { recursive: true })
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-browser-'))
  const source = fs.realpathSync(process.env.MARSA_DIST || 'dist')
  const extension = path.join(fs.realpathSync(temp), 'dist')
  const testBrowser = path.resolve('.scratch/chrome-158.0.8127.109/chrome-win64/chrome.exe')
  const executablePath =
    process.env.CHROME_FOR_TESTING || (fs.existsSync(testBrowser) ? testBrowser : undefined)
  const app = await start({
    webRoot: source,
    port: 0,
    dir: path.join(temp, 'data'),
    schedule: false,
    config: {
      ...readConfig('config.example.json', { isolated: true }),
      ...fixture,
      ...(device ? { localExtension: unpackedId(extension) } : {}),
    },
  })
  const errors = []
  let ctx, page
  try {
    // Every scenario gets its own port, extension path and database. Never contact the installed service.
    fs.cpSync(source, extension, { recursive: true })
    for (const filename of ['manifest.json', 'app.js', 'worker.js']) {
      const file = path.join(extension, filename)
      const code = fs.readFileSync(file, 'utf8').replaceAll('http://127.0.0.1:47821', app.base)
      fs.writeFileSync(file, code)
    }
    const startup = performance.now()
    ctx = await chromium.launchPersistentContext(path.join(temp, 'profile'), {
      executablePath,
      channel: executablePath ? undefined : 'chromium',
      headless: true,
      viewport: { width: 1440, height: 960 },
      reducedMotion: 'reduce',
      args: [
        '--disable-extensions-except=' + extension,
        '--load-extension=' + extension,
        '--no-first-run',
        '--disable-background-networking',
        ...(offline
          ? [
              '--no-proxy-server',
              '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
            ]
          : []),
        '--no-default-browser-check',
      ],
    })
    function hook(p) {
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.log('page error', e.message.slice(0, 200))
      })
      p.on('console', (m) => {
        if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 180))
      })
    }
    ctx.on('page', hook)
    page = ctx.pages()[0]
    hook(page)
    // MV3 installation on a new profile can outlast an ordinary UI action on CI.
    // Only accept the exact unpacked extension. Keep the shorter action limit
    // for all actual interactions and never bypass a worker that failed to load.
    const base = 'chrome-extension://' + unpackedId(extension)
    const isExpectedWorker = (candidate) => candidate.url() === base + '/worker.js'
    const worker =
      ctx.serviceWorkers().find(isExpectedWorker) ||
      (await ctx.waitForEvent('serviceworker', { predicate: isExpectedWorker, timeout: 30000 }))
    console.log(
      'Loaded MV3 worker in',
      ctx.browser()?.version(),
      Math.round(performance.now() - startup),
      'ms',
    )
    ctx.setDefaultTimeout(6500)
    await page.goto(base + '/index.html')
    await page.locator(device ? '.profile' : '.auth').waitFor()
    const shot = async (name, p = page) =>
      p.screenshot({ path: path.join(shots, name + '.png'), animations: 'disabled', fullPage: true })
    await run({ page, ctx, base, app, errors, shot, worker })
  } catch (e) {
    if (page)
      await page.screenshot({ path: path.join(shots, 'failure.png'), fullPage: true }).catch(() => {})
    throw e
  } finally {
    await ctx?.close()
    await app.stop()
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}
