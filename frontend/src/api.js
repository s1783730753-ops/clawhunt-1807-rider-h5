const API_BASE = import.meta.env.VITE_API_BASE || ''

export async function api(path, { method = 'GET', body, sessionId } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (sessionId) headers['X-Session-Id'] = sessionId
  const response = await fetch(`${API_BASE}/api/v1${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    let message = `请求失败（${response.status}）`
    try {
      const payload = await response.json()
      message = payload?.message || payload?.detail?.message || payload?.detail || message
    } catch {
      // keep the generic message
    }
    throw new Error(message)
  }
  return response.json()
}
