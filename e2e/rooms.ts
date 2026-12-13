import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'

export async function createRoom(page: Page, mode: string, capacity: number, table: '2d' | '3d' = '2d') {
  if (mode === 'Дурак') await page.addInitScript(view => localStorage.setItem('durak-table-view', view), table)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('radio', { name: mode, exact: true }).check()
  await page.getByRole('radio', { name: String(capacity), exact: true }).check()
  await page.getByLabel('Ваше имя').fill('Анна')
  await page.getByRole('button', { name: 'Создать комнату' }).click()
  await expect(page.getByRole('heading', { name: 'Лобби' })).toBeVisible()
  return page.url()
}

export async function joinRoom(browser: Browser, ownerContext: BrowserContext, url: string, name: string, table: '2d' | '3d' = '2d') {
  const context = await browser.newContext({ viewport: ownerContext.pages()[0].viewportSize() ?? undefined })
  try {
    const page = await context.newPage()
    await page.addInitScript(view => localStorage.setItem('durak-table-view', view), table)
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.getByLabel('Ваше имя').fill(name)
    await page.getByRole('button', { name: 'Войти в комнату' }).click()
    await expect(page.getByRole('heading', { name: 'Лобби' }).or(page.getByRole('alert'))).toBeVisible()
    return page
  } catch (error) {
    await context.close()
    throw error
  }
}

export async function playBluffCards(page: Page, count: number, rank?: string) {
  const hand = page.getByRole('region', { name: 'Ваша рука' }).getByRole('button')
  await expect(hand.nth(count - 1)).toBeVisible()
  for (let index = 0; index < count; index++) await hand.nth(index).click()
  if (rank) await page.getByLabel('Объявить достоинство').selectOption(rank)
  await page.getByRole('button', { name: 'Выложить карты' }).click()
}
