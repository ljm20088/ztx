import { reactive } from 'vue'
import { ApiRequestError, formatApiError } from './api'
export type ErrorNotice = { id: number; title: string; message: string; code?: string; traceId?: string }
const state = reactive<{ notice: ErrorNotice | null; nextId: number }>({ notice: null, nextId: 1 })
export function reportUnexpectedError(cause: unknown, title = '系统发生异常') {
  const id = state.nextId++
  const error = cause instanceof Error ? cause : new Error(String(cause))
  state.notice = { id, title, message: '操作未能正常完成。请重试；如果问题持续，请联系管理员并提供错误编号。', code: 'UNEXPECTED_ERROR' }
  console.error('[ZTX unexpected error]', id, error)
}
export function reportApiError(cause: unknown, title = '请求未成功') {
  const id = state.nextId++
  const error = cause instanceof ApiRequestError ? cause.detail : undefined
  state.notice = {
    id,
    title,
    message: formatApiError(cause),
    code: error?.code ?? 'API_ERROR',
    traceId: error?.traceId,
  }
  console.error('[ZTX API error]', id, cause)
}
export function dismissErrorNotice() { state.notice = null }
export function useErrorFeedback() { return state }
