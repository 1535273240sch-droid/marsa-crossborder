import { useContext, createContext, useEffect, useRef, useState } from 'react'
import {
  X,
  Search,
  PackageOpen,
  Check,
  AlertCircle,
  Download,
  FileUp,
  LoaderCircle,
  Languages,
  ExternalLink,
  Eye,
  EyeOff,
  Trash2,
  Copy,
} from 'lucide-react'
import { csv, digits } from '../domain.mjs'
import { api } from '../client.mjs'
export const Context = createContext(null)
export const useApp = () => useContext(Context)
export function Brand() {
  const { t } = useApp()
  return (
    <div className="brand">
      <img src="mark.svg" alt="" width="36" />
      <b>{t('brand')}</b>
      <span>MARSA</span>
    </div>
  )
}
export function Button({
  children,
  icon: Icon,
  variant = '',
  busy = false,
  className = '',
  disabled,
  ...rest
}) {
  const Symbol = busy ? LoaderCircle : Icon
  return (
    <button
      type="button"
      className={'btn ' + variant + ' ' + className}
      disabled={busy || disabled}
      {...rest}
    >
      {Symbol && <Symbol size={16} className={busy ? 'spin' : ''} />} {children}
    </button>
  )
}
export function IconBtn({ label, icon, ...props }) {
  return <Button icon={icon} aria-label={label} title={label} variant="icon" {...props} />
}
export function SwitchLang() {
  const { lang, setLang } = useApp()
  return (
    <Button
      variant="quiet"
      icon={Languages}
      onClick={() => setLang(lang === 'ar' ? 'zh' : 'ar')}
      data-test="language"
    >
      {lang === 'ar' ? '中文' : 'العربية'}
    </Button>
  )
}
export function Field({ label, error, hint, children, className = '' }) {
  const { t } = useApp()
  return (
    <label className={'field ' + className + (error ? ' bad' : '')}>
      <span>{label}</span>
      {children}
      {error ? <small role="alert">{t(error)}</small> : hint ? <small>{hint}</small> : null}
    </label>
  )
}
export function Input({ label, error, hint, className, value, onChange, unit, ...props }) {
  const [visible, set] = useState(false)
  const { t } = useApp()
  const password = props.type === 'password'
  const numeric = props.inputMode === 'decimal' || props.name === 'qty'
  return (
    <Field {...{ label, error, hint, className }}>
      <div className="input-wrap">
        <input
          aria-label={label}
          value={value ?? ''}
          onChange={(e) => onChange?.(numeric ? digits(e.target.value) : e.target.value)}
          {...props}
          type={password && visible ? 'text' : props.type}
        />
        {unit && <span>{unit}</span>}
        {password && (
          <IconBtn icon={visible ? EyeOff : Eye} label={t('password')} onClick={() => set(!visible)} />
        )}
      </div>
    </Field>
  )
}
export function Select({ label, items, value, onChange, className = '', ...props }) {
  const { t } = useApp()
  const el = (
    <select
      aria-label={label || props['aria-label']}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      {...props}
    >
      {items.map((v) =>
        Array.isArray(v) ? (
          <option key={v[0]} value={v[0]}>
            {v[1]}
          </option>
        ) : (
          <option key={v} value={v}>
            {t(v)}
          </option>
        ),
      )}
    </select>
  )
  return label ? <Field {...{ label, className }}>{el}</Field> : el
}
export function CheckBox({ children, checked, onChange, ...props }) {
  return (
    <label className="check">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} {...props} />
      {children}
    </label>
  )
}
export function Filter({ value, set, placeholder }) {
  const { t } = useApp()
  return (
    <label className="filter">
      <Search size={16} />
      <input
        type="search"
        aria-label={placeholder || t('search')}
        placeholder={placeholder || t('search')}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function Modal({ title, children, close, wide = false }) {
  const ref = useRef()
  const { t } = useApp()
  useEffect(() => {
    const node = ref.current
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="modal-title">
          <h2>{title}</h2>
          <IconBtn label={t('close')} icon={X} onClick={close} />
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </dialog>
  )
}
export function Notice({ children, error = false }) {
  const Symbol = error ? AlertCircle : Check
  return (
    <div className={'notice ' + (error ? 'warn' : '')} role={error ? 'alert' : 'status'}>
      <Symbol size={16} />
      <span>{children}</span>
    </div>
  )
}
export function Empty({ title, text, icon: Icon = PackageOpen, children }) {
  const { t } = useApp()
  return (
    <div className="empty">
      <Icon size={35} strokeWidth={1.4} />
      <h3>{title || t('empty')}</h3>
      {text && <p>{text}</p>}
      <div className="row wrap center">{children}</div>
    </div>
  )
}
export function Page({ title, children, actions, subtitle }) {
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="row wrap">{actions}</div>
      </header>
      {children}
    </section>
  )
}
export function Tag({ children, tone = '' }) {
  return <span className={'tag ' + tone}>{children}</span>
}
export function Tabs({ items, value, onChange }) {
  const { t } = useApp()
  return (
    <div className="tabs">
      {items.map((item) => {
        const [key, label] = Array.isArray(item) ? item : [item, t(item)]
        return (
          <button
            key={key}
            className={value === key ? 'chosen' : ''}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}
export function Pair({ label, children, strong = false }) {
  return (
    <div className={'pair ' + (strong ? 'strong' : '')}>
      <span>{label}</span>
      <bdi>{children ?? '—'}</bdi>
    </div>
  )
}
export function download(name, data) {
  const a = document.createElement('a')
  a.download = name
  const url = data.startsWith('data:image/')
    ? data
    : URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }))
  a.href = url
  a.click()
  if (url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export function Export({ kind, ids, catalog, count }) {
  const { t, run } = useApp()
  return (
    <Button
      icon={Download}
      disabled={catalog ? !count : !ids.length}
      onClick={() =>
        run(async () => download('Marsa-' + kind + '.csv', await api('export', { kind, ids, catalog })))
      }
    >
      {t('export')}
    </Button>
  )
}
export function Import({ shipping = false, close }) {
  const { t, run, mutate, num } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [file, setFile] = useState(null)
  const fields = shipping
    ? ['order', 'carrier', 'tracking', 'warehouse', 'qty']
    : [
        'source',
        'sourceId',
        'name',
        'category',
        'price',
        'max',
        'currency',
        'moq',
        'brand',
        'oem',
        'spec',
        'reason',
        'score',
        'image',
        'url',
        'sourceTime',
        'expiresAt',
      ]
  async function submit() {
    setBusy(true)
    try {
      if (!file || file.size > 2048000) throw { code: 'invalidCSV' }
      const result = await mutate(shipping ? 'shipment' : 'import', { csv: await file.text() })
      const m = shipping ? result.filter((v) => v.duplicate).length : result.updated
      close()
      run(
        () => true,
        t('importResult', { m: num(m), n: num(shipping ? result.length - m : result.inserted) }),
      )
    } catch (e) {
      setError(t(e.code || 'invalidCSV', e.detail))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={t('importCSV')} close={close}>
      <div className="stack">
        <p>
          {t('csvHelp')} {t(shipping ? 'shipCSV' : 'productHelp')}
        </p>
        <Button
          icon={Download}
          onClick={() => download(shipping ? 'shipments.csv' : 'products.csv', csv([], fields))}
        >
          {t('template')}
        </Button>
        <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files[0])} />
        {error && <Notice error>{error}</Notice>}
        <Button icon={FileUp} busy={busy} disabled={!file} variant="primary" onClick={submit}>
          {t('importCSV')}
        </Button>
      </div>
    </Modal>
  )
}
export function ConfirmRemove({ kind, id, onDone }) {
  const { t, mutate, run } = useApp()
  const [open, set] = useState(false)
  return (
    <>
      <IconBtn icon={Trash2} label={t('remove')} onClick={() => set(true)} />
      {open && (
        <Modal title={t('remove')} close={() => set(false)}>
          <div className="stack">
            <p>{t('removeConfirm')}</p>
            <div className="row end">
              <Button onClick={() => set(false)}>{t('cancel')}</Button>
              <Button
                variant="danger"
                onClick={() =>
                  run(async () => {
                    await mutate('remove', { kind, id })
                    set(false)
                    onDone?.()
                  }, t('removed'))
                }
              >
                {t('remove')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
export function ProductImage({ product: p }) {
  const { t } = useApp()
  const [bad, setBad] = useState(false)
  return p.image && !bad ? (
    <img
      loading="lazy"
      referrerPolicy="no-referrer"
      src={p.sample ? 'examples/' + p.image + '.jpg' : p.image}
      alt={p.name}
      onError={() => setBad(true)}
    />
  ) : (
    <span className="no-img">{t('noImage')}</span>
  )
}
export function External({ href }) {
  const { t } = useApp()
  return href ? (
    <a className="link" target="_blank" rel="noopener noreferrer" href={href}>
      {t('openSource')} <ExternalLink size={14} />
    </a>
  ) : null
}
export function CopyText({ value }) {
  const { t, run } = useApp()
  return (
    <span className="copy">
      <bdi>{value}</bdi>
      <IconBtn
        label={t('copy')}
        icon={Copy}
        onClick={() => run(() => navigator.clipboard.writeText(value), t('copied'))}
      />
    </span>
  )
}
