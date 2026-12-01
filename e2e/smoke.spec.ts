import fs from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/** Fills the «Представьтесь» dialog: name + the first preset photo, then «К костру». */
async function introduce(page: Page, name: string) {
  const intro = page.getByRole('dialog', { name: 'Представьтесь' });
  await expect(intro).toBeVisible();
  await intro.getByLabel('Имя').fill(name);
  await intro.getByRole('button', { name: 'Фото 1' }).click();
  await intro.getByRole('button', { name: 'К костру' }).click();
  await expect(intro).toBeHidden();
}

async function expectInRoom(page: Page) {
  await expect(page).toHaveURL(/\/r\/[0-9A-Za-z]{8}$/);
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Карточка' })).toBeVisible();
}

test('create room → introduce → add card → see it in a second tab → export', async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  try {
    // A creates a room and introduces themselves.
    const a = await ctxA.newPage();
    await a.goto('/');
    await a.getByRole('button', { name: 'Создать комнату' }).click();
    await a.getByLabel('Название комнаты').fill('Смоук-ретро');
    await a.getByRole('button', { name: 'К костру' }).click();
    await introduce(a, 'Алиса');
    await expectInRoom(a);
    const roomUrl = a.url();

    // B opens the same link and introduces themselves.
    const b = await ctxB.newPage();
    await b.goto(roomUrl);
    await introduce(b, 'Боб');
    await expectInRoom(b);
    await expect(a.getByLabel('Участники')).toContainText('Боб');

    // A adds a card.
    await a.getByRole('button', { name: '+ Карточка' }).click();
    const cardDialog = a.getByRole('dialog', { name: 'Новая карточка' });
    await cardDialog.getByLabel('Текст карточки').fill('Тестовая карточка');
    await cardDialog.getByRole('button', { name: 'ОК' }).click();
    await expect(cardDialog).toBeHidden();

    // B sees it on the board.
    await b.getByRole('button', { name: 'Доска' }).click();
    await expect(b.getByRole('dialog', { name: 'Доска' })).toContainText('Тестовая карточка');

    // A downloads the Markdown export.
    await a.getByRole('button', { name: 'Экспорт ▾' }).click();
    const [download] = await Promise.all([
      a.waitForEvent('download'),
      a.getByRole('menuitem', { name: 'Markdown (.md)' }).click(),
    ]);
    const md = await fs.readFile((await download.path())!, 'utf8');
    expect(md).toContain('## Хорошо');
    expect(md).toContain('Тестовая карточка');
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});
