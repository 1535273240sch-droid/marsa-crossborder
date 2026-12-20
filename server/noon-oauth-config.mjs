import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { isIP } from 'node:net'
import { createPrivateKey } from 'node:crypto'
import { z } from 'zod'
import { binding } from './noon-api.mjs'

const env = z.string().regex(/^[A-Z_][A-Z0-9_]{1,100}$/)
const target = binding
  .pick({
    owner: true,
    project: true,
    partner: true,
    store: true,
    country: true,
    warehouse: true,
    model: true,
    system: true,
    intervalMinutes: true,
    financeReports: true,
  })
  .extend({
    name: z.string().trim().min(1).max(60).optional(),
  })
const schema = z
  .object({
    origin: z.string(),
    clientId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._:@-]{1,255}$/),
    secretEnv: env,
    integratorFileEnv: env,
    vaultEnv: env,
    stores: z.array(target).min(1).max(1000),
  })
  .strict()
export function noonOAuthConfig(input, isolated = false) {
  if (!input || isolated) return null
  try {
    const c = schema.parse(input)
    const url = new URL(c.origin)
    if (
      url.protocol !== 'https:' ||
      url.origin !== c.origin ||
      !url.hostname.includes('.') ||
      isIP(url.hostname) ||
      /(?:^|\.)(?:localhost|local|ngrok\.io|ngrok-free\.app|trycloudflare\.com|github\.io|vercel\.app|netlify\.app)$/.test(
        url.hostname,
      )
    )
      throw Error()
    const path = process.env[c.integratorFileEnv],
      secret = process.env[c.secretEnv],
      value = process.env[c.vaultEnv]
    if (!secret?.trim() || secret === value || !isAbsolute(path) || !/^[A-Za-z0-9+/]{43}=$/.test(value))
      throw Error()
    const vault = Buffer.from(value, 'base64')
    if (vault.length !== 32 || vault.toString('base64') !== value) throw Error()
    const key = JSON.parse(readFileSync(path, 'utf8').replace(/^\ufeff/, ''))
    const privateKey = createPrivateKey(key.private_key)
    if (privateKey.asymmetricKeyType !== 'rsa' || !key.key_id || !key.project_code) throw Error()
    const owners = new Map(),
      targets = new Set()
    for (const t of c.stores) {
      const id = JSON.stringify([t.project, t.partner, t.store, t.country, t.warehouse])
      if (targets.has(id) || (owners.has(t.project) && owners.get(t.project) !== t.owner)) throw Error()
      owners.set(t.project, t.owner)
      targets.add(id)
      const reports = new Set()
      for (const r of t.financeReports) {
        if (
          reports.has(r.code) ||
          !['$from', '$to'].every((k) => Object.values(r.params).includes(k)) ||
          !r.hosts.every(
            (h) =>
              /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(h) && !h.endsWith('.local') && !h.endsWith('.localhost'),
          )
        )
          throw Error()
        reports.add(r.code)
      }
    }
    return Object.defineProperties(c, {
      secret: { value: secret },
      vault: { value: vault },
      integrator: { value: { project: key.project_code, keyId: key.key_id, privateKey } },
    })
  } catch {
    throw Error('Invalid noonOAuth configuration, store mapping or server secrets')
  }
}
