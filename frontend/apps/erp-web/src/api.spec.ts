import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, formatApiError, requestJson } from './api'
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
describe('shared API error handling', () => {
  it('parses nested backend error responses and keeps trace IDs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'db connection failure', userMessage: '数据库暂不可用', traceId: 'trace-123', retryable: true },
    }), { status: 503, headers: { 'content-type': 'application/json' } })))
    await expect(requestJson('/api/test')).rejects.toMatchObject({
      status: 503, detail: { code: 'DATABASE_UNAVAILABLE', traceId: 'trace-123', retryable: true },
      message: '数据库暂不可用',
    })
  })
  it('turns connection failures into actionable errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(requestJson('/api/test')).rejects.toMatchObject({
      status: 0, detail: { code: 'NETWORK_UNAVAILABLE', retryable: true },
    })
  })
  it('handles a proxy 503 with a plain-text body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Service Unavailable', { status: 503 })))
    await expect(requestJson('/api/test')).rejects.toBeInstanceOf(ApiRequestError)
    await expect(requestJson('/api/test')).rejects.toMatchObject({ detail: { code: 'HTTP_ERROR', retryable: true } })
  })
  it('does not expose raw server exception messages when userMessage is missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: 'INTERNAL_ERROR', message: 'password=secret SQL connection failed' },
    }), { status: 500, headers: { 'content-type': 'application/json' } })))
    try {
      await requestJson('/api/test')
      throw new Error('expected requestJson to reject')
    } catch (cause) {
      expect(formatApiError(cause)).toBe('ZTX 服务处理请求时发生错误，请稍后重试。')
      expect(formatApiError(cause)).not.toContain('secret')
    }
  })
  it('formats the user message and trace reference for inline errors', () => {
    const error = new ApiRequestError(500, {
      code: 'INTERNAL', message: 'detail', userMessage: '操作失败', traceId: 'abc', retryable: true,
    })
    expect(formatApiError(error)).toBe('操作失败（错误编号：abc）')
    expect(formatApiError(error, false)).toBe('操作失败')
  })
  it('supports empty 204 responses and merges Headers instances', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(requestJson('/api/test', {
      method: 'DELETE',
      headers: new Headers({ 'X-Test-Header': 'present' }),
    })).resolves.toBeUndefined()
    const requestOptions = fetchMock.mock.calls[0]?.[1] as RequestInit
    const headers = new Headers(requestOptions.headers)
    expect(headers.get('accept')).toBe('application/json')
    expect(headers.get('x-test-header')).toBe('present')
    expect(requestOptions.credentials).toBe('include')
  })
})
