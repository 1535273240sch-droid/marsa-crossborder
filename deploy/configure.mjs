import fs from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
export const neutral = 'workbench.marsa.invalid'
const bundle = fileURLToPath(new URL('..', import.meta.url))
export function validateHost(host) {
  if (
    typeof host !== 'string' ||
    host.length > 253 ||
    !/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/.test(host) ||
    /(^|\.)(?:invalid|localhost|local|internal|test|example|example\.(?:com|net|org)|ngrok\.io|ngrok-free\.app|trycloudflare\.com|github\.io|vercel\.app|netlify\.app)$/.test(
      host,
    )
  )
    throw Error('Use a lowercase public DNS name owned by your organisation')
  return host
}
export function render(host, oauth, base = bundle) {
  validateHost(host)
  if (oauth) validateHost(oauth)
  if (host === oauth) throw Error('Use separate service and callback domains for this template')
  const load = (name) => fs.readFileSync(join(base, 'deploy', name), 'utf8')
  const main = load('Caddyfile').replace('{$MARSA_HOST}', host)
  const bridge = oauth ? load('Caddyfile.noon.example').replace('{$MARSA_NOON_HOST}', oauth) : ''
  const configs = {
    Caddyfile: main + '\n' + bridge,
    'marsa.env.example':
      'MARSA_PUBLIC_ORIGIN=https://' +
      host +
      '\nMARSA_CONFIG=/etc/marsa/config.local.json\nMARSA_DATA=/var/lib/marsa\nMARSA_SIGNUP_CODE=\n# MARSA_NOON_ACTIVE_CONFIRMED=1\n# Supply secrets separately on the host. Never include them in the distribution.\n',
    'bootstrap.json':
      JSON.stringify({ market: { publicSources: true, googleTrends: true }, localAI: false }, null, 2) +
      '\n',
    'marsa.service': load('marsa.service')
      .replace('StateDirectory=marsa', 'StateDirectory=marsa\nStateDirectoryMode=0700')
      .replace(
        'ExecStart=',
        'ExecStartPre=/usr/bin/node --no-warnings deploy/verify.mjs --startup\nExecStart=',
      ),
  }
  if (oauth) {
    const sample = JSON.parse(fs.readFileSync(join(base, 'docs', 'NOON授权配置示例.json'), 'utf8'))
    sample.noonOAuth.origin = 'https://' + oauth
    configs['noon.template.json'] = JSON.stringify(sample, null, 2) + '\n'
    configs['callback.txt'] = sample.noonOAuth.origin + '/noon-auth/callback\n'
  }
  return configs
}
export function provision(out, host, oauth, base = bundle) {
  const configs = render(host, oauth, base)
  const template = join(base, 'web-template')
  if (!fs.existsSync(join(template, 'manifest.json'))) throw Error('Run inside the extracted Cloud release')
  if (fs.existsSync(out)) throw Error('Choose a new directory to avoid overwriting settings')
  fs.mkdirSync(out, { mode: 0o700 })
  for (const [file, body] of Object.entries(configs))
    fs.writeFileSync(join(out, file), body, { mode: 0o600, flag: 'wx' })
  const dir = join(out, 'dist')
  fs.cpSync(template, dir, { recursive: true, force: false, errorOnExist: true })
  for (const file of ['manifest.json', 'app.js', 'worker.js']) {
    const path = join(dir, file)
    const content = fs.readFileSync(path, 'utf8')
    fs.writeFileSync(path, content.replaceAll(neutral, host))
  }
  const manifest = JSON.parse(fs.readFileSync(join(dir, 'manifest.json')))
  if (
    manifest.host_permissions.join() !== 'https://' + host + '/*' ||
    !manifest.content_security_policy.extension_pages.includes('https://' + host + ';') ||
    !fs.readFileSync(join(dir, 'app.js'), 'utf8').includes('https://' + host)
  )
    throw Error('Domain substitution failed')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [out, host, oauth, ...extra] = process.argv.slice(2)
  if (!out || !host || extra.length) throw Error('node deploy/configure.mjs NEW_DIR APP_HOST [NOON_HOST]')
  provision(resolve(out), host, oauth)
  console.log('已生成站点、同域插件、反向代理和启动配置。未修改系统或写入任何密码。')
}
