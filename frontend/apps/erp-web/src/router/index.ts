import { createRouter, createWebHistory } from 'vue-router'
import WorkspaceHome from '../views/WorkspaceHome.vue'
import PlaceholderView from '../views/PlaceholderView.vue'
import PlatformLogin from '../views/PlatformLogin.vue'
import PlatformAdmin from '../views/PlatformAdmin.vue'
import TenantManagement from '../views/TenantManagement.vue'
import TenantLogin from '../views/TenantLogin.vue'
import PlatformOperations from '../views/PlatformOperations.vue'
import PlatformAudit from '../views/PlatformAudit.vue'
import TenantAccount from '../views/TenantAccount.vue'
import TenantOrganization from '../views/TenantOrganization.vue'
import MetadataDesigner from '../views/MetadataDesigner.vue'
import MetadataListView from '../views/MetadataListView.vue'
import DocumentFormView from '../views/DocumentFormView.vue'
import ReportView from '../views/ReportView.vue'
import { ApiRequestError, requestJson } from '../api'
import { reportApiError } from '../feedback'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/tenant/login' },
    { path: '/tenant/login', name: 'tenant-login', component: TenantLogin, meta: { title: '企业登录', closable: false, public: true } },
    { path: '/tenant/account', name: 'tenant-account', component: TenantAccount, meta: { title: '账户与安全', closable: true } },
    { path: '/workspace', name: 'workspace', component: WorkspaceHome, meta: { title: '工作台', closable: false } },
    { path: '/platform/login', name: 'platform-login', component: PlatformLogin, meta: { title: '平台管理登录', closable: false, public: true } },
    { path: '/platform/admin', name: 'platform-admin', component: PlatformAdmin, meta: { title: '平台概览', closable: true } },
    { path: '/platform/tenants', name: 'platform-tenants', component: TenantManagement, meta: { title: '租户管理', closable: true } },
    { path: '/platform/operations', name: 'platform-operations', component: PlatformOperations, meta: { title: '运维管理', closable: true } },
    { path: '/platform/audit', name: 'platform-audit', component: PlatformAudit, meta: { title: '安全审计', closable: true } },
    { path: '/enterprise/:feature', name: 'tenant-organization', component: TenantOrganization, meta: { title: '企业与组织管理', closable: true } },
    { path: '/developer/doctypes', name: 'metadata-designer', component: MetadataDesigner, meta: { title: 'DocType 元数据设计器', closable: true } },
    { path: '/developer/lists/:doctype', name: 'metadata-list', component: MetadataListView, meta: { title: '元数据列表', closable: true } },
    { path: '/developer/documents/:doctype/:id?', name: 'metadata-document', component: DocumentFormView, meta: { title: '元数据单据', closable: true } },
    { path: '/reports/:reportId', name: 'report-view', component: ReportView, meta: { title: '报表', closable: true } },
    { path: '/:section/:feature', name: 'feature', component: PlaceholderView },
    { path: '/:pathMatch(.*)*', redirect: '/workspace' },
  ],
})

router.beforeEach(async to => {
  if (to.path === '/tenant/login' || to.path === '/platform/login') return true

  const platformRoute = to.path.startsWith('/platform/')
  const endpoint = platformRoute ? '/api/v1/platform/auth/me' : '/api/v1/tenant/auth/me'
  try {
    await requestJson(endpoint, { cache: 'no-store' })
    return true
  } catch (cause) {
    if (cause instanceof ApiRequestError && cause.status === 401) {
      return {
        path: platformRoute ? '/platform/login' : '/tenant/login',
        query: { redirect: to.fullPath },
      }
    }
    // 服务不可用不是“未登录”；保留当前页面并显示可追踪的全局错误。
    reportApiError(cause, '验证登录状态失败')
    return false
  }
})
