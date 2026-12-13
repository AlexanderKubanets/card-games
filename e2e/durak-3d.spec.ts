import { chromium, expect, test } from '@playwright/test'
import { createRoom, joinRoom } from './rooms'

test('Durak 3D turns toward an opponent and animates play, cover and discard', async ({ browserName, baseURL }, info) => {
  test.skip(browserName !== 'chromium', 'Uses Chromium software WebGL in CI')
  test.setTimeout(60_000)
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({ baseURL, viewport: { width: 1100, height: 800 } })
  try {
    const page = await context.newPage()
    const url = await createRoom(page, 'Дурак', 2, '3d')
    const guest = await joinRoom(browser, context, url, 'Борис')
    await page.getByRole('button', { name: 'Начать партию' }).click()
    const scene = page.getByRole('group', { name: 'Игровой стол 3D' })
    await expect(scene).toHaveAttribute('data-renderer', 'webgl')
    await expect(scene.locator('canvas')).toBeVisible()
    await expect(scene).toHaveAttribute('data-moving', 'false')
    const forward = await scene.screenshot({ path: info.outputPath('first-person.png') })
    const camera = page.getByRole('button', { name: 'Смотреть на игрока Борис' })
    await camera.click()
    await expect(camera).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => (await scene.screenshot()).equals(forward)).toBe(false)
    await page.getByRole('button', { name: 'Смотреть на стол' }).click()
    await page.getByText('Ваша рука · 6 карт', { exact: true }).click()
    await scene.scrollIntoViewIfNeeded()
    await scene.click({ position: { x: 25, y: 120 } })
    const bounds = (await scene.boundingBox())!
    const x = bounds.x + bounds.width * .266
    const y = bounds.y + bounds.height * .761
    const hand = page.locator('.durak-three-cards').getByRole('button')
    const middle = bounds.x + bounds.width * .443
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(middle, y, { steps: 10 })
    await page.mouse.up()
    await expect(hand.nth(2)).toHaveText('Семёрка, трефы')
    await expect(scene).toHaveAttribute('data-animation', /\bsort\b/)
    await expect(scene).toHaveAttribute('data-moving', 'false')
    await page.mouse.move(middle, y)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 10 })
    await page.mouse.up()
    await expect(hand.first()).toHaveText('Семёрка, трефы')
    await expect(scene).toHaveAttribute('data-moving', 'false')
    await page.mouse.click(x, y)
    await expect(page.getByRole('button', { name: 'Семёрка, трефы', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 78, y - 146, { steps: 12 })
    await page.mouse.up()
    await expect(scene).toHaveAttribute('data-animation', /\bplay\b/)
    await guest.getByRole('button', { name: '8, трефы', exact: true }).click()
    await guest.getByRole('button', { name: 'Отбить' }).click()
    await page.getByRole('button', { name: 'Бито', exact: true }).click()
    await expect(scene).toHaveAttribute('data-animation', /\bdiscard\b/)
    await expect(scene).toHaveAttribute('data-moving', 'false')
    await expect(page.getByText('Отбой 2', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '2D', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Карты на столе' })).toBeVisible()
  } finally {
    await browser.close()
  }
})

test('Durak 3D fits six seats on a phone and focuses either side of the table', async ({ browserName, baseURL }, info) => {
  test.skip(browserName !== 'chromium', 'Uses Chromium software WebGL in CI')
  test.setTimeout(60_000)
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  try {
    const page = await context.newPage()
    const url = await createRoom(page, 'Дурак', 6, '3d')
    for (let index = 2; index <= 6; index++) await joinRoom(browser, context, url, 'Игрок ' + index)
    await page.getByRole('button', { name: 'Начать партию' }).click()
    const scene = page.getByRole('group', { name: 'Игровой стол 3D' })
    await expect(scene).toHaveAttribute('data-renderer', 'webgl')
    await expect(scene).toHaveAttribute('data-moving', 'false')
    await expect(page.getByRole('group', { name: 'Камера' }).getByRole('button')).toHaveCount(6)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await scene.screenshot({ path: info.outputPath('mobile-table.png') })
    for (const id of [2, 6]) {
      const opponent = page.getByRole('button', { name: 'Смотреть на игрока Игрок ' + id, exact: true })
      await opponent.click()
      await expect(opponent).toHaveAttribute('aria-pressed', 'true')
    }
  } finally {
    await browser.close()
  }
})

test('Durak keeps playable controls when WebGL is unavailable', async ({ page, context, browser }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      return type === 'webgl2' ? null : Reflect.apply(getContext, this, [type, ...args])
    } as typeof getContext
  })
  const url = await createRoom(page, 'Дурак', 2, '3d')
  const guest = await joinRoom(browser, context, url, 'Борис')
  try {
    await page.getByRole('button', { name: 'Начать партию' }).click()
    await expect(page.getByRole('status', { name: '', exact: true }).filter({ hasText: 'Для 3D нужен WebGL 2.' })).toBeVisible()
    await expect(page.getByRole('button', { name: '2D', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '7, трефы', exact: true }).click()
    await page.getByRole('button', { name: 'Атаковать' }).click()
    await expect(guest.getByRole('region', { name: 'Карты на столе' }).getByLabel('7, трефы')).toBeVisible()
  } finally {
    await guest.context().close()
  }
})
