export interface ApiError {
  code: string
  message: string
  userMessage: string
  traceId?: string
  retryable: boolean
  details?: unknown
}

export class ApiClientError extends Error {
  constructor(readonly status: number, readonly detail: ApiError) {
    super(detail.userMessage || detail.message)
    this.name = 'ApiClientError'
  }
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fallbackForStatus(status: number): string {
  switch (status) {
    case 400: return '请求内容不正确，请检查输入后重试。'
    case 401: return '登录状态已失效，请重新登录。'
    case 403: return '当前账号没有执行此操作的权限。'
    case 404: return '请求的资源不存在或已被删除。'
    case 409: return '数据已发生变化，请刷新后重新操作。'
    case 422: return '提交内容未通过校验，请检查标出的字段。'
    case 429: return '请求过于频繁，请稍后再试。'
    case 502:
    case 503:
    case 504: return 'ZTX 服务暂时不可用，请稍后重试；如果问题持续，请联系管理员。'
    default:
      return status >= 500
        ? 'ZTX 服务处理请求时发生错误，请稍后重试。'
        : `请求未成功（HTTP ${status}）。`
  }
}

function normalizeError(
  status: number,
  body: unknown,
  responseTraceId?: string,
): ApiError {
  const envelope = isRecord(body) && 'error' in body ? body.error : body
  const fallback = fallbackForStatus(status)
  if (isRecord(envelope)) {
    const code = typeof envelope.code === 'string' ? envelope.code : 'HTTP_ERROR'
    const message = typeof envelope.message === 'string' ? envelope.message : fallback
    const userMessage = typeof envelope.userMessage === 'string'
      ? envelope.userMessage
      : status >= 500 ? fallback : message || fallback
    return {
      code,
      message,
      userMessage,
      traceId: typeof envelope.traceId === 'string' ? envelope.traceId : responseTraceId,
      retryable: typeof envelope.retryable === 'boolean'
        ? envelope.retryable
        : status >= 500 || status === 429,
      details: envelope.details,
    }
  }
  return {
    code: 'HTTP_ERROR',
    message: fallback,
    userMessage: fallback,
    traceId: responseTraceId,
    retryable: status >= 500 || status === 429,
  }
}

/** 统一 API 请求出口；默认携带 HttpOnly 会话 Cookie。 */
export async function requestJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')

  let response: Response
  try {
    response = await fetch(input, {
      ...init,
      credentials: init?.credentials ?? 'include',
      headers,
    })
  } catch (cause) {
    throw new ApiClientError(0, {
      code: 'NETWORK_UNAVAILABLE',
      message: cause instanceof Error ? cause.message : 'Network request failed',
      userMessage: '无法连接 ZTX API 服务。请确认后端服务已启动，并检查网络连接。',
      retryable: true,
    })
  }

  if (response.status === 204) return undefined as T
  if (!response.ok) {
    const rawBody = await response.text().catch(() => '')
    let body: unknown = null
    if (rawBody) {
      try { body = JSON.parse(rawBody) as unknown } catch { body = null }
    }
    throw new ApiClientError(
      response.status,
      normalizeError(response.status, body, response.headers.get('x-trace-id') ?? undefined),
    )
  }
  if (response.status === 205 || response.headers.get('content-length') === '0') return undefined as T
  return response.json() as Promise<T>
}

/** 默认给局部错误提示附上错误编号；全局反馈可关闭编号以单独展示复制入口。 */
export function formatApiError(cause: unknown, includeTraceId = true): string {
  if (cause instanceof ApiClientError) {
    const message = cause.detail.userMessage
    return includeTraceId && cause.detail.traceId
      ? `${message}（错误编号：${cause.detail.traceId}）`
      : message
  }
  if (cause instanceof TypeError) {
    return '无法连接 ZTX API 服务。请确认后端服务已启动，并检查网络连接。'
  }
  return cause instanceof Error && cause.message
    ? cause.message
    : '操作未能完成，请稍后重试。'
}
