import { CompactEncrypt, compactDecrypt, importSPKI, base64url } from 'jose'
const utf8 = new TextEncoder()
export function transport(base, storage, send = (...args) => fetch(...args)) {
  let publicKey
  async function getKey() {
    const response = await send(base + '/key', {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
      redirect: 'error',
    })
    if (!response.ok) throw Error('offline')
    const pem = await response.text()
    const pin = await storage.pin()
    if (pin && pin !== pem) throw Object.assign(Error('changedKey'), { code: 'changedKey' })
    const key = await importSPKI(pem, 'RSA-OAEP-256')
    if (!pin) await storage.pin(pem)
    return key
  }
  async function call(action, data = {}, token) {
    try {
      publicKey ??= await getKey()
      const reply = crypto.getRandomValues(new Uint8Array(32))
      const req = { action, data, token, time: Date.now(), reply: base64url.encode(reply) }
      const body = await new CompactEncrypt(utf8.encode(JSON.stringify(req)))
        .setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM' })
        .encrypt(publicKey)
      const response = await send(base + '/action', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/jose' },
        redirect: 'error',
        signal: AbortSignal.timeout(
          action === 'sync' ? 750000 : ['advisor', 'insights'].includes(action) ? 200000 : 90000,
        ),
      })
      if (response.status === 413) throw Object.assign(Error('fileSize'), { code: 'fileSize' })
      if (response.status === 429) throw Object.assign(Error('rateLimited'), { code: 'rateLimited' })
      if (!response.ok) throw Error('offline')
      const { plaintext } = await compactDecrypt(await response.text(), reply, {
        keyManagementAlgorithms: ['dir'],
        contentEncryptionAlgorithms: ['A256GCM'],
      })
      const result = JSON.parse(new TextDecoder().decode(plaintext))
      if (result.error)
        throw Object.assign(Error(result.error), { code: result.error, detail: result.detail })
      return result.value
    } catch (e) {
      if (e instanceof Error && typeof e.code === 'string' && !e.code.startsWith('ERR_')) throw e
      publicKey = null
      const code = e.name === 'TimeoutError' ? 'timeout' : 'offline'
      throw Object.assign(Error(code), { code })
    }
  }
  return call
}
