import { test, expect } from '../../fixtures/test';
import { testUsers } from '../../data/users';

test.describe('Website Login', () => {
  test('should display all login form elements @smoke', async ({ loginPage }) => {
    await loginPage.goto();

    await expect(loginPage.heading).toBeVisible();
    await expect(loginPage.emailInput).toBeVisible();
    await expect(loginPage.passwordInput).toBeVisible();
    await expect(loginPage.submitButton).toBeVisible();
    await expect(loginPage.createAccountLink).toBeVisible();
    await expect(loginPage.forgotPasswordLink).toBeVisible();
  });

  test('should navigate to signup page when clicking Create account', async ({ page, loginPage }) => {
    await loginPage.goto();
    await loginPage.goToSignup();

    await expect(page).toHaveURL(/.*signup/);
  });

  test('should show error when submitting invalid credentials', async ({ loginPage }) => {
    await loginPage.goto();
    await loginPage.login({
      email: 'nonexistent-user@example.com',
      password: 'WrongPassword123!',
    });

    await loginPage.expectError(/invalid|failed/i);
  });
});
