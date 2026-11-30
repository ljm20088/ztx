import { expect, test } from '@playwright/test'

test('元数据驱动列表可分页并打开动态单据表单', async ({ page }, testInfo) => {
  let documentCreated = false
  // Given 用户已登录，系统存在已校验的采购订单元数据
  const definition = {
    doctype: 'PurchaseOrder',
    scope: 'TENANT' as const,
    table: { schema: 'pur', name: 'purchase_order' },
    fields: [
      { name: 'supplier_name', label: '供应商', type: 'string', required: true },
      { name: 'order_date', label: '订单日期', type: 'date', required: true },
      { name: 'start_time', label: '开始时间', type: 'time', required: true },
      { name: 'payload', label: '附件内容', type: 'json', loadOnDemand: true },
      { name: 'lines', label: '订单明细', type: 'table', childFields: [
        { name: 'item_code', label: '物料编码', type: 'string', required: true },
        { name: 'quantity', label: '数量', type: 'decimal', required: true },
      ] },
    ],
    form: { fields: ['supplier_name', 'order_date', 'start_time', 'payload', 'lines'] },
    list: { columns: ['supplier_name', 'order_date'], filters: ['supplier_name'], sort: ['order_date'], search: ['supplier_name'] },
    permissions: { read: ['TENANT_ADMIN'], create: ['TENANT_ADMIN'], update: ['TENANT_ADMIN'], submit: ['TENANT_ADMIN'] },
  }
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000001', username: 'admin', role: 'TENANT_ADMIN' }),
  }))
  await page.route('**/api/v1/tenant/runtime/doctypes/PurchaseOrder', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ doctype: 'PurchaseOrder', definition }),
  }))
  await page.route('**/api/v1/tenant/query/PurchaseOrder', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      // 视觉截图必须使用与 pageSize=20 一致的真实首屏行数，不能只返回 1 行却声称共有 21 条。
      items: Array.from({ length: 20 }, (_, index) => ({
        id: index === 0 ? '00000000-0000-0000-0000-000000000099' : `00000000-0000-0000-0000-${String(index + 100).padStart(12, '0')}`,
        supplier_name: index === 0 ? '华东轴承' : `华东轴承 ${index + 1}`,
        order_date: `2026-11-${String(27 - (index % 20)).padStart(2, '0')}`,
      })),
      total: documentCreated ? 22 : 21, page: 1, pageSize: 20,
    }),
  }))
  await page.route('**/api/v1/tenant/documents/PurchaseOrder', route => {
    documentCreated = true
    return route.fulfill({
      status: 201, contentType: 'application/json',
      body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000099', version: 1, supplier_name: '华东轴承', order_date: '2026-11-27', start_time: '08:30:00', lines: [], docstatus: 0 }),
    })
  })
  await page.route('**/api/v1/tenant/documents/PurchaseOrder/00000000-0000-0000-0000-000000000099/fields/payload', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ field: 'payload', value: { content: 'large-document-body' } }),
  }))
  await page.route('**/api/v1/tenant/documents/PurchaseOrder/00000000-0000-0000-0000-000000000099', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000099', version: 1, supplier_name: '华东轴承', order_date: '2026-11-27', lines: [], docstatus: 0 }),
  }))
  await page.route('**/api/v1/tenant/documents/PurchaseOrder/00000000-0000-0000-0000-000000000099/actions/submit', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: '00000000-0000-0000-0000-000000000099', version: 2, supplier_name: '华东轴承', order_date: '2026-11-27', lines: [], docstatus: 1 }),
  }))

  // When 用户打开元数据列表并创建采购订单
  await page.goto('/developer/lists/PurchaseOrder')
  await expect(page.getByRole('cell', { name: '华东轴承', exact: true })).toBeVisible()
  await expect(page.getByText('共 21 条')).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(21) // 表头 + 当前页 20 条记录
  const toolbarActions = await page.locator('header .ml-auto button[aria-label]').evaluateAll(buttons =>
    buttons.map(button => button.getAttribute('aria-label')),
  )
  expect(toolbarActions).toEqual(['筛选', '排序', '新建', '导出当前页', '更多'])
  await expect(page.getByRole('cell', { name: '华东轴承 20', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '导出当前页' })).toBeEnabled()
  const pageExport = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出当前页' }).click()
  expect((await pageExport).suggestedFilename()).toBe('PurchaseOrder-page.csv')
  await page.getByRole('checkbox', { name: '选择第 1 行' }).check()
  await expect(page.getByRole('button', { name: '批量导出 (1)' })).toBeVisible()
  const selectedExport = page.waitForEvent('download')
  await page.getByRole('button', { name: '批量导出 (1)' }).click()
  expect((await selectedExport).suggestedFilename()).toBe('PurchaseOrder-selected.csv')
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: 'artifacts/frontend-visual-captures/metadata-list-desktop.png', fullPage: true })

  // Given 用户调整排序并切换到第二页，When 打开记录再返回，Then 排序和分页状态保持。
  await page.getByRole('button', { name: '排序' }).click()
  await page.getByLabel('顺序').selectOption('desc')
  await page.getByRole('button', { name: '应用排序' }).click()
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByText(/第 2 页/)).toBeVisible()

  // When 用户双击列表记录或用键盘 Enter 激活行，Then 打开独立编辑表单 Tab。
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: '华东轴承', exact: true }) }).dblclick()
  await expect(page.getByLabel('供应商')).toHaveValue('华东轴承')
  // 桌面表单采用四列信息布局，窄屏由表单网格自动收敛为单列。
  const formGrid = page.locator('section').filter({ has: page.getByRole('heading', { name: '基本信息' }) }).locator('.grid.grid-cols-4').first()
  if ((page.viewportSize()?.width ?? 1280) > 760) {
    const columnCount = await formGrid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
    expect(columnCount).toBe(4)
  }
  // 桌面表单字段标签与输入控件左右排列；窄屏由组件自动切换为上下排列。
  const supplierLabel = await page.getByText('供应商', { exact: true }).first().boundingBox()
  const supplierInput = await page.getByLabel('供应商').boundingBox()
  expect(supplierLabel).not.toBeNull()
  expect(supplierInput).not.toBeNull()
  if ((page.viewportSize()?.width ?? 1280) > 760) {
    expect(Math.abs((supplierLabel!.y + supplierLabel!.height / 2) - (supplierInput!.y + supplierInput!.height / 2))).toBeLessThan(8)
    expect(supplierLabel!.x + supplierLabel!.width).toBeLessThanOrEqual(supplierInput!.x + 1)
  } else {
    expect(supplierLabel!.y + supplierLabel!.height).toBeLessThanOrEqual(supplierInput!.y + 1)
  }
  // Given 表单响应未携带延迟字段，When 用户显式请求加载，Then 只读取该字段且不会被误判为未保存修改。
  await expect(page.getByRole('button', { name: '按需加载' })).toBeVisible()
  await page.getByRole('button', { name: '按需加载' }).click()
  await expect(page.locator('#doc-payload')).toHaveValue(/large-document-body/)
  await expect(page.getByLabel('未保存修改')).toHaveCount(0)
  const workspaceTabs = page.getByRole('navigation', { name: '工作区标签' })
  // 移动端标签栏可能已滚动到当前表单 Tab，先滚回起点以便真实点击列表 Tab。
  await workspaceTabs.evaluate(element => { element.scrollLeft = 0 })
  await workspaceTabs.locator('button.workspace-tab').filter({ hasText: '元数据列表' }).click()
  await expect(page.getByText('共 21 条')).toBeVisible()
  await expect(page.getByText(/第 2 页/)).toBeVisible()
  await expect(page.getByLabel('顺序')).toHaveValue('desc')

  await expect(page.getByPlaceholder('搜索列表字段')).toBeVisible()
  await expect(page.getByText('PurchaseOrder', { exact: true })).toHaveCount(0)
  await page.getByPlaceholder('搜索列表字段').fill('华东轴承')
  await page.getByPlaceholder('搜索列表字段').press('Enter')
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await expect(page.getByRole('heading', { name: '基本信息' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'PurchaseOrder' })).toHaveCount(0)
  await page.getByLabel('供应商').fill('华东轴承')
  await page.getByLabel('订单日期').fill('2026-11-27')
  await page.getByLabel('开始时间').fill('08:30')
  await page.getByRole('button', { name: '添加明细' }).click()
  await page.locator('tbody input').nth(0).fill('BRG-001')
  await page.locator('tbody input').nth(1).fill('2.5')
  if (testInfo.project.name === 'chromium') await page.screenshot({ path: 'artifacts/frontend-visual-captures/document-form-desktop.png', fullPage: true })
  const formTabs = page.getByRole('navigation', { name: '工作区标签' })
  const documentTabLabels = await formTabs.locator('button.workspace-tab').filter({ hasText: '元数据单据' }).locator('span').first().allTextContents()
  expect(new Set(documentTabLabels).size).toBe(documentTabLabels.length)
  const formTabCountBeforeSave = await formTabs.locator('button.workspace-tab').filter({ hasText: '元数据单据' }).count()
  // 保存前列表 Tab 必须仍然存在，且临时新建单据 Tab 与已有记录 Tab 同时存在。
  await expect(formTabs.locator('button.workspace-tab').filter({ hasText: '元数据列表' })).toHaveCount(1)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  // 本测试创建接口返回了已打开记录的同一 ID；临时新建 Tab 应合并到已有记录 Tab，而不是保留重复项。
  await expect(formTabs.locator('button.workspace-tab').filter({ hasText: '元数据单据' })).toHaveCount(formTabCountBeforeSave - 1)
  // 合并操作只能移除临时单据 Tab，不能误删列表 Tab。
  await expect(formTabs.locator('button.workspace-tab').filter({ hasText: '元数据列表' })).toHaveCount(1)

  // Then 单据保存成功，且可以执行提交生命周期动作
  await expect(page.getByText('单据已保存')).toBeVisible()
  await page.getByRole('button', { name: '提交' }).click()
  await expect(page.getByText('单据已提交')).toBeVisible()

  // And 从工作区标签返回列表时，筛选面板与搜索条件仍保留
  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  await tabs.locator('button.workspace-tab').filter({ has: page.locator('span[title="元数据列表"]') }).click()
  await expect(page.getByPlaceholder('搜索列表字段')).toHaveValue('华东轴承')
  await expect(page.getByText('共 22 条')).toBeVisible()
})

test('无 DocType 读取权限时列表展示服务端拒绝结果且不泄露数据', async ({ page }) => {
  // Given 当前业务用户没有该 DocType 的读取权限
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: 'tenant-user-2', username: 'operator', role: 'TENANT_USER' }),
  }))
  await page.route('**/api/v1/tenant/runtime/doctypes/RestrictedRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      doctype: 'RestrictedRecord',
      definition: {
        doctype: 'RestrictedRecord',
        fields: [{ name: 'secret', label: '机密字段', type: 'string', readRoles: ['TENANT_ADMIN'] }],
        list: { columns: ['secret'], filters: [], sort: [], search: [] },
      },
    }),
  }))
  await page.route('**/api/v1/tenant/query/RestrictedRecord', route => route.fulfill({
    status: 403, contentType: 'application/json',
    body: JSON.stringify({ error: { message: '当前用户没有可读取的列表字段' } }),
  }))

  // When 用户打开受限列表，Then 前端呈现服务端拒绝结果且不渲染受保护字段数据。
  await page.goto('/developer/lists/RestrictedRecord')
  await expect(page.getByRole('alert')).toContainText('当前用户没有可读取的列表字段')
  await expect(page.getByText('SENSITIVE-VALUE')).toHaveCount(0)
})

test('切回列表后迟到的表单元数据响应不能改写列表 Tab 标题', async ({ page }) => {
  // Given 用户已登录，列表元数据立即返回，但新建表单的元数据请求被人为延迟。
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: 'tenant-admin', username: 'admin', role: 'TENANT_ADMIN' }),
  }))
  let metadataCalls = 0
  let releaseFormMetadata!: () => void
  let signalFormMetadataStarted!: () => void
  let signalFormMetadataFinished!: () => void
  const formMetadataGate = new Promise<void>(resolve => { releaseFormMetadata = resolve })
  const formMetadataStarted = new Promise<void>(resolve => { signalFormMetadataStarted = resolve })
  const formMetadataFinished = new Promise<void>(resolve => { signalFormMetadataFinished = resolve })
  const definition = {
    doctype: 'DelayedRecord',
    scope: 'TENANT' as const,
    table: { schema: 'test', name: 'delayed_record' },
    fields: [{ name: 'title', label: '标题', type: 'string' }],
    list: { columns: ['title'], filters: [], sort: [], search: ['title'] },
    permissions: { read: ['TENANT_ADMIN'], create: ['TENANT_ADMIN'] },
  }
  await page.route('**/api/v1/tenant/runtime/doctypes/DelayedRecord', async route => {
    metadataCalls += 1
    const isDelayedFormRequest = metadataCalls === 2
    if (isDelayedFormRequest) {
      signalFormMetadataStarted()
      await formMetadataGate
    }
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ doctype: 'DelayedRecord', definition }),
    })
    if (isDelayedFormRequest) signalFormMetadataFinished()
  })
  await page.route('**/api/v1/tenant/query/DelayedRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20 }),
  }))

  // When 用户先打开列表，再打开新建表单，Then 表单元数据请求处于等待状态。
  await page.goto('/developer/lists/DelayedRecord')
  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  const listTab = tabs.locator('button.workspace-tab').filter({ has: page.locator('span[title="元数据列表"]') })
  await expect(listTab).toHaveCount(1)
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await formMetadataStarted

  // When 用户在请求返回前切回列表，Then 迟到的表单响应不得修改列表 Tab 标题。
  await listTab.click()
  await expect(page.getByPlaceholder('搜索列表字段')).toBeVisible()
  releaseFormMetadata()
  await formMetadataFinished
  await expect(listTab).toContainText('元数据列表')
  await expect(listTab).not.toContainText('元数据单据')
})


test('延迟字段响应不能覆盖切换后的另一张单据', async ({ page }) => {
  const firstId = '00000000-0000-0000-0000-000000000101'
  const secondId = '00000000-0000-0000-0000-000000000102'
  const definition = {
    doctype: 'DeferredRecord',
    scope: 'TENANT' as const,
    table: { schema: 'test', name: 'deferred_record' },
    fields: [
      { name: 'title', label: '标题', type: 'string' },
      { name: 'payload', label: '附件内容', type: 'json', loadOnDemand: true },
    ],
    list: { columns: ['title'], filters: [], sort: [], search: ['title'] },
    form: { fields: ['title', 'payload'] },
    permissions: { read: ['TENANT_ADMIN'], create: ['TENANT_ADMIN'], update: ['TENANT_ADMIN'] },
  }
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: 'tenant-admin', username: 'admin', role: 'TENANT_ADMIN' }),
  }))
  await page.route('**/api/v1/tenant/runtime/doctypes/DeferredRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ doctype: 'DeferredRecord', definition }),
  }))
  await page.route('**/api/v1/tenant/query/DeferredRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      items: [
        { id: firstId, title: '第一张单据' },
        { id: secondId, title: '第二张单据' },
      ],
      total: 2, page: 1, pageSize: 20,
    }),
  }))
  const firstDocument = { id: firstId, version: 1, title: '第一张单据', docstatus: 0 }
  const secondDocument = { id: secondId, version: 1, title: '第二张单据', docstatus: 0 }
  let releaseDeferredField!: () => void
  let signalDeferredFieldStarted!: () => void
  const deferredFieldGate = new Promise<void>(resolve => { releaseDeferredField = resolve })
  const deferredFieldStarted = new Promise<void>(resolve => { signalDeferredFieldStarted = resolve })
  let releaseSecondDocument!: () => void
  let signalSecondDocumentStarted!: () => void
  const secondDocumentGate = new Promise<void>(resolve => { releaseSecondDocument = resolve })
  const secondDocumentStarted = new Promise<void>(resolve => { signalSecondDocumentStarted = resolve })
  await page.route(`**/api/v1/tenant/documents/DeferredRecord/${firstId}/fields/payload`, async route => {
    signalDeferredFieldStarted()
    await deferredFieldGate
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ field: 'payload', value: { content: 'FIRST-DOCUMENT-SECRET' } }),
    })
  })
  await page.route(`**/api/v1/tenant/documents/DeferredRecord/${firstId}`, route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(firstDocument),
  }))
  await page.route(`**/api/v1/tenant/documents/DeferredRecord/${secondId}`, async route => {
    signalSecondDocumentStarted()
    await secondDocumentGate
    await route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify(secondDocument),
    })
  })

  await page.goto('/developer/lists/DeferredRecord')
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: '第一张单据', exact: true }) }).dblclick()
  await expect(page.getByLabel('标题')).toHaveValue('第一张单据')
  await page.getByRole('button', { name: '按需加载' }).click()
  await deferredFieldStarted

  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  await tabs.locator('button.workspace-tab').filter({ has: page.locator('span[title="元数据列表"]') }).click()
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: '第二张单据', exact: true }) }).dblclick()
  await secondDocumentStarted
  await expect(page.getByLabel('标题')).toBeDisabled()

  // 第二张单据仍在加载时释放旧请求，旧请求的 finally 不得提前清除新页面 busy 状态。
  const deferredResponse = page.waitForResponse(response => response.url().includes(`/documents/DeferredRecord/${firstId}/fields/payload`))
  releaseDeferredField()
  await deferredResponse
  await expect(page.getByLabel('标题')).toBeDisabled()

  releaseSecondDocument()
  await expect(page.getByLabel('标题')).toHaveValue('第二张单据')
  await expect(page.locator('#doc-payload')).toHaveCount(0)
  await expect(page.getByLabel('标题')).toBeEnabled()
  await expect(tabs.locator('button.workspace-tab').filter({ has: page.locator('span[title="元数据列表"]') })).toContainText('元数据列表')
})

test('旧单据保存响应不能覆盖切换后的单据或清除新页面加载状态', async ({ page }) => {
  const firstId = '00000000-0000-0000-0000-000000000201'
  const secondId = '00000000-0000-0000-0000-000000000202'
  const definition = {
    doctype: 'SaveRaceRecord',
    scope: 'TENANT' as const,
    table: { schema: 'test', name: 'save_race_record' },
    fields: [{ name: 'title', label: '标题', type: 'string' }],
    list: { columns: ['title'], filters: [], sort: [], search: ['title'] },
    form: { fields: ['title'] },
    permissions: { read: ['TENANT_ADMIN'], create: ['TENANT_ADMIN'], update: ['TENANT_ADMIN'] },
  }
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: 'tenant-admin', username: 'admin', role: 'TENANT_ADMIN' }),
  }))
  await page.route('**/api/v1/tenant/runtime/doctypes/SaveRaceRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ doctype: 'SaveRaceRecord', definition }),
  }))
  await page.route('**/api/v1/tenant/query/SaveRaceRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      items: [
        { id: firstId, title: '第一张单据' },
        { id: secondId, title: '第二张单据' },
      ],
      total: 2, page: 1, pageSize: 20,
    }),
  }))
  await page.route(`**/api/v1/tenant/documents/SaveRaceRecord/${firstId}`, route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: firstId, version: 1, title: '第一张单据', docstatus: 0 }),
  }))
  let releaseSave!: () => void
  let signalSaveStarted!: () => void
  const saveGate = new Promise<void>(resolve => { releaseSave = resolve })
  const saveStarted = new Promise<void>(resolve => { signalSaveStarted = resolve })
  await page.route(`**/api/v1/tenant/documents/SaveRaceRecord/${firstId}`, async route => {
    if (route.request().method() !== 'PUT') return route.fallback()
    signalSaveStarted()
    await saveGate
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ id: firstId, version: 2, title: '迟到的旧单据保存结果', docstatus: 0 }),
    })
  })
  let releaseSecondDocument!: () => void
  let signalSecondDocumentStarted!: () => void
  const secondDocumentGate = new Promise<void>(resolve => { releaseSecondDocument = resolve })
  const secondDocumentStarted = new Promise<void>(resolve => { signalSecondDocumentStarted = resolve })
  await page.route(`**/api/v1/tenant/documents/SaveRaceRecord/${secondId}`, async route => {
    signalSecondDocumentStarted()
    await secondDocumentGate
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ id: secondId, version: 1, title: '第二张单据', docstatus: 0 }),
    })
  })

  await page.goto('/developer/lists/SaveRaceRecord')
  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: '第一张单据', exact: true }) }).dblclick()
  const title = page.getByLabel('标题')
  await expect(title).toHaveValue('第一张单据')
  await title.fill('用户编辑中的第一张单据')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await saveStarted

  // 保存请求尚未返回时尝试切换，导航守卫必须阻止离开；请求本身不会被前端导航取消。
  page.once('dialog', dialog => dialog.accept())
  await tabs.locator('button.workspace-tab').filter({ has: page.locator('span[title="元数据列表"]') }).click()
  await expect(page.getByLabel('标题')).toHaveValue('用户编辑中的第一张单据')

  const saveResponse = page.waitForResponse(response =>
    response.url().includes(`/documents/SaveRaceRecord/${firstId}`) && response.request().method() === 'PUT',
  )
  releaseSave()
  await saveResponse
  await expect(page.getByLabel('标题')).toHaveValue('迟到的旧单据保存结果')

  // 服务端确认保存完成后，才允许切换到第二张单据。
  await tabs.locator('button.workspace-tab').filter({ has: page.locator('span[title="元数据列表"]') }).click()
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: '第二张单据', exact: true }) }).dblclick()
  await secondDocumentStarted
  await expect(page.getByLabel('标题')).toBeDisabled()
  releaseSecondDocument()
  await expect(page.getByLabel('标题')).toHaveValue('第二张单据')
  await expect(page.getByLabel('标题')).toBeEnabled()
})

test('较早的列表查询响应不能覆盖后发出的筛选结果', async ({ page }) => {
  const definition = {
    doctype: 'ListRaceRecord',
    scope: 'TENANT' as const,
    table: { schema: 'test', name: 'list_race_record' },
    fields: [{ name: 'title', label: '标题', type: 'string' }],
    list: { columns: ['title'], filters: [], sort: [], search: ['title'] },
    permissions: { read: ['TENANT_ADMIN'] },
  }
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: 'tenant-admin', username: 'admin', role: 'TENANT_ADMIN' }),
  }))
  await page.route('**/api/v1/tenant/runtime/doctypes/ListRaceRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ doctype: 'ListRaceRecord', definition }),
  }))
  let releaseOlderQuery!: () => void
  let signalOlderQueryStarted!: () => void
  const olderQueryGate = new Promise<void>(resolve => { releaseOlderQuery = resolve })
  const olderQueryStarted = new Promise<void>(resolve => { signalOlderQueryStarted = resolve })
  await page.route('**/api/v1/tenant/query/ListRaceRecord', async route => {
    const search = route.request().postDataJSON()?.search
    if (search === '较早条件') {
      signalOlderQueryStarted()
      await olderQueryGate
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ items: [{ id: 'old', title: '较早结果' }], total: 1 }),
      })
    }
    if (search === '最新条件') {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ items: [{ id: 'new', title: '最新结果' }], total: 1 }),
      })
    }
    return route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ items: [{ id: 'initial', title: '初始结果' }], total: 1 }),
    })
  })

  await page.goto('/developer/lists/ListRaceRecord')
  await expect(page.getByRole('cell', { name: '初始结果' })).toBeVisible()
  const search = page.getByPlaceholder('搜索列表字段')
  await search.fill('较早条件')
  await search.press('Enter')
  await olderQueryStarted
  await search.fill('最新条件')
  await search.press('Enter')
  await expect(page.getByRole('cell', { name: '最新结果' })).toBeVisible()

  // 较早请求最后返回，也不能把最新筛选结果替换回旧结果。
  const olderResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/tenant/query/ListRaceRecord') &&
    response.request().postDataJSON()?.search === '较早条件',
  )
  releaseOlderQuery()
  await olderResponse
  await expect(page.getByRole('cell', { name: '最新结果' })).toBeVisible()
  await expect(page.getByRole('cell', { name: '较早结果' })).toHaveCount(0)
})


test('切换同一表单组件中的另一张单据时保护未保存修改', async ({ page }) => {
  const firstId = '10000000-0000-0000-0000-000000000301'
  const secondId = '20000000-0000-0000-0000-000000000302'
  const definition = {
    doctype: 'RouteGuardRecord',
    scope: 'TENANT' as const,
    table: { schema: 'test', name: 'route_guard_record' },
    fields: [{ name: 'title', label: '标题', type: 'string' }],
    list: { columns: ['title'], filters: [], sort: [], search: ['title'] },
    form: { fields: ['title'] },
    permissions: { read: ['TENANT_ADMIN'], create: ['TENANT_ADMIN'], update: ['TENANT_ADMIN'] },
  }
  await page.route('**/api/v1/tenant/auth/me', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ id: 'tenant-admin', username: 'admin', role: 'TENANT_ADMIN' }),
  }))
  await page.route('**/api/v1/tenant/runtime/doctypes/RouteGuardRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ doctype: 'RouteGuardRecord', definition }),
  }))
  await page.route('**/api/v1/tenant/query/RouteGuardRecord', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      items: [{ id: firstId, title: '第一张单据' }, { id: secondId, title: '第二张单据' }],
      total: 2, page: 1, pageSize: 20,
    }),
  }))
  for (const [id, title] of [[firstId, '第一张单据'], [secondId, '第二张单据']] as const) {
    await page.route(`**/api/v1/tenant/documents/RouteGuardRecord/${id}`, route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ id, version: 1, title, docstatus: 0 }),
    }))
  }

  await page.goto('/developer/lists/RouteGuardRecord')
  const tabs = page.getByRole('navigation', { name: '工作区标签' })
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: '第一张单据', exact: true }) }).dblclick()
  const firstTab = tabs.locator('button.workspace-tab').filter({ has: page.locator(`span[title="元数据单据 · RouteGuardRecord · ${firstId.slice(0, 8)}"]`) })
  await expect(page.getByLabel('标题')).toHaveValue('第一张单据')
  await tabs.locator('button.workspace-tab').filter({ has: page.locator('span[title="元数据列表"]') }).click()
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: '第二张单据', exact: true }) }).dblclick()
  const secondTab = tabs.locator('button.workspace-tab').filter({ has: page.locator(`span[title="元数据单据 · RouteGuardRecord · ${secondId.slice(0, 8)}"]`) })
  await expect(page.getByLabel('标题')).toHaveValue('第二张单据')

  // 直接在两个单据 Tab 间切换会复用同一个 Vue 组件，必须由 onBeforeRouteUpdate 保护。
  await firstTab.click()
  await page.getByLabel('标题').fill('尚未保存的修改')
  page.once('dialog', dialog => dialog.dismiss())
  await secondTab.click()
  await expect(page.getByLabel('标题')).toHaveValue('尚未保存的修改')
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(1)

  page.once('dialog', dialog => dialog.accept())
  const secondDocumentResponse = page.waitForResponse(response =>
    response.url().endsWith('/' + secondId) && response.status() === 200,
  )
  await secondTab.click()
  await secondDocumentResponse
  await expect(page).toHaveURL(new RegExp(secondId))
  await expect(page.getByLabel('标题')).toHaveValue('第二张单据')
  await expect(tabs.getByLabel('未保存修改')).toHaveCount(0)
})
