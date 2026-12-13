import { expect, test } from '@playwright/test'
import { createRoom, joinRoom, playBluffCards } from './rooms'

test('joins by invitation and restores the same seat in a full room', async ({ page, context, browser }) => {
  const url = await createRoom(page, 'Сундуки', 2)
  const guest = await joinRoom(browser, context, url, 'Борис')
  const other = await joinRoom(browser, context, url, 'Вера')
  try {
    await expect(other.getByRole('alert')).toHaveText('Комната заполнена')
    await guest.reload()
    await expect(guest.getByRole('heading', { name: 'Лобби' })).toBeVisible()
    await expect(guest.getByRole('listitem').filter({ hasText: 'Борис' })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Начать партию' })).toBeEnabled()
    await expect(guest.getByRole('button', { name: 'Начать партию' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Начать партию' }).press('Enter')
    await expect(guest.getByRole('heading', { name: 'Ваша рука' })).toBeVisible()
  } finally {
    await guest.context().close()
    await other.context().close()
  }
})

test('shows an unknown invite', async ({ page }) => {
  await page.goto('/room/missing')
  await expect(page.getByRole('alert')).toHaveText('Комната не найдена')
})

test('shows who is missing and restores their turn from the same invite', async ({ page, context, browser }) => {
  const url = await createRoom(page, 'Верю — не верю', 3)
  const guest = await joinRoom(browser, context, url, 'Борис')
  const guestContext = guest.context()
  const outsider = await browser.newContext()
  try {
    await page.getByRole('button', { name: 'Начать партию' }).click()
    await playBluffCards(page, 1, '6')
    await guest.close()
    await expect(page.getByText('Ждём, когда Борис вернётся в игру')).toBeVisible()
    const visitor = await outsider.newPage()
    await visitor.goto(url)
    await expect(visitor.getByRole('alert')).toHaveText('Партия уже началась')
    const returned = await guestContext.newPage()
    await returned.goto(url)
    await expect(returned.getByText('Ваш ход', { exact: true })).toBeVisible()
    await expect(returned.getByRole('button', { name: 'Не верю' })).toBeEnabled()
    await expect(page.getByText('Ходит Борис', { exact: true })).toBeVisible()
  } finally {
    await guestContext.close()
    await outsider.close()
  }
})
