import { useRef, useState, useEffect } from 'react'
import { Copy, Download } from 'lucide-react'
import { Button, Modal, Notice } from './base.jsx'
import { briefModel } from '../selection-brief.mjs'
import { drawBrief } from '../brief-canvas.mjs'
import { saveFile } from '../noon-files.mjs'

export default function SelectionBrief({ c, rows, close }) {
  const tr = (zh, ar) => (c.lang === 'ar' ? ar : zh)
  const ref = useRef(null)
  const text = useRef(null)
  // Freeze the scope while previewing. Saving must always reproduce the card on screen.
  const [m] = useState(() => briefModel(c, rows))
  const [state, update] = useState('loading')
  const [copied, feedback] = useState('')
  useEffect(() => {
    try {
      drawBrief(ref.current, m)
      update('ready')
    } catch {
      update('error')
    }
  }, [m])
  const download = () => {
    try {
      ref.current.toBlob((blob) => {
        try {
          if (!blob) throw Error('png')
          saveFile('Marsa-' + (m.demo ? 'DEMO-' : '') + 'Brief-' + c.country + '-' + m.day + '.png', blob)
        } catch {
          update('error')
        }
      }, 'image/png')
    } catch {
      update('error')
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(m.text)
      feedback('ok')
    } catch {
      text.current?.focus()
      text.current?.select()
      feedback('manual')
    }
  }
  return (
    <Modal title={tr('一页简报', 'ملخص الاختيار')} close={close} wide>
      <div className="sl-brief" data-selection="brief">
        <div className="row wrap spread">
          <small>
            {tr(
              '按当前筛选汇总，展示最多 6 项。仅在本机生成。',
              'وفق التصفية الحالية، ستة عناصر كحد أقصى. يُعدّ محلياً فقط.',
            )}
          </small>
          <div className="row wrap">
            <Button icon={Copy} onClick={copy} data-selection="brief-copy">
              {tr('复制短文', 'نسخ النص')}
            </Button>
            <Button
              variant="primary"
              icon={Download}
              onClick={download}
              disabled={state !== 'ready'}
              data-selection="brief-png"
            >
              {tr('保存图片', 'حفظ الصورة')}
            </Button>
          </div>
        </div>
        <textarea
          dir={m.rtl ? 'rtl' : 'ltr'}
          ref={text}
          data-selection="brief-text"
          readOnly
          rows={6}
          aria-label={tr('简报短文', 'نص الملخص')}
          value={m.text}
        />
        {copied && (
          <small role="status">
            {copied === 'ok'
              ? tr('已复制到本机剪贴板。', 'نُسخ النص محلياً.')
              : tr('已选中文字，请按 Ctrl+C 复制。', 'تم تحديد النص، اضغط Ctrl+C للنسخ.')}
          </small>
        )}
        {state === 'error' && (
          <Notice error>
            {tr('未能生成图片，可以复制上方短文。', 'تعذر إنشاء الصورة. يمكنك نسخ النص أعلاه.')}
          </Notice>
        )}
        <canvas ref={ref} hidden={state === 'error'} aria-label={m.text} role="img" />
      </div>
    </Modal>
  )
}
