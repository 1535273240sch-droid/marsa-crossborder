import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readModule } from '../src/noon-module-reader.mjs'

// Simulated isolated-world DOM. An unexpected read of a private column, hidden
// cell, link, input value, or attribute is a test failure.
function element(spec, table) {
  if (typeof spec === 'string') spec = { text: spec }
  return {
    get innerText() {
      assert.ok(!spec.private && !spec.hidden && !spec.faded, 'Read an excluded cell')
      return spec.text || ''
    },
    getClientRects: () => (spec.hidden ? [] : [{}]),
    checkVisibility: () => !spec.faded,
    closest: (selector) => {
      if (selector.startsWith('table,')) return table
      if (selector.includes('[inert]') && spec.inert) return {}
      return null
    },
    colSpan: spec.colSpan,
    querySelector: (selector) => (spec.input && selector.includes('input') ? {} : null),
  }
}
function grid(spec) {
  const table = element(spec)
  const head = spec.cols.map((value) => element(value, table))
  const rows = spec.rows.map((values) => ({
    ...element({}, table),
    querySelectorAll: (selector) => {
      assert.match(selector, /td/)
      assert.match(selector, /gridcell/)
      return values.map((value) => element(value, table))
    },
  }))
  table.querySelectorAll = (selector) => {
    if (selector.includes('columnheader')) return head
    assert.match(selector, /role="row"/)
    return rows
  }
  return table
}
function inspect(kind, labels, tables = [], { loading, login, busy } = {}) {
  const original = globalThis.document
  globalThis.document = {
    readyState: loading ? 'loading' : 'complete',
    querySelectorAll: (selector) => {
      if (selector.includes('password')) return login ? [element('')] : []
      if (selector.includes('aria-busy')) return busy ? [element('')] : []
      if (selector.startsWith('table,')) return tables.map(grid)
      assert.match(selector, /heading/)
      return labels.map((value) => element(value))
    },
  }
  try {
    return readModule(kind)
  } finally {
    if (original) globalThis.document = original
    else delete globalThis.document
  }
}

const privateColumn = { private: true }
const orders = {
  cols: [
    'Order Number',
    'Customer name',
    'Status',
    'SKU',
    'Quantity',
    'Amount (SAR)',
    'Order Date',
    'Phone',
  ],
  rows: [['O-12', privateColumn, 'Shipped', 'ABC/01', '٢', '١٬٢٣٤٫٥٠', '2026-01-12', privateColumn]],
}
test('products require an explicit SKU and never use an unlabeled product name or hidden price', () => {
  assert.deepEqual(
    inspect(
      'products',
      ['Catalog'],
      [
        {
          cols: ['Product Details', 'Price', 'Active Net Stock', 'Seller Status', 'Live Status'],
          rows: [
            ['Title\nNoon SKU: N-123\nPartner SKU: 0007', 'AED 12.95', '0', 'Active', 'Not Live'],
            ['Title\n卖家 SKU\nS_45', { faded: true }, '—', '已停用', '—'],
            ['TitleOnly', '100', '2', 'Active', 'Live'],
          ],
        },
      ],
    ),
    {
      status: 'limited',
      rows: [
        { sku: '0007', price: 12.95, currency: 'AED', stock: 0, status: 'Not Live' },
        { sku: 'S_45', status: 'Inactive' },
      ],
    },
  )
})

test('orders keep business codes, numbers, dates and explicit pagination, excluding customer columns', () => {
  assert.deepEqual(inspect('orders', ['Orders', 'Showing 1 - 1 of 1,234'], [orders]), {
    status: 'limited',
    total: 1234,
    rows: [
      {
        order: 'O-12',
        sku: 'ABC/01',
        status: 'Shipped',
        qty: 2,
        amount: 1234.5,
        currency: 'SAR',
        date: '2026-01-12',
      },
    ],
  })
})

test('inventory requires a valid stock value, including explicit zero, not a barcode or a placeholder', () => {
  assert.deepEqual(
    inspect(
      'inventory',
      ['库存管理'],
      [
        {
          cols: ['SKU', '仓库', '条形码', '总库存'],
          rows: ['٠', '3,110', '', 'N/A', '-', '-1', '1.2', '12,34'].map((n, i) => [
            'S-' + i,
            privateColumn,
            privateColumn,
            n,
          ]),
        },
      ],
    ),
    {
      status: 'limited',
      rows: [
        { sku: 'S-0', stock: 0 },
        { sku: 'S-1', stock: 3110 },
      ],
    },
  )
})

test('NOON empty states require the matching module, including the 1–0 returns pagination', () => {
  for (const [kind, labels, cols] of [
    [
      'products',
      ['我的目录', '无数据', '显示 0 到 0 条记录，共 0 条记录'],
      ['全选', '产品详情', '价格', '预估费用', '活跃净库存', '性能', '卖家状态', '实时状态'],
    ],
    ['products', ['My Catalog', 'Showing 0 to 0 of 0 entries']],
    [
      'inventory',
      ['我的库存', '无数据'],
      ['产品', '尺寸', 'SKU', '条形码', '仓库', '可销售的', '不可销售', '总库存'],
    ],
    ['inventory', ['My Inventory', 'No data']],
    [
      'orders',
      ['直销订单', '暂无订单可供查看'],
      ['订单号', '收到于', '数量', '状态', '最后更新于', '预计发货时间', '操作'],
    ],
    ['orders', ['Directship Orders', 'No orders available to view']],
    ['shipments', ['交接历史', '暂无交接服务'], ['清单编号', '创建于', '发货数量', '创建者', '关闭于']],
    ['shipments', ['Handover History', 'No handovers available']],
    ['returns', ['Manage fulfilled by partner returns', 'All', 'Completed', '1 - 0 of 0']],
    ['returns', ['顾客退货', '1 - 0，共 0 条记录']],
    [
      'finance',
      [
        '声明',
        '未找到任何语句',
        '我们找不到任何符合您选择的筛选条件的语句。',
        '期末净余额',
        '0.00 阿联酋迪拉姆',
      ],
      ['合同', '参考编号', '日期', '净收益', '费用', '其他', '总计'],
    ],
    ['finance', ['Statements', 'No statements found']],
  ])
    assert.equal(
      inspect(kind, labels, cols ? [{ cols, rows: [] }] : []).status,
      'empty',
      labels.join(' / '),
    )
  assert.equal(inspect('finance', ['声明', '期末净余额', '0.00 阿联酋迪拉姆']).status, 'unknown')
  assert.equal(inspect('orders', ['顾客退货', '1 - 0 of 0']).status, 'unknown')
})

test('inventory totals, handover manifest counts and statement totals map to the correct visible columns', () => {
  const inventory = {
    cols: ['产品', '尺寸', 'SKU', '条形码', '仓库', '可销售的', '不可销售', '总库存'],
    rows: [[privateColumn, privateColumn, 'N-123', privateColumn, privateColumn, '30', '7', '37']],
  }
  assert.deepEqual(inspect('inventory', ['我的库存'], [inventory]).rows, [{ sku: 'N-123', stock: 37 }])
  const handover = {
    cols: ['清单编号', '创建于', '发货数量', '创建者', '关闭于'],
    rows: [['MAN-123', '01 Nov 2026, 14:02', '4', privateColumn, '2026-11-02']],
  }
  const shipment = [{ shipment: 'MAN-123', date: '2026-11-01', qty: 4 }]
  assert.deepEqual(inspect('shipments', ['交接历史'], [handover]).rows, shipment)
  assert.deepEqual(
    inspect(
      'shipments',
      ['Handover'],
      [
        {
          cols: ['Manifest Number', 'Created At', 'Shipment Count', 'Created By', 'Closed At'],
          rows: handover.rows,
        },
      ],
    ).rows,
    shipment,
  )
  assert.deepEqual(
    inspect(
      'shipments',
      ['Handover'],
      [
        {
          cols: ['Shipment Number', 'Manifest Number', 'Created At', 'Shipment Count', 'Qty'],
          rows: [[privateColumn, 'MAN-123', 'Nov 1, 2026', '4', privateColumn]],
        },
      ],
    ).rows,
    shipment,
  )
  const statements = {
    cols: ['合同', '参考编号', '日期', '净收益', '费用', '其他', '总计'],
    rows: [[privateColumn, 'ST-450', '2026-02-13', '100', '3.5', '0', '96.50 阿联酋迪拉姆']],
  }
  assert.deepEqual(inspect('finance', ['声明'], [statements]).rows, [
    { reference: 'ST-450', date: '2026-02-13', amount: 96.5, currency: 'AED' },
  ])
})

test('shipment, return and finance rows use module-specific identifiers, dates and currency', () => {
  assert.deepEqual(
    inspect(
      'shipments',
      [],
      [
        {
          cols: ['Manifest Nr', 'Closed At', 'Quantity', 'Status', 'Recipient'],
          rows: [['M-01', '2026-08-16 13:03', '7', 'Closed', privateColumn]],
        },
      ],
    ),
    { status: 'ready', rows: [{ shipment: 'M-01', qty: 7, date: '2026-08-16', status: 'Closed' }] },
  )
  assert.deepEqual(
    inspect(
      'returns',
      ['Customer Returns'],
      [
        {
          cols: ['Return ID', 'Order No.', 'Return Status', 'Reason', 'Refund Amount'],
          rows: [['R-901', 'O-19', '已退款', privateColumn, '0 AED']],
        },
      ],
    ),
    {
      status: 'ready',
      rows: [{ reference: 'R-901', order: 'O-19', status: 'Refunded', amount: 0, currency: 'AED' }],
    },
  )
  assert.deepEqual(
    inspect(
      'finance',
      ['Statements'],
      [
        {
          cols: ['Statement No.', 'Statement Date', 'Net Amount', 'IBAN', 'Payment Status'],
          rows: [
            ['ST-21', '2026/7/3', '(AED 10.25)', privateColumn, 'Paid'],
            ['ST-22', '2026-07-13', '100', privateColumn, 'Paid'],
            ['ST-23', '2026-07-14', 'USD 199', privateColumn, 'Paid'],
            ['', '2026-02-30', 'SAR 300', privateColumn, 'Paid'],
          ],
        },
      ],
    ),
    {
      status: 'limited',
      rows: [{ reference: 'ST-21', date: '2026-07-03', amount: -10.25, currency: 'AED', status: 'Paid' }],
    },
  )
})

test('empty requires both a matching context and explicit no records, never a missing or unreadable table', () => {
  const empty = { status: 'empty', rows: [] }
  assert.deepEqual(inspect('returns', ['Customer Returns', 'Showing 0 - 0 of 0']), { ...empty, total: 0 })
  assert.deepEqual(inspect('orders', ['暂无订单'], [{ ...orders, rows: [] }]), empty)
  assert.deepEqual(
    inspect('orders', [], [{ ...orders, rows: [[{ text: 'No records found', colSpan: 8 }]] }]),
    empty,
  )
  for (const [kind, labels, tables] of [
    ['shipments', ['Customer Returns', 'Showing 0 - 0 of 0']],
    ['orders', ['No data']],
    ['orders', ['Orders', 'Pending orders', '0']],
    ['finance', ['Statements', 'Balance: AED 0']],
    ['orders', [], [{ ...orders, rows: [] }]],
    ['orders', ['No records found'], [{ ...orders, rows: [['O-9', 'invalid']] }]],
    ['inventory', ['Orders', 'No records found'], [orders]],
    ['inventory', ['My Inventory', 'No records found'], [orders]],
    ['orders', ['Orders', 'No results found', 'Showing 1-10 of 19']],
    ['constructor', ['No records found']],
  ])
    assert.deepEqual(inspect(kind, labels, tables), { status: 'unknown', rows: [] })
})

test('blocked, loading and ambiguous pages suppress stale valid rows', () => {
  for (const [status, labels, flags] of [
    ['loading', [], { loading: true }],
    ['loading', [], { busy: true }],
    ['loading', ['Loading...']],
    ['denied', ['Access denied']],
    ['denied', ['当前用户不属于任何卖家']],
    ['login', [], { login: true }],
    ['login', ['Session expired']],
    ['unavailable', ['No warehouses found']],
    ['scope', ['Select your operating country']],
  ])
    assert.deepEqual(inspect('orders', labels, [orders], flags), { status, rows: [] })
  assert.equal(inspect('orders', [], [orders, orders]).status, 'scope')
  assert.equal(
    inspect(
      'finance',
      ['Payments'],
      [
        {
          cols: ['Reference', 'Amount (SAR)'],
          rows: [['TX-12', 'AED 15']],
        },
      ],
    ).status,
    'scope',
  )
})

test('hidden elements, private values, free text, form controls and malformed rows never escape', () => {
  const sample = {
    cols: ['Order ID', 'Status', 'Qty', 'Buyer', 'Email'],
    rows: [
      ...[
        '123456789',
        '1234-5678-9012-3456',
        'x@example.com',
        'AE123456789012345678901',
        'A'.repeat(81),
        'N/A',
        'access_token_1',
        'Name Example',
        'https://example.com',
        { hidden: true },
        { faded: true },
        { input: true, private: true },
      ].map((id) => [id, 'New', '2', privateColumn, privateColumn]),
      ['ORDER-1', 'call 999555123', '1–3', privateColumn, privateColumn],
      ['ORDER-2', { inert: true, private: true }, '0', privateColumn, privateColumn],
      ['ORDER-3', { colSpan: 2 }, '3', privateColumn, privateColumn],
    ],
  }
  assert.deepEqual(
    inspect('orders', [{ text: 'Access denied', hidden: true }], [{ ...orders, hidden: true }, sample]),
    {
      status: 'limited',
      rows: [{ order: 'ORDER-1' }, { order: 'ORDER-2', qty: 0 }],
    },
  )
})

test('limits extraction to 100 validated rows without guessing a module total', () => {
  const table = {
    cols: ['Order #', 'Status'],
    rows: Array.from({ length: 120 }, (_, i) => ['ORD-' + i, 'Delivered']),
  }
  const result = inspect('orders', ['Orders'], [table])
  assert.equal(result.status, 'limited')
  assert.equal(result.rows.length, 100)
  assert.equal(result.rows.at(-1).order, 'ORD-99')
  assert.equal('total' in result, false)
})

test('handover and FBN do not relabel AWB or saleable quantity as a manifest or total', () => {
  assert.equal(
    inspect('shipments', ['Handover'], [{ cols: ['AWB', 'Quantity'], rows: [['AWB-1', '3']] }]).status,
    'unknown',
  )
  assert.equal(
    inspect('inventory', ['My Inventory'], [{ cols: ['SKU', 'Available Stock'], rows: [['DEMO-1', '3']] }])
      .status,
    'unknown',
  )
})
