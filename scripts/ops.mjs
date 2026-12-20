import fs from 'node:fs'
import path from 'node:path'
import { directory } from '../server/config.mjs'

// Local command only. No credentials, user content or public metrics endpoint.
export function checkRuntime(dir = directory, now = Date.now()) {
  const warnings = []
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'metrics.json'), 'utf8'))
  if (!Number.isFinite(m.at) || m.at > now + 5000 || now - m.at > 150000) warnings.push('metrics-stale')
  const stat = fs.statfsSync(dir)
  const free = stat.bavail * stat.bsize
  const db = fs.statSync(path.join(dir, 'marsa.sqlite')).size
  if (free < Math.max(1024 ** 3, db * 3)) warnings.push('disk-space')
  if (m.rssMiB > 1024) warnings.push('memory')
  if (m.eventLoopP99Ms > 250) warnings.push('event-loop')
  if (m.p95Ms > 1500) warnings.push('response-time')
  const backups = path.join(dir, 'backups')
  let latest = 0
  if (fs.existsSync(backups)) {
    for (const name of fs.readdirSync(backups)) {
      if (!/^marsa-[\dT.Z-]+-[a-f0-9]{4}\.sqlite\.sha256$/.test(name)) continue
      const f = path.join(backups, name)
      if (fs.existsSync(f.slice(0, -7))) latest = Math.max(latest, fs.statSync(f).mtimeMs)
    }
  }
  if (now - latest > 27 * 3600000) warnings.push('backup-overdue')
  return {
    warnings,
    freeMiB: Math.floor(free / 1048576),
    backupAgeHours: latest ? Math.floor((now - latest) / 3600000) : null,
  }
}
if (import.meta.main) {
  try {
    const report = checkRuntime()
    console.log(JSON.stringify(report))
    if (report.warnings.length) process.exitCode = 1
  } catch {
    console.error('Local runtime report unavailable')
    process.exitCode = 2
  }
}
