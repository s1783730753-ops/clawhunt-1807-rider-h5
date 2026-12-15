import { expect, test } from '@playwright/test'

async function startFlow(page) {
  await page.goto('/?source_channel=poster_e2e')
  await expect(page.getByRole('heading', { name: /几分钟完成报名/ })).toBeVisible()
  const start = page.getByRole('button', { name: '同意并开始报名' })
  await expect(start).toBeDisabled()
  await page.getByRole('checkbox').check()
  await expect(start).toBeEnabled()
  await start.click()
  await expect(page.getByText('报名进度')).toBeVisible()
  await expect(page.getByText('本服务由 AI 提供 · 可随时转人工')).toBeVisible()
}

async function send(page, text) {
  await page.getByLabel('输入消息').fill(text)
  await page.getByRole('button', { name: '发送' }).click()
}

async function lastReply(page) {
  return page.locator('.bubble.assistant').last()
}

test('consent gate, AI badge, full registration and booking flow', async ({ page }) => {
  await startFlow(page)
  await expect(page.getByRole('button', { name: '发送' })).toBeVisible()

  await send(page, '张三')
  await expect(await lastReply(page)).toContainText('手机号')
  await expect(page.getByText('1 / 7 项')).toBeVisible()

  await send(page, '工资怎么算')
  await expect(page.locator('.policy-card')).toContainText('按单结算')
  await expect(page.locator('.policy-card')).toContainText('出处')
  await expect(page.getByText('1 / 7 项')).toBeVisible()

  await send(page, '13800138000')
  await expect(await lastReply(page)).toContainText('出生年月')
  await send(page, '1998-06')
  await expect(await lastReply(page)).toContainText('哪个区域')
  await send(page, '徐汇区漕河泾')
  await expect(page.getByRole('button', { name: '全职' })).toBeVisible()
  await page.getByRole('button', { name: '全职' }).click()
  await expect(page.getByRole('button', { name: '有', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '有', exact: true }).click()
  await expect(page.getByRole('button', { name: '随时' })).toBeVisible()
  await page.getByRole('button', { name: '随时' }).click()

  await expect(page.locator('.station-card')).toContainText('徐汇中心站')
  await expect(page.getByText('7 / 7 项')).toBeVisible()
  const station = page.locator('.station-card .station').first()
  await station.locator('.slot-btn').first().click()
  await expect(page.getByRole('heading', { name: '请按时到站面试' })).toBeVisible()
  await expect(page.getByText('预约编号')).toBeVisible()
  await expect(page.getByText('到站须知')).toBeVisible()
  await expect(page.getByText('本服务由 AI 提供 · 可随时转人工')).toBeVisible()
})

test('profile view, edit, export and withdraw/delete', async ({ page }) => {
  await startFlow(page)
  await send(page, '李雷')
  await expect(await lastReply(page)).toContainText('手机号')
  await send(page, '13912345678')
  await expect(await lastReply(page)).toContainText('出生年月')

  await page.getByRole('button', { name: '我的信息' }).click()
  await expect(page.getByRole('heading', { name: '我的信息' })).toBeVisible()
  await expect(page.getByText('李**')).toBeVisible()
  await expect(page.getByText('139****5678')).toBeVisible()

  await page.getByRole('button', { name: '更正我的信息' }).click()
  await page.getByLabel('出生年月').fill('1990-01')
  await page.getByLabel('意向区域').fill('浦东新区')
  await page.getByLabel('可到岗时间').fill('随时')
  await page.getByRole('button', { name: '保存修改' }).click()
  await expect(page.getByText('已保存修改。')).toBeVisible()
  await expect(page.getByText('浦东新区')).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载我的信息副本' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('rider-info-export.json')

  await page.getByRole('button', { name: '撤回授权并删除' }).click()
  await page.getByRole('button', { name: '确认撤回并删除' }).click()
  await expect(page.getByRole('heading', { name: /几分钟完成报名/ })).toBeVisible()
  await expect(page.getByText('授权已撤回，个人信息已删除。')).toBeVisible()
  await expect(page.getByRole('checkbox')).not.toBeChecked()
})

test('offline message is queued and sent after reconnect', async ({ page, context }) => {
  await startFlow(page)
  await send(page, '王五')
  await expect(await lastReply(page)).toContainText('手机号')

  await context.setOffline(true)
  await expect(page.locator('.offline-banner')).toBeVisible()
  await page.getByLabel('输入消息').fill('13800138000')
  await page.getByRole('button', { name: '发送' }).click()
  await expect(page.getByText('待网络恢复后发送')).toBeVisible()
  await expect(page.getByText('1 / 7 项')).toBeVisible()

  // The acceptance criterion specifies a 10-second outage; keep the session
  // offline for that long before reconnecting.
  await page.waitForTimeout(10_000)
  await context.setOffline(false)
  await expect(await lastReply(page)).toContainText('出生年月')
  await expect(page.getByText('2 / 7 项')).toBeVisible()
})
