import { slots } from './capacity.mjs'
import { z } from 'zod'
import { installed, localRunner } from './ai-local.mjs'
import { fail, strict, now } from './store.mjs'

const provider = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/),
    model: z.string().trim().min(1).max(96),
    url: z.string().url(),
    tokenEnv: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z_0-9]*$/)
      .optional(),
    maxCalls: z.number().int().min(1).max(10000).default(40),
    maxOutput: z.number().int().min(64).max(4096).default(650),
    outputKey: z.enum(['max_tokens', 'max_completion_tokens']).default('max_tokens'),
    timeout: z.number().int().min(1000).max(120000).default(65000),
    owners: z.array(z.uuid()).max(200).default([]),
  })
  .strict()
export function providers(rows = [], auto = false) {
  const ids = new Set(['local', 'rules'])
  const list = z
    .array(provider)
    .max(12)
    .parse(rows)
    .map((b) => {
      const url = new URL(b.url),
        local = url.hostname === '127.0.0.1'
      const token = b.tokenEnv && process.env[b.tokenEnv]
      if (
        ids.has(b.id) ||
        url.password ||
        url.username ||
        url.hash ||
        url.search ||
        !(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
        !url.pathname.endsWith('/chat/completions') ||
        (!local && !token) ||
        (b.tokenEnv && !token)
      )
        throw Error('Invalid AI provider or missing API key: ' + b.id)
      ids.add(b.id)
      return { ...b, token, local }
    })
  if (auto && installed())
    list.unshift({
      id: 'local',
      model: 'Qwen3-1.7B',
      local: true,
      builtin: true,
      maxCalls: 500,
      maxOutput: 420,
      timeout: 105000,
      owners: [],
    })
  return list
}
export function modelHub(s, cfg) {
  const acquire = slots(8, 32, 12000)
  const runtime = localRunner(),
    running = new Set()
  const available = (owner) =>
    (cfg.sandbox ? [] : cfg.ai || []).filter(
      (p) => p.owners.includes(owner) || (!cfg.publicOrigin && !p.owners.length),
    )
  const key = (p) => p.id + ':' + now().slice(0, 10)
  const usage = (owner, p) => s.byRef(owner, 'aiUsage', key(p)) || { calls: 0, tokens: 0 }
  const options = (owner) =>
    available(owner).map((p) => ({
      id: p.id,
      model: p.model,
      local: p.local,
      maxCalls: p.maxCalls,
      calls: usage(owner, p).calls,
      tokens: usage(owner, p).tokens,
    }))
  async function ask(owner, id, consent, system, input, fields = null) {
    const b = available(owner).find((p) => p.id === id)
    strict(b, 'notConfigured')
    strict(b.local || consent === true, 'aConsent')
    const lock = b.builtin ? 'local' : owner
    strict(!running.has(lock), 'aBusy')
    const counter = usage(owner, b)
    strict(counter.calls < b.maxCalls, 'aQuota')
    running.add(lock)
    const ref = key(b)
    let signal, release
    try {
      if (!b.builtin) release = await acquire()
      const target = b.builtin ? await runtime.ready() : b
      const reserved = s.save(owner, 'aiUsage', { ...counter, calls: counter.calls + 1 }, ref)
      const body = {
        model: b.builtin ? 'marsa-local' : b.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: JSON.stringify(input) },
        ],
        [b.outputKey || 'max_tokens']: b.maxOutput,
        stream: false,
      }
      if (b.builtin) {
        body.temperature = 0.35
        body.repeat_penalty = 1.12
        if (!fields) body.max_tokens = 220
        body.chat_template_kwargs = { enable_thinking: false }
        if (fields)
          body.response_format = {
            type: 'json_object',
            schema: {
              type: 'object',
              properties: Object.fromEntries(fields.map((k) => [k, { type: 'string' }])),
              required: fields,
              additionalProperties: false,
            },
          }
      }
      signal = AbortSignal.timeout(b.timeout)
      const r = await (cfg.aiFetch || fetch)(target.url, {
        method: 'POST',
        body: JSON.stringify(body),
        redirect: 'error',
        signal,
        headers: {
          'Content-Type': 'application/json',
          ...(target.token ? { Authorization: 'Bearer ' + target.token } : {}),
        },
      })
      if (!r.ok) {
        await r.body?.cancel()
        fail(
          [401, 403].includes(r.status)
            ? 'upstreamAuth'
            : r.status === 429
              ? 'rateLimited'
              : 'upstreamError',
        )
      }
      let n = 0
      const pieces = []
      for await (const part of r.body) {
        n += part.length
        strict(n < 524288, 'badResponse')
        pieces.push(part)
      }
      const data = JSON.parse(Buffer.concat(pieces).toString('utf8')),
        choice = data?.choices?.[0]
      const tokens = data?.usage?.total_tokens
      if (Number.isSafeInteger(tokens) && tokens > 0)
        s.save(owner, 'aiUsage', { ...reserved, tokens: reserved.tokens + tokens }, ref)
      let value = choice?.message?.content
      strict(typeof value === 'string' && value.trim().length && value.length < 20000, 'badResponse')
      value = value.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
      strict(value && !value.includes('<think>'), 'badResponse')
      if (fields) {
        const obj = JSON.parse(
          value
            .replace(/^```(?:json)?/i, '')
            .replace(/```$/, '')
            .trim(),
        )
        value = Object.fromEntries(
          fields.map((k) => {
            strict(typeof obj?.[k] === 'string' && obj[k].trim() && obj[k].length < 1800, 'badResponse')
            return [k, obj[k].trim()]
          }),
        )
      }
      return { value, model: b.model, short: choice.finish_reason === 'length' }
    } catch (e) {
      if (e.publicCode) throw e
      fail(signal?.aborted ? 'timeout' : e instanceof SyntaxError ? 'badResponse' : 'offline')
    } finally {
      release?.()
      running.delete(lock)
    }
  }
  return { ask, options, shutdown: runtime.shutdown }
}
