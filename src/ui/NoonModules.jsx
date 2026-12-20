import { useState } from 'react'
import {
  Package,
  ClipboardList,
  Boxes,
  Truck,
  Undo2,
  ReceiptText,
  ChevronDown,
  Download,
} from 'lucide-react'
import { Button, download, useApp } from './base.jsx'
import { csv } from '../domain.mjs'
import '../noon-modules.css'

const sections = [
  ['products', Package, '商品', 'المنتجات', '我的目录默认视图', 'العرض الافتراضي لكتالوجي'],
  ['orders', ClipboardList, '订单', 'الطلبات', 'DirectShip 当前筛选', 'فلتر DirectShip الحالي'],
  ['inventory', Boxes, '库存', 'المخزون', 'FBN 总库存', 'إجمالي مخزون FBN'],
  ['shipments', Truck, '发货', 'الشحنات', '交接历史', 'سجلّ التسليم لنون'],
  ['returns', Undo2, '退货', 'المرتجعات', 'FBP 客户退货', 'مرتجعات عملاء FBP'],
  ['finance', ReceiptText, '财务', 'المالية', '结算单总计', 'إجمالي كشف التسوية'],
]
const labels = {
  idle: ['未读取', 'لم تُقرأ بعد'],
  pending: ['等待读取', 'في الانتظار'],
  loading: ['读取中', 'قيد القراءة'],
  empty: ['当前无记录', 'لا سجلات هنا'],
  summary: ['仅有库存汇总', 'إجمالي المخزون فقط'],
  denied: ['权限不足', 'لا توجد صلاحية'],
  login: ['需登录官网', 'يلزم تسجيل الدخول'],
  unknown: ['未识别页面', 'صفحة غير معروفة'],
  unavailable: ['暂不可用', 'غير متاح حالياً'],
  warehouse: ['待选择仓库', 'يلزم اختيار مستودع'],
  noWarehouse: ['无可用仓库', 'لا يوجد مستودع متاح'],
  scope: ['站点/币种待核对', 'تحقّق من البلد والعملة'],
  timeout: ['读取超时', 'انتهت المهلة'],
  missing: ['页面入口缺失', 'رابط الصفحة غير متاح'],
  closed: ['页面已关闭', 'أُغلقت الصفحة'],
  failed: ['读取失败', 'تعذّرت القراءة'],
}
const fields = {
  order: ['订单号', 'رقم الطلب'],
  shipment: ['包裹号', 'رقم الشحنة'],
  reference: ['参考号', 'الرقم المرجعي'],
  sku: ['SKU', 'SKU'],
  status: ['状态', 'الحالة'],
  qty: ['数量', 'الكمية'],
  stock: ['库存', 'المخزون'],
  price: ['价格', 'السعر'],
  amount: ['金额', 'المبلغ'],
  currency: ['币种', 'العملة'],
  date: ['日期', 'التاريخ'],
}
const pageFields = {
  products: { stock: ['活跃净库存', 'صافي المخزون النشط'] },
  inventory: { stock: ['总库存', 'إجمالي المخزون'] },
  shipments: {
    shipment: ['清单编号', 'رقم كشف التسليم'],
    qty: ['发货数量', 'عدد الشحنات'],
  },
  finance: { amount: ['结算单总计', 'إجمالي كشف التسوية'] },
}
const rowStatus = {
  Live: ['在售', 'معروض للبيع'],
  'Not Live': ['未在售', 'غير معروض للبيع'],
  Active: ['已启用', 'نشط'],
  Inactive: ['未启用', 'غير نشط'],
  Pending: ['待处理', 'معلّق'],
  Approved: ['已批准', 'تمت الموافقة'],
  Rejected: ['已拒绝', 'مرفوض'],
  Processing: ['处理中', 'قيد المعالجة'],
  New: ['新建', 'جديد'],
  Open: ['未关闭', 'مفتوح'],
  Closed: ['已关闭', 'مغلق'],
  Cancelled: ['已取消', 'ملغى'],
  Confirmed: ['已确认', 'مؤكد'],
  Packed: ['已打包', 'تم التغليف'],
  'Ready to Ship': ['待发货', 'جاهز للشحن'],
  Shipped: ['已发货', 'تم الشحن'],
  'In Transit': ['运输中', 'في الطريق'],
  Delivered: ['已送达', 'تم التسليم'],
  Failed: ['失败', 'فشل'],
  Completed: ['已完成', 'مكتمل'],
  Returned: ['已退回', 'تم الإرجاع'],
  Received: ['已收到', 'تم الاستلام'],
  Refunded: ['已退款', 'تم رد المبلغ'],
  Paid: ['已付款', 'مدفوع'],
  Unpaid: ['未付款', 'غير مدفوع'],
  Settled: ['已结算', 'تمت التسوية'],
  'On Hold': ['已暂缓', 'موقوف مؤقتاً'],
  'In Stock': ['有货', 'متوفر'],
  'Out of Stock': ['缺货', 'نفد المخزون'],
}

function Detail({ item, store, m }) {
  const { num, date } = useApp()
  const { key, title, rows, total, at, scope } = item
  const keys = Object.keys(fields).filter((k) => rows.some((row) => row[k] != null))
  const heading = (k) => m(...(pageFields[key]?.[k] ?? fields[k]))
  function exportRows() {
    const data = rows.map((row) => Object.fromEntries(keys.map((k) => [heading(k), row[k]])))
    download('NOON-' + store + '-' + key + '.csv', csv(data, keys.map(heading)))
  }
  function cell(k, value) {
    if (k === 'status' && Object.hasOwn(rowStatus, value)) return m(...rowStatus[value])
    return typeof value === 'number' ? num(value, 20) : (value ?? '—')
  }
  return (
    <div className="nm-detail" data-noon-detail={key}>
      <div className="row wrap spread">
        <div className="row wrap">
          <b>{scope}</b>
          <small>
            {m('已读取 ' + num(rows.length) + ' 行', 'عدد الصفوف المقروءة ' + num(rows.length))}
            {total != null &&
              m(' · 页面标示 ' + num(total) + ' 条', ' · إجمالي الصفحة المعلن ' + num(total))}
            {at > 0 && (
              <>
                {' '}
                · <bdi>{date(at)}</bdi>
              </>
            )}
          </small>
        </div>
        <Button icon={Download} variant="link" onClick={exportRows}>
          {m('导出可见行 CSV', 'تصدير الصفوف الظاهرة CSV')}
        </Button>
      </div>
      <div className="n-scroll" tabIndex={0} role="region" aria-label={title}>
        <table aria-label={title}>
          <thead>
            <tr>
              {keys.map((k) => (
                <th key={k} scope="col">
                  {heading(k)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {keys.map((k) => (
                  <td key={k} title={k === 'status' ? row[k] : undefined}>
                    <bdi>{cell(k, row[k])}</bdi>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Overview({ current, compact }) {
  const { lang, num, date } = useApp()
  const [selected, select] = useState(null)
  const m = (zh, ar) => (lang === 'ar' ? ar : zh)
  const items = sections.map(([key, Icon, zh, ar, pageZh, pageAr]) => {
    const value = current.modules?.[key]
    const status = value?.status ?? 'idle'
    const readable = ['ready', 'limited'].includes(status) && value?.rows?.length > 0
    const count = readable && num(value.rows.length)
    const text = readable
      ? status === 'limited'
        ? m('已读 ' + count + ' 行（部分）', 'قراءة جزئية · ' + count)
        : m('已读 ' + count + ' 行', 'الصفوف المقروءة ' + count)
      : m(...(labels[status] ?? labels.unknown))
    return { ...value, key, Icon, title: m(zh, ar), scope: m(pageZh, pageAr), status, readable, text }
  })
  const active = items.find((item) => item.key === selected && item.readable)
  const available = items.filter((item) => item.readable).length
  const empty = items.filter((item) => item.status === 'empty').length
  const busy = items.filter((item) => ['pending', 'loading'].includes(item.status)).length
  const latest = Math.max(0, ...items.map((item) => item.at || 0))
  const inventory = current.modules?.inventory?.summary
  const summary =
    [
      available && m(num(available) + ' 项有明细', 'بها بيانات ' + num(available)),
      inventory && m('库存已核对', 'تم التحقق من المخزون'),
      empty && m(num(empty) + ' 页无记录', 'بلا سجلات ' + num(empty)),
      busy && m(num(busy) + ' 项读取中', 'قيد القراءة ' + num(busy)),
    ]
      .filter(Boolean)
      .join(' · ') || m('暂无可见明细', 'لا تفاصيل متاحة حالياً')
  const title = m('官网明细', 'صفحات نون')
  if (compact)
    return (
      <small data-noon-modules="compact" role="status">
        {title} · {summary}
      </small>
    )
  return (
    <section className="nm" data-noon-modules="full" aria-label={title}>
      <div className="row wrap spread">
        <strong>{title}</strong>
        <small role="status">
          {summary}
          {!busy && latest > 0 && (
            <>
              {' '}
              · <bdi>{date(latest)}</bdi>
            </>
          )}
        </small>
      </div>
      <div className="nm-grid">
        {items.map(({ key, Icon, title, scope, text, status, readable }) => {
          const Tile = readable ? 'button' : 'div'
          const expanded = active?.key === key
          return (
            <Tile
              key={key}
              data-noon-module={key}
              data-status={status}
              type={readable ? 'button' : undefined}
              aria-expanded={readable ? expanded : undefined}
              onClick={readable ? () => select(expanded ? null : key) : undefined}
            >
              <b>
                <Icon size={15} />
                {title}
                {readable && <ChevronDown size={14} />}
              </b>
              <small>{scope}</small>
              <small className="nm-state">{text}</small>
            </Tile>
          )
        })}
      </div>
      {inventory && (
        <small data-noon-inventory-summary>
          {m(
            'FBN 总库存 ' +
              num(inventory.stock) +
              ' 件 · ' +
              num(inventory.skus) +
              ' 个 SKU · 可售 ' +
              num(inventory.saleable) +
              ' 件 · 不可售 ' +
              num(inventory.unsaleable) +
              ' 件',
            'إجمالي مخزون FBN ' +
              num(inventory.stock) +
              ' · عدد المنتجات ' +
              num(inventory.skus) +
              ' · صالح للبيع ' +
              num(inventory.saleable) +
              ' · غير صالح للبيع ' +
              num(inventory.unsaleable),
          )}
        </small>
      )}
      {items.some((item) => item.status === 'noWarehouse') && (
        <small className="n-warn">
          {m(
            'NOON 显示当前项目无可用的 DirectShip 仓库。请管理员核对仓库启用状态和账号权限，FBN 库存不受此项影响。',
            'لا يعرض نون مستودع DirectShip متاحاً لهذا المشروع. تحقّق مع المسؤول من التفعيل والصلاحيات. لا يؤثر ذلك في مخزون FBN.',
          )}
        </small>
      )}
      {items.some((item) => item.status === 'warehouse') && (
        <small className="n-warn">
          {m(
            '未确认仓库，请在 NOON 配置或选择可用仓库。',
            'لم يُحدّد المستودع. يرجى إعداد مستودع متاح أو اختياره في نون.',
          )}
        </small>
      )}
      {active && <Detail key={active.key} item={active} store={current.store} m={m} />}
      <small>
        {m(
          latest
            ? '保持店铺首页打开，约每 15 分钟自动刷新。每项只读默认列表，最多 100 行。'
            : '进入 NOON 店铺首页并等菜单加载完成，将自动读取六项明细。',
          latest
            ? 'اترك صفحة المتجر مفتوحة للتحديث كل 15 دقيقة تقريباً. للقراءة فقط، حتى 100 صف من كل قائمة.'
            : 'افتح صفحة المتجر الرئيسية في نون وانتظر تحميل القوائم.',
        )}
      </small>
    </section>
  )
}

export default function NoonModules({ current, compact = false }) {
  const { noonSession } = useApp()
  if (noonSession?.paused || current?.view !== 'store') return null
  return <Overview key={current.store + current.project} current={current} compact={compact} />
}
