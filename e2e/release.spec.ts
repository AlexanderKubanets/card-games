import { expect, test } from '@playwright/test'
import { createRoom, joinRoom, playBluffCards } from './rooms'

for (const capacity of [5, 6]) {
  test(`fits ${capacity} seats on mobile and rematches at the same URL`, async ({ page, context, browser }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const url = await createRoom(page, 'Верю — не верю', capacity)
    const guests = []
    try {
      for (let seat = 2; seat <= capacity; seat++) guests.push(await joinRoom(browser, context, url, `Игрок ${seat}`))
      const extra = await joinRoom(browser, context, url, 'Лишний гость')
      guests.push(extra)
      await expect(extra.getByRole('alert')).toHaveText('Комната заполнена')
      await guests[0].reload()
      await expect(guests[0].getByRole('heading', { name: 'Лобби' })).toBeVisible()
      await page.getByRole('button', { name: 'Начать партию' }).click()
      await expect(page.getByRole('list', { name: 'Игроки' }).getByRole('listitem')).toHaveCount(capacity)
      await expect(page.getByRole('region', { name: 'Ваша рука' }).getByRole('button').first()).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
      await playBluffCards(page, 4, '6')
      for (const guest of guests.slice(0, capacity - 1)) await playBluffCards(guest, 1)
      await playBluffCards(page, capacity === 5 ? 4 : 2)
      await guests[0].getByRole('button', { name: 'Верю', exact: true }).click()
      await page.getByRole('button', { name: 'Реванш' }).click()
      await expect(guests[0].getByRole('heading', { name: 'Лобби' })).toBeVisible()
      await expect(page.getByRole('list', { name: 'Игроки' }).getByRole('listitem')).toHaveCount(capacity)
      await expect(page).toHaveURL(url)
      await expect(page.getByRole('button', { name: 'Начать партию' })).toBeEnabled()
    } finally {
      await Promise.all(guests.map(guest => guest.context().close()))
    }
  })

  for (const [mode, firstAction] of [
    ['Сундуки', /^Спросить у /],
    ['Дурак', 'Атаковать'],
    ['Пиковая дама', /^Закрытая карта /],
  ] as const) {
    test(`renders ${mode} actions at a ${capacity}-seat mobile table`, async ({ page, context, browser }) => {
      await page.setViewportSize({ width: 360, height: 800 })
      const url = await createRoom(page, mode, capacity)
      const guests = []
      try {
        for (let seat = 2; seat <= capacity; seat++) guests.push(await joinRoom(browser, context, url, `Игрок ${seat}`))
        await page.getByRole('button', { name: 'Начать партию' }).click()
        const actor = mode === 'Дурак' && capacity === 6 ? guests[capacity - 2] : page
        await expect(actor.getByText('Ваш ход', { exact: true })).toBeVisible()
        await expect(actor.getByRole('button', { name: firstAction }).first()).toBeVisible()
        await expect(actor.getByRole('list', { name: 'Игроки' }).getByRole('listitem')).toHaveCount(capacity)
        expect(await actor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
      } finally {
        await Promise.all(guests.map(guest => guest.context().close()))
      }
    })
  }
}

test('keeps long duplicate names inside the mobile table and distinguishes the seats', async ({ page, context, browser }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const url = await createRoom(page, 'Сундуки', 3)
  const name = 'W'.repeat(40)
  const second = await joinRoom(browser, context, url, name)
  const third = await joinRoom(browser, context, url, name)
  try {
    await page.getByRole('button', { name: 'Начать партию' }).click()
    await expect(page.getByRole('button', { name: /^Спросить у / })).toHaveCount(2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await expect(page.getByRole('button', { name: `Спросить у ${name} (место 2)`, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: `Спросить у ${name} (место 3)`, exact: true })).toBeVisible()
  } finally {
    await second.context().close()
    await third.context().close()
  }
})
