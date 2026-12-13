import { expect, test } from '@playwright/test'
import { createRoom, joinRoom, playBluffCards } from './rooms'

test('Durak exposes attack, take and result', async ({ page, context, browser }) => {
  test.setTimeout(90_000)
  const url = await createRoom(page, 'Дурак', 2)
  const guest = await joinRoom(browser, context, url, 'Борис')
  try {
    await page.getByRole('button', { name: 'Начать партию' }).click()
    await page.getByRole('button', { name: '7, трефы' }).press('Space')
    await page.getByRole('button', { name: 'Атаковать' }).click()
    await expect(guest.getByRole('region', { name: 'Карты на столе' }).getByLabel('7, трефы')).toBeVisible()
    await guest.getByRole('button', { name: 'Взять' }).click()
    for (let turn = 0; turn < 29; turn++) {
      await page.getByRole('region', { name: 'Ваша рука' }).getByRole('button').first().click()
      await page.getByRole('button', { name: 'Атаковать' }).click()
      await guest.getByRole('button', { name: 'Взять' }).click()
    }
    await expect(page.getByRole('heading', { name: 'Проиграл игрок Борис' })).toBeVisible()
  } finally {
    await guest.context().close()
  }
})

test('Durak lets players reorder, swipe to attack and animate the opponent’s move', async ({ page, context, browser }) => {
  const url = await createRoom(page, 'Дурак', 2)
  const guest = await joinRoom(browser, context, url, 'Борис')
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await guest.emulateMedia({ reducedMotion: 'no-preference' })
    await guest.evaluate(() => {
      document.addEventListener('animationstart', event => {
        const card = event.target as HTMLElement
        if (card.dataset.flight) document.documentElement.setAttribute('data-animated-' + card.dataset.flight, 'true')
      })
    })
    await page.getByRole('button', { name: 'Начать партию' }).click()
    const hand = page.getByRole('region', { name: 'Ваша рука' })
    const cards = hand.getByRole('button')
    const board = page.getByRole('region', { name: 'Карты на столе' })
    await expect(board.getByLabel('Колода: 24 карты')).toBeVisible()
    await expect(board.getByText('В атаке 0 из 5')).toBeVisible()
    await expect(page.getByRole('list', { name: 'Игроки' }).getByText('Борис', { exact: true })).toBeVisible()
    await expect(guest.locator('html')).toHaveAttribute('data-animated-draw', 'true')

    await cards.nth(0).scrollIntoViewIfNeeded()
    const first = (await cards.nth(0).boundingBox())!
    const third = (await cards.nth(2).boundingBox())!
    const firstName = await cards.nth(0).getAttribute('aria-label')
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
    await page.mouse.down()
    await page.mouse.move(third.x + third.width - 6, third.y + third.height / 2, { steps: 8 })
    await page.mouse.up()
    await expect(cards.nth(2)).toHaveAttribute('aria-label', firstName!)
    expect(await hand.evaluate(el => el.getAnimations({ subtree: true }).length)).toBeGreaterThan(0)
    await hand.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true }).map(animation => animation.finished)))

    await page.evaluate(() => {
      document.addEventListener('animationstart', event => {
        const card = event.target as HTMLElement
        if (card.dataset.flight !== 'play') return
        const landed = document.querySelector<HTMLElement>('[data-table-card="7-clubs"]')
        document.documentElement.dataset.flightHidesLanding = String(!!landed && getComputedStyle(landed).visibility === 'hidden')
        const area = card.closest('.durak-game')!.getBoundingClientRect()
        document.documentElement.dataset.flightStartY = String(
          area.top + parseFloat(card.style.top) + parseFloat(card.style.getPropertyValue('--flight-y')),
        )
      })
    })
    const moved = (await cards.nth(2).boundingBox())!
    await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2)
    await page.mouse.down()
    await page.mouse.move(moved.x + moved.width / 2, moved.y - 60, { steps: 8 })
    await page.mouse.up()
    const guestBoard = guest.getByRole('region', { name: 'Карты на столе' })
    await expect(guestBoard.getByText('В атаке 1 из 5')).toBeVisible()
    await expect(guestBoard.getByLabel(firstName!)).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-flight-hides-landing', 'true')
    const launchY = Number(await page.locator('html').getAttribute('data-flight-start-y'))
    expect(Math.abs(launchY - (moved.y - 60))).toBeLessThan(3)
    await expect(guest.locator('html')).toHaveAttribute('data-animated-play', 'true')
    await guest.getByRole('button', { name: 'Взять' }).click()
    await expect(guest.locator('html')).toHaveAttribute('data-animated-take', 'true')
    await expect(board.getByText('В атаке 0 из 6')).toBeVisible()
  } finally {
    await guest.context().close()
  }
})

test('Durak keeps the table and hand at the same height when actions change', async ({ page, context, browser }) => {
  const url = await createRoom(page, 'Дурак', 2)
  const guest = await joinRoom(browser, context, url, 'Борис')
  try {
    await page.getByRole('button', { name: 'Начать партию' }).click()
    const board = page.getByRole('region', { name: 'Карты на столе' })
    const hand = page.getByRole('region', { name: 'Ваша рука' })
    const positions = () => Promise.all([board.boundingBox(), hand.boundingBox()]).then(
      boxes => boxes.map(box => Math.round(box!.y)),
    )
    await expect(board.getByText('В атаке 0 из 5')).toBeVisible()
    await page.getByRole('button', { name: '7, трефы', exact: true }).press('Space')
    await page.getByRole('button', { name: 'Атаковать' }).scrollIntoViewIfNeeded()
    const before = await positions()
    await page.getByRole('button', { name: 'Атаковать' }).click()
    await expect(guest.getByRole('button', { name: 'Взять' })).toBeVisible()
    await expect(board.getByText('В атаке 1 из 5')).toBeVisible()
    expect(await positions()).toEqual(before)
    await guest.getByRole('button', { name: 'Взять' }).click()
    await expect(board.getByText('В атаке 0 из 6')).toBeVisible()
    expect(await positions()).toEqual(before)
  } finally {
    await guest.context().close()
  }
})

test('Durak sorts cards between rows and swipes to cover', async ({ page, context, browser, browserName }) => {
  const url = await createRoom(page, 'Дурак', 2)
  const guest = await joinRoom(browser, context, url, 'Борис')
  try {
    await guest.setViewportSize({ width: 280, height: 850 })
    await page.getByRole('button', { name: 'Начать партию' }).click()
    await page.getByRole('button', { name: '7, трефы', exact: true }).press('Space')
    await page.getByRole('button', { name: 'Атаковать' }).click()
    await guest.getByRole('button', { name: 'Взять' }).click()
    await expect(page.getByText('В атаке 0 из 6')).toBeVisible()
    await page.getByRole('button', { name: '6, бубны', exact: true }).press('Space')
    await page.getByRole('button', { name: 'Атаковать' }).click()
    const hand = guest.getByRole('region', { name: 'Ваша рука' })
    const cards = hand.getByRole('button')
    await expect(cards).toHaveCount(7)
    await guest.getByRole('button', { name: '7, трефы', exact: true }).scrollIntoViewIfNeeded()
    const source = (await cards.nth(6).boundingBox())!
    const target = (await cards.nth(3).boundingBox())!
    expect(source.y).toBeGreaterThan(target.y + 40)
    await guest.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
    await guest.mouse.down()
    await guest.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 })
    await guest.mouse.up()
    await expect(cards.nth(3)).toHaveAttribute('aria-label', '7, трефы')
    await expect(cards).toHaveCount(7)
    await expect(guest.getByRole('button', { name: 'Взять' })).toBeVisible()
    await hand.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true }).map(animation => animation.finished)))

    const cover = (await cards.nth(3).boundingBox())!
    const x = Math.round(cover.x + cover.width / 2)
    const y = Math.round(cover.y + cover.height / 2)
    if (browserName === 'chromium') {
      const session = await guest.context().newCDPSession(guest)
      try {
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
        for (const distance of [25, 50, 80]) {
          await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - distance }] })
        }
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      } finally {
        await session.detach()
      }
    } else {
      await guest.mouse.move(x, y)
      await guest.mouse.down()
      await guest.mouse.move(x, y - 80, { steps: 8 })
      await guest.mouse.up()
    }
    await expect(cards).toHaveCount(6)
    await expect(page.getByRole('region', { name: 'Карты на столе' }).getByLabel('7, трефы')).toBeVisible()
  } finally {
    await guest.context().close()
  }
})

test('Old Maid renders only positional card backs for the opponent', async ({ page, context, browser }) => {
  const url = await createRoom(page, 'Пиковая дама', 2)
  const guest = await joinRoom(browser, context, url, 'Борис')
  try {
    await page.getByRole('button', { name: 'Начать партию' }).click()
    const board = page.getByRole('region', { name: 'Карты на столе' })
    await expect(board.getByRole('button', { name: /Закрытая карта/ })).toHaveCount(13)
    await expect(board.getByRole('img')).toHaveCount(0)
    const guestHand = guest.getByRole('region', { name: 'Ваша рука' }).getByRole('img')
    await expect(guestHand).toHaveCount(13)
    await page.getByRole('button', { name: 'Закрытая карта 1', exact: true }).click()
    await expect(guestHand).toHaveCount(12)
    await expect(guest.getByText('Ваш ход', { exact: true })).toBeVisible()
    for (let turn = 1; turn < 12; turn++) {
      const drawer = turn % 2 === 0 ? page : guest
      await drawer.getByRole('button', { name: 'Закрытая карта 1', exact: true }).click()
    }
    await expect(page.getByRole('heading', { name: 'Проиграл игрок Борис' })).toBeVisible()
  } finally {
    await guest.context().close()
  }
})

test('Bluff allows a challenge after the last hidden card', async ({ page, context, browser }) => {
  const url = await createRoom(page, 'Верю — не верю', 2)
  const guest = await joinRoom(browser, context, url, 'Борис')
  try {
    await page.getByRole('button', { name: 'Начать партию' }).click()
    await playBluffCards(page, 4, 'A')
    await expect(guest.getByText('Объявление: Туз')).toBeVisible()
    await expect(guest.getByText('В стопке: 4 карты')).toBeVisible()
    await expect(guest.getByRole('region', { name: 'Карты на столе' }).getByRole('img')).toHaveCount(0)
    for (let round = 0; round < 4; round++) {
      await playBluffCards(guest, 1)
      await playBluffCards(page, round === 3 ? 2 : 4)
    }
    await expect(guest.getByText(/Заявление ещё можно оспорить/)).toBeVisible()
    await guest.getByRole('button', { name: 'Не верю' }).click()
    await expect(page.getByText(/Обнаружен блеф/)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Ваша рука' }).getByRole('img')).toHaveCount(22)
    await expect(page.getByText('Партия завершена', { exact: true })).toHaveCount(0)
  } finally {
    await guest.context().close()
  }
})
