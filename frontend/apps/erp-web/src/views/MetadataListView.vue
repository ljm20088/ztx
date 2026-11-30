<script setup lang="ts">
import { computed, onActivated, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ZButton, ZDataGrid, ZIconButton } from '@ztx/ui'
import { ArrowUpDown, Download, Filter, MoreHorizontal, Plus, RefreshCw } from 'lucide-vue-next'
import { requestJson, formatApiError } from '../api'

type Field = { name: string; label?: string; type: string }
type Definition = { doctype: string; fields: Field[]; list?: { columns?: string[]; filters?: Array<string | { field: string }>; sort?: Array<string | { field: string }>; search?: string[] } }
type Row = Record<string, unknown> & { id?: string }
const route = useRoute()
const router = useRouter()
const definition = ref<Definition | null>(null)
const rows = ref<Row[]>([])
const page = ref(1)
const pageSize = 20
const total = ref(0)
const search = ref('')
const filterField = ref('')
const filterValue = ref('')
const sortField = ref('')
const sortDirection = ref<'asc' | 'desc'>('asc')
const busy = ref(false)
const error = ref('')
const selectedCount = ref(0)
const selectedRows = ref<Row[]>([])
let loadGeneration = 0
const filtersOpen = ref(false)
const sortOpen = ref(false)
const moreOpen = ref(false)
const doctype = computed(() => String(route.params.doctype ?? ''))

const visibleFields = computed(() => {
  const fields = definition.value?.fields ?? []
  const names = definition.value?.list?.columns
  return names?.length ? fields.filter(field => names.includes(field.name)) : fields
})
const columns = computed(() => visibleFields.value.map(field => ({
  accessorKey: field.name,
  header: field.label || field.name,
})))

async function request<T>(path: string, method = 'GET', payload?: unknown): Promise<T> {
  const response = await fetch(path, {
    method, credentials: 'include',
    headers: payload ? { 'content-type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  })
  let data: any
  try { data = await response.json() } catch { data = null }
  if (!response.ok) {
    const detail = data?.error ?? data
    const message = detail?.userMessage ?? detail?.message ??
      (response.status === 503 ? '服务暂时不可用，请检查后端和数据库连接后重试' : '请求失败（HTTP ' + response.status + '）')
    const trace = detail?.traceId ? '（错误编号：' + detail.traceId + '）' : ''
    throw new Error(message + trace)
  }
  return data as T
}

async function load() {
  const generation = ++loadGeneration
  const requestedDoctype = doctype.value
  const requestedPage = page.value
  const requestedSearch = search.value
  const requestedFilterField = filterField.value
  const requestedFilterValue = filterValue.value
  const requestedSortField = sortField.value
  const requestedSortDirection = sortDirection.value
  if (!requestedDoctype) return
  const isCurrentRequest = () => generation === loadGeneration && doctype.value === requestedDoctype
  busy.value = true
  error.value = ''
  try {
    const meta = await request<{ definition: Definition }>(
      '/api/v1/tenant/runtime/doctypes/' + encodeURIComponent(requestedDoctype),
    )
    if (!isCurrentRequest()) return
    definition.value = meta.definition
    const allowedSort = definition.value.list?.sort ?? []
    const effectiveSortField = requestedSortField ||
      (typeof allowedSort[0] === 'string' ? allowedSort[0] : '')
    if (!requestedSortField && effectiveSortField) sortField.value = effectiveSortField
    const filter: Record<string, unknown> | undefined = requestedFilterField && requestedFilterValue
      ? { field: requestedFilterField, operator: 'contains', value: requestedFilterValue }
      : undefined
    const result = await request<{ items: Row[]; total: number }>(
      '/api/v1/tenant/query/' + encodeURIComponent(requestedDoctype),
      'POST',
      {
        page: requestedPage,
        pageSize,
        search: requestedSearch || undefined,
        filter,
        sort: effectiveSortField ? [{ field: effectiveSortField, direction: requestedSortDirection }] : [],
      },
    )
    if (!isCurrentRequest()) return
    rows.value = result.items
    total.value = result.total
  } catch (cause) {
    if (isCurrentRequest()) error.value = formatApiError(cause)
  } finally {
    if (isCurrentRequest()) busy.value = false
  }
}

function searchNow() {
  page.value = 1
  void load()
}
function previousPage() {
  if (page.value > 1) { page.value--; void load() }
}
function nextPage() {
  if (page.value * pageSize < total.value) { page.value++; void load() }
}
function openDocument(row: Row) {
  if (!row.id) return
  void router.push('/developer/documents/' + encodeURIComponent(doctype.value) + '/' + encodeURIComponent(row.id))
}

function exportRows(source: Row[], scope: 'selected' | 'page') {
  if (!source.length) return
  const fields = visibleFields.value
  const escapeCell = (value: unknown) => {
    let cell = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    if (/^[=+@\-\t\r]/.test(cell)) cell = "'" + cell
    return '"' + cell.replace(/"/g, '""') + '"'
  }
  const lines = [
    fields.map(field => escapeCell(field.label || field.name)).join(','),
    ...source.map(row => fields.map(field => escapeCell(row[field.name])).join(',')),
  ]
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = doctype.value + '-' + scope + '.csv'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}
watch(doctype, () => { page.value = 1; void load() })
// Given 列表 Tab 从表单重新激活，When 页面恢复，Then 保留本地筛选/排序/分页状态并刷新最新查询结果。
onActivated(() => { void load() })
</script>

<template>
  <section class="mx-auto flex w-full max-w-[1440px] flex-col gap-3 text-ztx-text">
    <header class="flex flex-wrap items-center gap-2">
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <label class="min-w-48 max-w-72 flex-1">
          <span class="sr-only">搜索列表</span>
          <input v-model="search" class="h-8 w-full rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 text-ztx-body text-ztx-text"
            placeholder="搜索列表字段" aria-label="搜索列表字段" @keyup.enter="searchNow">
        </label>
        <span v-if="search" class="rounded-ztx-sm bg-ztx-surface-raised px-2 py-1 text-ztx-caption text-ztx-muted">搜索：{{ search }}</span>
        <span v-if="filterField && filterValue" class="rounded-ztx-sm bg-ztx-surface-raised px-2 py-1 text-ztx-caption text-ztx-muted">{{ filterField }}：{{ filterValue }}</span>
      </div>
      <div class="ml-auto flex flex-wrap items-center justify-end gap-1">
        <ZIconButton label="筛选" :disabled="busy" :expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
          <Filter :size="16" />
        </ZIconButton>
        <ZIconButton label="排序" :disabled="busy" :expanded="sortOpen" @click="sortOpen = !sortOpen">
          <ArrowUpDown :size="16" />
        </ZIconButton>
        <ZIconButton label="新建" button-class="bg-ztx-primary text-white hover:bg-ztx-primary-hover hover:text-white"
          @click="router.push('/developer/documents/' + encodeURIComponent(doctype))">
          <Plus :size="17" />
        </ZIconButton>
        <ZIconButton v-if="selectedRows.length" :label="'批量导出 (' + selectedRows.length + ')'" :disabled="busy" @click="exportRows(selectedRows, 'selected')">
          <Download :size="16" />
        </ZIconButton>
        <ZIconButton label="导出当前页" :disabled="busy || !rows.length" @click="exportRows(rows, 'page')">
          <Download :size="16" />
        </ZIconButton>
        <div class="relative">
          <ZIconButton label="更多" :disabled="busy" has-popup="menu" :expanded="moreOpen" @click="moreOpen = !moreOpen">
            <MoreHorizontal :size="17" />
          </ZIconButton>
          <div v-if="moreOpen" class="absolute right-0 top-full z-20 mt-1 min-w-32 rounded-ztx-md border border-ztx-border bg-ztx-surface p-1 shadow-lg" role="menu" aria-label="列表更多操作">
            <ZButton class="w-full justify-start" variant="ghost" size="sm" role="menuitem" @click="moreOpen = false; load()">
              <RefreshCw :size="14" /> 刷新列表
            </ZButton>
          </div>
        </div>
      </div>
    </header>

    <p v-if="error" class="rounded-ztx-sm border border-ztx-danger/30 bg-ztx-danger/5 px-3 py-2 text-ztx-caption text-ztx-danger" role="alert">{{ error }}</p>

    <div v-if="filtersOpen" class="flex flex-wrap items-end gap-2 rounded-ztx-md border border-ztx-border bg-ztx-surface p-3">
      <label class="min-w-36 text-ztx-caption text-ztx-muted">
        筛选字段
        <select v-model="filterField" class="mt-1 w-full rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 py-2 text-ztx-body text-ztx-text">
          <option value="">不筛选</option>
          <option v-for="field in definition?.list?.filters ?? []" :key="typeof field === 'string' ? field : field.field" :value="typeof field === 'string' ? field : field.field">
            {{ typeof field === 'string' ? field : field.field }}
          </option>
        </select>
      </label>
      <label class="min-w-36 text-ztx-caption text-ztx-muted">
        筛选值
        <input v-model="filterValue" class="mt-1 w-full rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 py-2 text-ztx-body text-ztx-text" @keyup.enter="searchNow">
      </label>
      <ZButton size="sm" :disabled="busy" @click="searchNow">应用筛选</ZButton>
    </div>

    <div v-if="sortOpen" class="flex flex-wrap items-end gap-2 rounded-ztx-md border border-ztx-border bg-ztx-surface p-3">
      <label class="min-w-36 text-ztx-caption text-ztx-muted">
        排序字段
        <select v-model="sortField" class="mt-1 w-full rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 py-2 text-ztx-body text-ztx-text">
          <option value="">默认</option>
          <option v-for="field in definition?.list?.sort ?? []" :key="typeof field === 'string' ? field : field.field" :value="typeof field === 'string' ? field : field.field">
            {{ typeof field === 'string' ? field : field.field }}
          </option>
        </select>
      </label>
      <label class="text-ztx-caption text-ztx-muted">
        顺序
        <select v-model="sortDirection" class="mt-1 rounded-ztx-sm border border-ztx-border bg-ztx-surface px-2.5 py-2 text-ztx-body text-ztx-text">
          <option value="asc">升序</option><option value="desc">降序</option>
        </select>
      </label>
      <ZButton size="sm" :disabled="busy" @click="searchNow">应用排序</ZButton>
    </div>

    <ZDataGrid :data="rows" :columns="columns" :page-size="200" :searchable="false" :show-pagination="false" :show-summary="false" @selection-change="selectedCount = $event" @selection-rows="selectedRows = $event" @row-activate="openDocument" />

    <footer class="flex flex-wrap items-center justify-between gap-3 text-ztx-caption text-ztx-muted">
      <span aria-live="polite">共 {{ total }} 条 · 已选 {{ selectedCount }} 条</span>
      <div class="ml-auto flex items-center gap-2">
        <span class="tabular-nums">第 {{ page }} 页 · 每页 {{ pageSize }} 条</span>
        <ZButton variant="secondary" size="sm" :disabled="busy || page <= 1" @click="previousPage">上一页</ZButton>
        <ZButton variant="secondary" size="sm" :disabled="busy || page * pageSize >= total" @click="nextPage">下一页</ZButton>
      </div>
    </footer>
  </section>
</template>
