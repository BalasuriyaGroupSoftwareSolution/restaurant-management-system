import { test, expect } from '../../fixtures/test';

test.describe('Website front page', () => {
  test('shows DineFlow and links to the back office @smoke', async ({ page }) => {
    await page.goto('./');

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start free trial' }).first()).toBeVisible();
  });

  test('Sign in opens the back office sign-in page', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('link', { name: 'Sign in' }).first().click();

    await expect(page).toHaveURL(/_Pages\/Portal\/login|\/login/);
    await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  });
});
