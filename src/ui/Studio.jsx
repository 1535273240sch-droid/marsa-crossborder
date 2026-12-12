import { useState, useEffect, useRef } from 'react'
import {
  ImagePlus,
  Images,
  MoveUp,
  Download,
  X,
  RefreshCw,
  Eye,
  Upload,
  Camera,
  CopyPlus,
  Brush,
} from 'lucide-react'
import Retouch from './Retouch.jsx'
import { api } from '../client.mjs'
import { BatchTools } from './BatchTools.jsx'
import {
  useApp,
  Page,
  Tag,
  Field,
  Input,
  CheckBox,
  Button,
  IconBtn,
  Notice,
  Modal,
  Select,
  Empty,
  Tabs,
  ConfirmRemove,
  download,
  External,
} from './base.jsx'
import { prodName } from './Catalog.jsx'
const examples = ['bottle', 'bag', 'mug', 'headset', 'watch', 'lamp', 'chair', 'shoes']
function example(id) {
  return { example: id, src: 'examples/' + id + '.jpg', label: '' }
}
function Preview({ id, alt }) {
  const [src, set] = useState(null),
    { t } = useApp()
  useEffect(() => {
    let current = true
    api('media', { id })
      .then((data) => current && set(data))
      .catch(() => current && set('error'))
    return () => {
      current = false
    }
  }, [id])
  return !src || src === 'error' ? (
    <small>{t(src ? 'offline' : 'loading')}</small>
  ) : (
    <img src={src} alt={alt} />
  )
}
function Job({ job: j, reuse }) {
  const { t, num, date, run, mutate } = useApp()
  const [open, set] = useState(false)
  const title = j.name || t(j.type)
  const save = () =>
    run(async () =>
      download(
        'Marsa-' + j.type + '-' + j.id.slice(0, 8) + '.' + j.format,
        await api('media', { id: j.output }),
      ),
    )
  const retry = (mode) => run(() => mutate('retry', { id: j.id, mode }))
  return (
    <div className="job">
      <button className="thumb" onClick={() => set(true)} disabled={!j.output}>
        {j.preview ? <Preview id={j.preview} alt={title} /> : <Images size={25} />}
      </button>
      <div className="grow">
        <div className="row wrap">
          <bdi>{title}</bdi>
          {j.sample && <Tag>{t('sample')}</Tag>}
          <Tag tone={j.error ? 'err' : j.output ? 'ok' : ''}>{t(j.status)}</Tag>
        </div>
        <small>
          {t(j.type)} · {num(j.size)} px · {date(j.created)}
        </small>
        {j.status === 'working' || j.status === 'queued' ? <progress max="100" value={j.progress} /> : null}
        {j.error && (
          <>
            <small className="negative">{t(j.error)}</small>
            <div className="row wrap">
              <Button icon={RefreshCw} variant="link" onClick={() => retry()}>
                {t('retry')}
              </Button>
              {['noSubject', 'modelError'].includes(j.error) && (
                <Button variant="link" onClick={() => retry('keep')}>
                  {t('retryKeep')}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      <div className="row wrap tight">
        <IconBtn label={t('reuse')} icon={CopyPlus} onClick={() => run(() => reuse(j))} />
        {j.output && (
          <>
            <IconBtn label={t('preview')} icon={Eye} onClick={() => set(true)} />
            <IconBtn label={t('download')} icon={Download} onClick={save} />
          </>
        )}
        {(j.output || j.error) && <ConfirmRemove kind="job" id={j.id} />}
      </div>
      {open && (
        <Modal title={title} close={() => set(false)} wide>
          <div className="stack">
            <div className="preview">
              <Preview id={j.output} alt={title} />
            </div>
            <Button variant="primary" icon={Download} onClick={save}>
              {t('download')}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
function read(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return reject({ code: 'invalidImage' })
    if (file.size > 6 * 1024 * 1024) return reject({ code: 'fileSize' })
    const reader = new FileReader()
    reader.onload = () => resolve({ data: reader.result, src: reader.result, label: '' })
    reader.onerror = () => reject({ code: 'invalidImage' })
    reader.readAsDataURL(file)
  })
}
export default function Studio({ product }) {
  const { t, lang, state, mutate, run } = useApp()
  const [v, set] = useState({
    type: 'white',
    mode: 'auto',
    scene: 'studio',
    size: 1200,
    format: 'png',
    text: '',
    confirmed: false,
    name: product ? prodName(product, lang) : '',
  })
  const [files, setFiles] = useState(() => (product?.sample ? [example(product.image)] : []))
  const [busy, setBusy] = useState(false),
    [pick, open] = useState(false)
  const [editing, edit] = useState(null)
  const input = useRef()
  const [error, setError] = useState('')
  const grid = v.type === 'grid'
  const bind = (k) => ({ value: v[k], onChange: (value) => set({ ...v, [k]: value }), label: t(k) })
  function add(newFiles) {
    if (grid && files.length + newFiles.length > 4) {
      setError('selectImages')
      return
    }
    setFiles(grid ? [...files, ...newFiles] : newFiles.slice(0, 1))
    setError('')
    open(false)
  }
  async function upload(e) {
    try {
      const chosen = Array.from(e.target.files)
      if (chosen.length > 4) throw { code: 'selectImages' }
      if (chosen.length) add(await Promise.all(chosen.map(read)))
    } catch (ex) {
      setError(ex.code || 'invalidImage')
    } finally {
      e.target.value = ''
    }
  }
  function move(i) {
    const next = [...files]
    ;[next[i - 1], next[i]] = [next[i], next[i - 1]]
    setFiles(next)
  }
  async function reuse(j) {
    const originals = await Promise.all(
      j.inputs.map(async (media, i) => ({
        media,
        src: await api('media', { id: media }),
        label: j.labels[i] || '',
        sample: j.sample,
      })),
    )
    const { name, type, mode, scene, size, format, text } = j
    set({ name, type, mode, scene, size, format, text, confirmed: false })
    setFiles(originals)
    setError('')
    window.scrollTo(0, 0)
  }
  async function submit() {
    setBusy(true)
    setError('')
    try {
      await mutate('image', {
        ...v,
        size: Number(v.size),
        files: files.map(({ data, example, media, sample }) => ({ data, example, media, sample })),
        labels: files.map((f) => f.label),
      })
      run(() => true, t('renderStart'))
    } catch (e) {
      setError(e.code || 'renderError')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Page title={t('studio')} subtitle={t('localRender')} actions={<BatchTools read={read} options={v} />}>
      <div className="studio-layout">
        <div className="panel stack">
          <Tabs
            value={v.type}
            items={['white', 'scene', 'feature', 'grid']}
            onChange={(type) => {
              set({ ...v, type, confirmed: false })
              setError('')
              if (type !== 'grid') setFiles(files.slice(0, 1))
            }}
          />
          <Input {...bind('name')} maxLength="100" />
          {product && !product.sample && (
            <div className="row wrap">
              <External href={product.url} />
              <External href={product.image} />
            </div>
          )}
          {grid && <small>{t('gridHint')}</small>}
          <div className="uploads">
            {files.map((f, i) => (
              <div className="file-row" key={i}>
                <img src={f.src} alt={f.label || t('preview')} />
                {grid && (
                  <Input
                    label={t('labels') + ' ' + (i + 1)}
                    maxLength="24"
                    value={f.label}
                    onChange={(value) =>
                      setFiles(files.map((row, index) => (index === i ? { ...row, label: value } : row)))
                    }
                  />
                )}
                {i > 0 && <IconBtn icon={MoveUp} label={t('moveUp')} onClick={() => move(i)} />}
                <IconBtn icon={Brush} label={t('refine')} onClick={() => edit(i)} />
                <IconBtn
                  label={t('remove')}
                  icon={X}
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                />
              </div>
            ))}
            <input
              type="file"
              hidden
              multiple={grid}
              accept="image/jpeg,image/png,image/webp"
              ref={input}
              onChange={upload}
            />
            {(!grid || files.length < 4) && (
              <div className="stack compact center">
                <div className="row wrap center">
                  <Button icon={Upload} onClick={() => input.current.click()}>
                    {t('upload')}
                  </Button>
                  <Button variant="quiet" onClick={() => open(true)}>
                    {t('useExample')}
                  </Button>
                </div>
                <small>{t('uploadHint')}</small>
              </div>
            )}
          </div>
          {v.type === 'scene' && (
            <Select
              label={t('style')}
              value={v.scene}
              items={[['studio', t('officeScene')], 'forest']}
              onChange={(scene) => set({ ...v, scene })}
            />
          )}
          {v.type === 'feature' && (
            <>
              <Field label={t('selling')} hint={t('sellingHint')}>
                <textarea
                  dir="auto"
                  rows="3"
                  value={v.text}
                  onChange={(e) => set({ ...v, text: e.target.value, confirmed: false })}
                />
              </Field>
              <CheckBox checked={v.confirmed} onChange={(confirmed) => set({ ...v, confirmed })}>
                {t('confirm')}
              </CheckBox>
            </>
          )}
          <div className="grid two">
            <Select {...bind('mode')} items={['auto', 'keep']} />
            <Select
              {...bind('format')}
              items={[
                ['png', 'PNG'],
                ['jpg', 'JPG'],
              ]}
            />
          </div>
          <Input {...bind('size')} type="number" min="512" max="2400" hint="512 – 2400 px" />
          {error && <Notice error>{t(error)}</Notice>}
          <Button icon={ImagePlus} variant="primary" busy={busy} onClick={submit}>
            {t('generate')}
          </Button>
        </div>
        <div className="panel job-list">
          <h2>
            <Images />
            {t('imageHistory')}
          </h2>
          {state.jobs.length ? (
            state.jobs.map((j) => <Job key={j.id} job={j} reuse={reuse} />)
          ) : (
            <Empty icon={Camera} />
          )}
        </div>
      </div>
      {pick && (
        <Modal title={t('useExample')} close={() => open(false)}>
          <div className="samples">
            {examples.map((k) => (
              <button key={k} onClick={() => add([example(k)])}>
                <img src={example(k).src} alt={t('sample') + ' ' + (examples.indexOf(k) + 1)} />
              </button>
            ))}
          </div>
        </Modal>
      )}
      {editing !== null && (
        <Retouch
          file={files[editing]}
          close={() => edit(null)}
          apply={(file) => {
            setFiles(files.map((f, i) => (i === editing ? file : f)))
            edit(null)
          }}
        />
      )}
    </Page>
  )
}
