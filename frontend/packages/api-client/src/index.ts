export interface ApiError {
  code: string
  message: string
  userMessage?: string
  traceId?: string
  retryable?: boolean
  details?: unknown
}
export class ApiClientError extends Error {
  constructor(readonly status: number, readonly detail: ApiError) {
    super(detail.userMessage || detail.message)
    this.name = 'ApiClientError'
  }
}
function normalizeError(status: number, body: unknown, fallback: string): ApiError {
  const envelope = body && typeof body === 'object' && 'error' in body
    ? (body as { error?: unknown }).error
    : body
  if (envelope && typeof envelope === 'object') {
    const value = envelope as Partial<ApiError>
    return {
      code: value.code || 'HTTP_ERROR',
      message: value.message || fallback,
      userMessage: value.userMessage || value.message || fallback,
      traceId: value.traceId,
      retryable: value.retryable ?? status >= 500,
      details: value.details,
    }
  }
  return { code: 'HTTP_ERROR', message: fallback, userMessage: fallback, retryable: status >= 500 }
}
/** 统一 API 请求出口；默认携带 HttpOnly 会话 Cookie，租户路由由服务端认证上下文决定。 */
export async function requestJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(input, {
      credentials: 'include',
      ...init,
      headers: { Accept: 'application/json', ...init?.headers },
    })
  } catch (cause) {
    const detail: ApiError = {
      code: 'NETWORK_UNAVAILABLE',
      message: cause instanceof Error ? cause.message : 'Network request failed',
      userMessage: '无法连接 ZTX API 服务。请确认服务已启动，网络连接正常后重试。',
      retryable: true,
    }
    throw new ApiClientError(0, detail)
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const fallback = response.statusText || 'HTTP ' + response.status + ' 请求失败'
    throw new ApiClientError(response.status, normalizeError(response.status, body, fallback))
  }
  return response.json() as Promise<T>
}
