import { useState } from 'react'
import { zipSync } from 'fflate'
import { Archive, Layers, Upload } from 'lucide-react'
import { api } from '../client.mjs'
import { useApp, Button, Select, Modal, Notice, Tag, Input } from './base.jsx'

export function BatchTools({ options, read }) {
  const { t, state, reload, date, run } = useApp()
  const [open, show] = useState(false),
    [files, setFiles] = useState([]),
    [error, warn] = useState(''),
    [busy, work] = useState(false)
  const [type, set] = useState('white'),
    [size, resize] = useState('1200')
  const groups = Map.groupBy(
    state.jobs.filter((j) => j.batch),
    (j) => j.batch,
  )
  async function choose(e) {
    const items = Array.from(e.target.files)
    e.target.value = ''
    if (!items.length) return
    if (items.length > 12) return warn('batchLimitImages')
    work(true)
    warn('')
    try {
      const next = []
      for (const file of items) next.push({ ...(await read(file)), name: file.name.slice(0, 100) })
      setFiles(next)
    } catch (ex) {
      warn(ex.code || 'invalidImage')
    } finally {
      work(false)
    }
  }
  async function submit() {
    const batch = crypto.randomUUID()
    work(true)
    warn('')
    let submitted = 0
    try {
      for (const f of files) {
        await api('image', {
          name: f.name,
          size: Number(size),
          format: options.format,
          mode: options.mode,
          type: type === 'white' ? 'white' : 'scene',
          scene: type === 'forest' ? 'forest' : 'studio',
          files: [{ data: f.data }],
          batch,
        })
        setFiles(files.slice(++submitted))
      }
    } catch (e) {
      warn(e.code || 'internal')
    } finally {
      await run(reload)
      work(false)
    }
  }
  async function save(batch, jobs) {
    work(true)
    warn('')
    try {
      const entries = {}
      for (const j of jobs.filter((j) => j.output)) {
        const src = await api('media', { id: j.output })
        const name = (j.name || j.type)
          .replace(/\.[^.]*$/, '')
          .replace(/[^\p{L}\p{N}_-]+/gu, '_')
          .slice(0, 55)
        entries[name + '-' + j.id.slice(0, 8) + '.' + j.format] = Uint8Array.from(
          atob(src.split(',')[1]),
          (c) => c.charCodeAt(0),
        )
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }))
      a.download = 'Marsa-' + batch.slice(0, 8) + '.zip'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    } catch (e) {
      warn(e.code || 'internal')
    } finally {
      work(false)
    }
  }
  return (
    <>
      <Button icon={Layers} onClick={() => show(true)}>
        {t('batchStudio')}
      </Button>
      {open && (
        <Modal
          title={t('batchStudio')}
          wide
          close={() => {
            if (!busy) {
              show(false)
              setFiles([])
              warn('')
            }
          }}
        >
          <div className="stack">
            <p>
              {t('batchHint')} · {options.format.toUpperCase()} · {t(options.mode)}
            </p>
            <div className="grid two">
              <Select
                disabled={busy}
                label={t('batchStyle')}
                value={type}
                onChange={set}
                items={['white', 'officeScene', 'forest']}
              />
              <Select
                disabled={busy}
                label={t('size')}
                value={size}
                onChange={resize}
                items={['800', '1200', '1600', '2000', '2400']}
              />
            </div>
            <input
              type="file"
              aria-label={t('batchStudio')}
              multiple
              accept="image/webp,image/jpeg,image/png"
              disabled={busy}
              onChange={choose}
            />
            {!!files.length && (
              <div className="v2-batch">
                {files.map((f, i) => (
                  <img src={f.src} key={i} alt={f.name} />
                ))}
              </div>
            )}
            {error && <Notice error>{t(error)}</Notice>}
            <Button variant="primary" icon={Upload} disabled={!files.length} busy={busy} onClick={submit}>
              {t('batchStart')} ({files.length})
            </Button>
            {[...groups].map(([key, jobs]) => {
              const count = jobs.filter((j) => j.output).length,
                failed = jobs.filter((j) => j.error).length
              return (
                <div key={key} className="row wrap spread">
                  <div>
                    <strong>{date(jobs[0].created)}</strong> · {count}/{jobs.length}{' '}
                    {!!failed && (
                      <Tag tone="err">
                        {t('failed')} {failed}
                      </Tag>
                    )}
                  </div>
                  <Button
                    icon={Archive}
                    disabled={busy || !count || count + failed !== jobs.length}
                    onClick={() => save(key, jobs)}
                  >
                    {t('saveZip')}
                  </Button>
                </div>
              )
            })}
          </div>
        </Modal>
      )}
    </>
  )
}
