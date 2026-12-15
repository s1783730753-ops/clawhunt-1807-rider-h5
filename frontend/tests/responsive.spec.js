import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const screenshotDir = path.resolve(process.cwd(), '..', 'docs', 'screenshots')
fs.mkdirSync(screenshotDir, { recursive: true })

async function assertNoOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    viewport: window.innerWidth,
    title: document.title,
  }))
  expect(metrics.doc, `${label}: html scrollWidth ${metrics.doc} vs ${metrics.viewport}`).toBeLessThanOrEqual(metrics.viewport + 1)
  expect(metrics.body, `${label}: body scrollWidth ${metrics.body} vs ${metrics.viewport}`).toBeLessThanOrEqual(metrics.viewport + 1)
}

async function send(page, text) {
  await page.getByLabel('输入消息').fill(text)
  await page.getByRole('button', { name: '发送' }).click()
  await expect(page.locator('.bubble.assistant').last()).not.toBeEmpty()
}

async function finishFlow(page) {
  await send(page, '张三')
  await send(page, '13800138000')
  await send(page, '1998-06')
  await send(page, '徐汇区漕河泾')
  await page.getByRole('button', { name: '全职' }).click()
  await page.getByRole('button', { name: '有', exact: true }).click()
  await page.getByRole('button', { name: '随时' }).click()
  await expect(page.locator('.station-card')).toBeVisible()
  await page.locator('.station-card .station').first().locator('.slot-btn').first().click()
  await expect(page.getByRole('heading', { name: '请按时到站面试' })).toBeVisible()
}

test('375 / 390 / 414 widths and 150% font do not overflow (screenshots)', async ({ browser }) => {
  for (const width of [375, 390, 414]) {
    const context = await browser.newContext({ viewport: { width, height: 844 } })
    const page = await context.newPage()
    await page.goto('/?source_channel=poster_responsive')
    await expect(page.getByRole('heading', { name: /几分钟完成报名/ })).toBeVisible()
    await assertNoOverflow(page, `consent ${width}`)
    await page.screenshot({ path: path.join(screenshotDir, `consent-${width}.png`), fullPage: true })

    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: '同意并开始报名' }).click()
    await expect(page.getByText('报名进度')).toBeVisible()
    await assertNoOverflow(page, `chat ${width}`)
    await page.screenshot({ path: path.join(screenshotDir, `chat-${width}.png`), fullPage: true })

    await finishFlow(page)
    await assertNoOverflow(page, `result ${width}`)
    await page.screenshot({ path: path.join(screenshotDir, `result-${width}.png`), fullPage: true })

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '150%'
    })
    await assertNoOverflow(page, `result font150 ${width}`)
    await page.screenshot({ path: path.join(screenshotDir, `result-font150-${width}.png`), fullPage: true })

    await context.close()
  }
})
