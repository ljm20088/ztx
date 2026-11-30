export interface ApiErrorDetail {
  code: string
  message: string
  userMessage?: string
  traceId?: string
  retryable?: boolean
  details?: unknown
}
export class ApiRequestError extends Error {
  constructor(readonly status: number, readonly detail: ApiErrorDetail) {
    super(detail.userMessage || detail.message)
    this.name = 'ApiRequestError'
  }
}
function normalizeError(status: number, body: unknown, fallback: string): ApiErrorDetail {
  const payload = body && typeof body === 'object' && 'error' in body
    ? (body as { error?: unknown }).error
    : body
  if (payload && typeof payload === 'object') {
    const error = payload as Partial<ApiErrorDetail>
    return {
      code: error.code || 'HTTP_ERROR',
      message: error.message || fallback,
      userMessage: error.userMessage || error.message || fallback,
      traceId: error.traceId,
      retryable: error.retryable ?? status >= 500,
      details: error.details,
    }
  }
  return { code: 'HTTP_ERROR', message: fallback, userMessage: fallback, retryable: status >= 500 }
}
export function formatApiError(cause: unknown): string {
  if (cause instanceof ApiRequestError) {
    const trace = cause.detail.traceId ? '（错误编号：' + cause.detail.traceId + '）' : ''
    return cause.message + trace
  }
  if (cause instanceof TypeError) return '无法连接 ZTX API 服务。请确认服务已启动，网络连接正常后重试。'
  return cause instanceof Error ? cause.message : '请求失败，请稍后重试。'
}
export async function requestJson<T>(path: RequestInfo | URL, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'include',
      ...init,
      headers: { Accept: 'application/json', ...init?.headers },
    })
  } catch (cause) {
    throw new ApiRequestError(0, {
      code: 'NETWORK_UNAVAILABLE',
      message: cause instanceof Error ? cause.message : 'Network request failed',
      userMessage: '无法连接 ZTX API 服务。请确认后端服务已启动，并检查网络连接。',
      retryable: true,
    })
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const fallback = response.status === 503 ? '服务暂时不可用，请检查服务状态后重试。' : '请求失败（HTTP ' + response.status + '）'
    throw new ApiRequestError(response.status, normalizeError(response.status, body, fallback))
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
