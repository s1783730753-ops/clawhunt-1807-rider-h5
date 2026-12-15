import { expect, test } from '@playwright/test'

// The H5-facing subset of the shared contract v1. The real task-1/3/5 services
// replace these mocks, but the request/response shapes must stay aligned.
test('mock API exposes the H5-facing contract v1 shapes', async ({ request }) => {
  const health = await (await request.get('/api/v1/health')).json()
  expect(health.ok).toBe(true)

  const created = await request.post('/api/v1/agent/sessions', {
    data: { source_channel: 'contract_test' },
  })
  expect(created.status()).toBe(200)
  const { session_id: sessionId } = await created.json()
  expect(sessionId).toEqual(expect.any(String))

  const headers = { 'X-Session-Id': sessionId }
  const consentResponse = await request.post('/api/v1/consent', {
    headers,
    data: {
      consent_version: '2026.12',
      consent_at: new Date().toISOString(),
      source_channel: 'contract_test',
    },
  })
  expect(consentResponse.status()).toBe(200)
  const consent = await consentResponse.json()
  expect(consent.ok).toBe(true)
  expect(consent.consent.version).toBe('2026.12')
  expect(consent.consent.at).toEqual(expect.any(String))

  const send = async (text) => {
    const response = await request.post(`/api/v1/agent/sessions/${sessionId}/messages`, {
      data: { text },
    })
    expect(response.status()).toBe(200)
    return response.json()
  }

  const first = await send('张三')
  expect(first).toMatchObject({
    reply: expect.any(String),
    quick_replies: expect.any(Array),
    progress: { done: 1, total: 7, fields: ['name'] },
    actions: expect.any(Array),
  })

  const policy = await send('工资怎么算')
  expect(policy.card).toMatchObject({
    type: 'policy',
    title: '政策回答',
    source: '《骑手招募政策 v1》第 2 条 · 收入与结算',
    disclaimer: expect.any(String),
  })
  expect(policy.progress.done).toBe(1)

  // Remaining fields; policy Q&A above must not have advanced the state.
  await send('13800138000')
  await send('1998-06')
  await send('徐汇区漕河泾')
  await send('全职')
  await send('有')
  const complete = await send('随时')

  expect(complete.actions).toContain('show_stations')
  expect(complete.card.type).toBe('stations')
  expect(complete.card.stations.length).toBeGreaterThan(0)
  expect(complete.card.stations[0]).toMatchObject({
    id: expect.any(String),
    name: expect.any(String),
    distance_km: expect.any(Number),
    open_quota: expect.any(Number),
    slots: expect.any(Array),
  })
  expect(complete.progress).toMatchObject({ done: 7, total: 7 })

  const station = complete.card.stations[0]
  const slot = station.slots[0]
  const bookingResponse = await request.post('/api/v1/bookings', {
    headers,
    data: { station_id: station.id, slot_start: slot.start },
  })
  expect(bookingResponse.status()).toBe(200)
  const booking = await bookingResponse.json()
  expect(booking).toMatchObject({
    booking_id: expect.any(String),
    status: 'booked',
    slot_start: slot.start,
  })

  const me = await (await request.get('/api/v1/me', { headers })).json()
  expect(me.candidate.name_masked).toBe('张**')
  expect(me.candidate.phone_masked).toBe('138****8000')
  expect(me.candidate.consent_version).toBe('2026.12')
  expect(me.booking.booking_id).toBe(booking.booking_id)

  const exportResponse = await request.get('/api/v1/me/export', { headers })
  expect(exportResponse.status()).toBe(200)
  expect((await exportResponse.json()).candidate.phone).toBe('13800138000')

  const cancel = await request.post(`/api/v1/bookings/${booking.booking_id}/cancel`, { headers })
  expect(cancel.status()).toBe(200)
  expect((await cancel.json()).status).toBe('cancelled')

  const deleted = await request.delete('/api/v1/me', { headers })
  expect(deleted.status()).toBe(200)
  const afterDelete = await request.get('/api/v1/me', { headers })
  expect(afterDelete.status()).toBe(200)
  expect((await afterDelete.json()).candidate.name).toBe('')

  // Contract v1 error body: top-level {code, message}.
  const missing = await request.post('/api/v1/agent/sessions/not-a-real-session/messages', {
    data: { text: 'hello' },
  })
  expect(missing.status()).toBe(404)
  expect(await missing.json()).toMatchObject({
    code: 'SESSION_NOT_FOUND',
    message: expect.any(String),
  })
})
