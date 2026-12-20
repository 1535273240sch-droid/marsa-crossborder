import { useState } from 'react'
import { Calculator, Download } from 'lucide-react'
import { Button, CheckBox, Modal, Notice } from './base.jsx'
import { saveFile, sheets, plainTable } from '../noon-files.mjs'
import { labelFor } from '../selection-book.mjs'
import { checkQuotes, eligibleQuotes, quoteTemplate } from '../selection-quotes.mjs'

export default function QuoteImport({ c, rows, close }) {
  const tr = (zh, ar) => (c.lang === 'ar' ? ar : zh)
  const [preview, setPreview] = useState([])
  const [confirmed, confirm] = useState(false)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const count = eligibleQuotes(rows).length
  const capacity = 250 - c.data.selection.rows.filter((r) => r.plan).length
  const reasons = {
    header: tr(
      '请使用当前市场的原始模板，保留表头和列顺序。',
      'استخدم قالب السوق كما هو مع ترتيب الأعمدة.',
    ),
    changed: tr(
      '市场、名称、报价或版本已变动。请刷新后重新下载模板。',
      'تغيرت السوق أو العروض. حدّث الصفحة وحمّل القالب مجدداً.',
    ),
    duplicate: tr('同一商品只能填写一行。', 'سطر واحد لكل منتج.'),
    size: tr('每批最多 200 行，文件上限 2 MB。', 'حتى ٢٠٠ سطر و٢ ميغابايت.'),
    field: tr('请检查必填值、单位、精度和规格文本。', 'تحقّق من القيم والوحدات والدقة والمواصفات.'),
    empty: tr('文件里没有填写任何报价。', 'لم تُدخل أي عروض أسعار.'),
  }
  const download = () => {
    try {
      saveFile(
        'Marsa-' + (c.demo ? 'DEMO-' : '') + 'Quotes-' + c.country + '-' + c.data.selection.day + '.xlsx',
        quoteTemplate(c, rows),
      )
    } catch {
      fail(reasons.size)
    }
  }
  const load = async (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    setPreview([])
    confirm(false)
    fail('')
    if (!file) return
    if (!file.size || file.size > 2 * 1024 * 1024) return fail(reasons.size)
    wait(true)
    try {
      const ext = file.name.split('.').at(-1).toLowerCase()
      if (!['csv', 'xlsx'].includes(ext)) throw Error()
      const docs =
        ext === 'xlsx'
          ? sheets(new Uint8Array(await file.arrayBuffer()), true, { plainNumbers: true })
          : [plainTable(await file.text(), ',', true)]
      if (docs.length !== 1) throw Error()
      const entries = checkQuotes(
        c,
        rows,
        docs[0].rows.map((r) => r.values),
      )
      if (entries.length > capacity)
        return fail(tr('跟进名额不足，剩余 ', 'الحد المتبقي ') + c.num(capacity))
      setPreview(entries)
    } catch (e) {
      fail(
        [
          e.line ? tr('第 ' + e.line + ' 行', 'السطر ' + e.line) : '',
          e.key ? labelFor(c.lang, e.key) : '',
          reasons[e.message] ||
            tr(
              '请使用单页 Excel 或 UTF-8 CSV，只填数值，去掉公式和百分比格式。',
              'استخدم ورقة Excel واحدة أو CSV بترميز UTF-8 وقيم رقمية دون صيغ أو تنسيق النسبة المئوية.',
            ),
        ]
          .filter(Boolean)
          .join(' · '),
      )
    } finally {
      wait(false)
    }
  }
  const save = async () => {
    if (busy || !confirmed || !preview.length) return
    wait(true)
    const result = await c.run('addQuotes', {
      quotes: preview.map(({ key, version, plan }) => ({ key, version, plan })),
      confirm: true,
    })
    if (result) close()
    else {
      wait(false)
      confirm(false)
      fail(
        tr(
          '整批未保存。请检查报价或刷新后重试。',
          'لم تحفظ الدفعة. تحقق من العروض أو حدّث الصفحة وأعد المحاولة.',
        ),
      )
    }
  }
  const passes = ({ calc }) => calc.passes && calc.downside > 0
  return (
    <Modal wide title={tr('批量试算', 'حساب دفعة عروض')} close={() => !busy && close()}>
      <div className="sl-import stack" data-selection="quotes">
        <div className="row spread wrap">
          <b>
            {c.country} · {c.currency} · {tr('可新增', 'متاح')} {c.num(count)}
          </b>
          <Button
            icon={Download}
            disabled={busy || !count || count > 200}
            data-selection="quote-template"
            onClick={download}
          >
            {tr('下载询价模板', 'تنزيل القالب')}
          </Button>
        </div>
        <small>
          {tr(
            '模板只含当前筛选中有新证据、尚未跟进的商品。可删掉不需要的行，最多 200 项。已有方案请单独修改。',
            'المنتجات الحديثة غير المحفوظة ضمن الفلاتر الحالية فقط. احذف الصفوف غير المطلوبة. الحد ٢٠٠، وعدّل الخطط السابقة بشكل منفرد.',
          )}
        </small>
        {count > 200 && (
          <Notice>{tr('请先按品类筛选到 200 项以内。', 'اختر فئة لتقليص العدد إلى ٢٠٠ أو أقل.')}</Notice>
        )}
        <p>
          {tr(
            '先填规格和含税售价，再填采购价、汇率和单件费用。汇率按每元人民币兑换的当地货币填写。税费和目标利润率填数字，10% 填 10。无费用填 0，不确定就整行留空。',
            'أدخل المواصفات والسعر الشامل والتكاليف لكل وحدة. سعر الصرف بالعملة المحلية لليوان الواحد. أدخل 10 لنسبة 10% وصفر للتكاليف المعدومة. اترك الصف فارغاً إن لم تكن متأكداً.',
          )}
        </p>
        <label>
          {tr('读取填好的表格', 'تحميل الملف المكتمل')}
          <input
            type="file"
            accept=".csv,.xlsx"
            data-selection="quote-file"
            onChange={load}
            disabled={busy}
          />
        </label>
        {error && <Notice error>{error}</Notice>}
        {!!preview.length && (
          <>
            <strong>
              {tr('待确认', 'للمراجعة')} {c.num(preview.length)} · {tr('试算达标', 'تحققت الشروط')}{' '}
              {c.num(preview.filter(passes).length)}
            </strong>
            <div className="sl-quote-grid" data-selection="quote-preview">
              <div>
                {[
                  tr('商品 / 规格', 'المنتج'),
                  tr('采购价 / 上限', 'الشراء / الحد') + ' · CNY',
                  tr('单件利润', 'الربح') + ' · ' + c.currency,
                  tr('降价后利润', 'بعد التخفيض') + ' · ' + c.currency,
                ].map((x) => (
                  <small key={x}>{x}</small>
                ))}
              </div>
              {preview.map((x) => (
                <div key={x.key}>
                  <span>
                    {x.label}
                    <small>{x.plan.spec}</small>
                  </span>
                  <bdi>
                    {c.num(x.plan.purchase, 2)} / {c.num(x.calc.ceiling, 2)}
                  </bdi>
                  <bdi className={x.calc.passes ? '' : 'sl-negative'}>{c.num(x.calc.profit, 2)}</bdi>
                  <bdi className={x.calc.downside > 0 ? '' : 'sl-negative'}>
                    {c.num(x.calc.downside, 2)}
                  </bdi>
                </div>
              ))}
            </div>
            <CheckBox data-selection="quote-confirm" checked={confirmed} onChange={confirm} disabled={busy}>
              {tr(
                '已核对金额和单位。只保存为询价，逐项核对同款后再判断是否打样。',
                'راجعت المبالغ والوحدات. للحفظ كعروض أسعار فقط حتى مطابقة المواصفات.',
              )}
            </CheckBox>
            <Button
              variant="primary"
              icon={Calculator}
              data-selection="quote-save"
              busy={busy}
              disabled={!confirmed}
              onClick={save}
            >
              {tr('保存这批报价', 'حفظ العروض')}
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}
