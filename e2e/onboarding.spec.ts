import { expect } from '@playwright/test';
import { waitForEmail, waitForRoom, test } from './helpers.js';

test('register, verify by email, log in and practise alone', async ({ page, browser, request }) => {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const username = `e2e_${suffix}`.slice(0, 20);
  const email = `${username}@example.com`;
  const password = 'a long e2e passphrase';

  // Register: the new player lands on the main menu with the "verify your email" banner.
  await page.goto('/register');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(`We sent a link to ${email}`)).toBeVisible();

  // Log out again so verification and login are exercised separately.
  await page.getByRole('button', { name: /Log out/ }).click();
  await expect(page).toHaveURL(/\/login$/);

  // Open the link from the email in a fresh browser context (as if on another device).
  const text = await waitForEmail(request, email);
  const link = /https?:\/\/\S+\/verify-email\?token=[A-Za-z0-9_-]+/.exec(text)?.[0];
  expect(link, 'verification link in the email').toBeTruthy();
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(link!);
  await expect(otherPage.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  await expect(otherPage).not.toHaveURL(/token=/);
  await other.close();

  // Log in with the username.
  await page.getByLabel('Email or username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();

  // Main menu, without the banner once verified.
  await expect(page.getByTestId('play-button')).toBeVisible();
  await expect(page.getByText('Please verify your email.')).toHaveCount(0);

  // A code that can't exist is refused on the spot.
  await page.getByTestId('menu-join').click();
  await page.getByTestId('menu-join-code').fill('12');
  await page.getByTestId('menu-join-submit').click();
  await expect(page.getByText(/Room codes are 5 letters/)).toBeVisible();

  // Create a room and practise alone: the canvas renders and the round runs, without a clock.
  await page.getByTestId('play-button').click();
  await expect(page).toHaveURL(/\/online$/);
  await page.getByTestId('create-name').fill('Practice');
  await page.getByTestId('create-submit').click();
  await waitForRoom(page);
  const world = page.getByTestId('world');
  await expect(world.locator('canvas')).toBeVisible();
  await page.getByTestId('practice').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('time-left')).toHaveText(/^00:/);
  await expect(page.locator('[data-objective="power"]')).toHaveAttribute('data-done', 'false');

  const canvasSize = await world.locator('canvas').evaluate((canvas: HTMLCanvasElement) => ({
    width: canvas.width,
    height: canvas.height,
  }));
  expect(canvasSize.width).toBeGreaterThan(0);
  expect(canvasSize.height).toBeGreaterThan(0);
});
