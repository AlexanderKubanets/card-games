import { expect, test, type Page } from '@playwright/test'
import { createRoom, joinRoom } from './rooms'

async function askRank(page: Page, rank: string, target?: string) {
  await page.getByRole('button', { name: target ? `Спросить у ${target}` : /^Спросить у / }).first().click()
  await page.getByRole('button', { name: rank, exact: true }).click()
}

for (const capacity of [2, 3, 4]) {
  test(`resumes a question and completes a Chests table with ${capacity} seats`, async ({ page, context, browser }) => {
    test.setTimeout(120_000)
    const url = await createRoom(page, 'Сундуки', capacity)
    const guests = []
    try {
      for (let seat = 2; seat <= capacity; seat++) guests.push(await joinRoom(browser, context, url, `Игрок ${seat}`))
      await page.getByRole('button', { name: 'Начать партию' }).click()
      await askRank(page, 'Восьмёрка', 'Игрок 2')
      await page.reload()
      await expect(page.getByText('Восьмёрка', { exact: true })).toBeVisible()
      const count = capacity === 3 ? 2 : 1
      await page.getByRole('button', { name: count === 1 ? '1 карта' : '2 карты' }).click()
      await expect(page.getByRole('button', { name: 'Подтвердить масти' })).toBeDisabled()
      await page.getByRole('button', { name: 'Трефы', exact: true }).click()
      if (count === 2) await page.getByRole('button', { name: 'Бубны', exact: true }).click()
      await page.getByRole('button', { name: 'Подтвердить масти' }).click()
      await expect(page.getByRole('region', { name: 'Ваша рука' }).getByLabel('8, трефы')).toBeVisible()
      if (capacity === 4) {
        await expect(guests[1].getByRole('region', { name: 'Ваша рука' }).getByLabel('8, бубны')).toBeVisible()
      }

      // Four matching cards would already form a chest, so these guesses advance the table.
      const players = [page, ...guests]
      const finished = page.getByText('Партия завершена', { exact: true })
      for (let turn = 0; turn < 36 - 3 * capacity; turn++) {
        const player = players[turn % capacity]
        await askRank(player, 'Дама')
        await player.getByRole('button', { name: '4 карты' }).click()
        for (const suit of ['Трефы', 'Бубны', 'Черви', 'Пики']) {
          await player.getByRole('button', { name: suit, exact: true }).click()
        }
        await player.getByRole('button', { name: 'Подтвердить масти' }).click()
      }
      await expect(finished).toBeVisible()
      await expect(guests[0].getByText('Партия завершена', { exact: true })).toBeVisible()
    } finally {
      await Promise.all(guests.map(guest => guest.context().close()))
    }
  })
}
