import { test, expect } from '../../fixtures/test';
import { testUsers } from '../../data/users';

test.describe('Website Signup', () => {
  test('should display all signup form elements @smoke', async ({ signupPage }) => {
    await signupPage.goto();

    await expect(signupPage.heading).toBeVisible();
    await expect(signupPage.firstNameInput).toBeVisible();
    await expect(signupPage.lastNameInput).toBeVisible();
    await expect(signupPage.emailInput).toBeVisible();
    await expect(signupPage.passwordInput).toBeVisible();
    await expect(signupPage.submitButton).toBeVisible();
    await expect(signupPage.signInLink).toBeVisible();
  });

  test('should navigate to login page when clicking Sign in link', async ({ page, signupPage }) => {
    await signupPage.goto();
    await signupPage.goToLogin();

    await expect(page).toHaveURL(/.*login/);
  });

  test('should successfully register a new user or display verification message', async ({ signupPage }) => {
    await signupPage.goto();
    const candidate = testUsers.newCandidate();

    await signupPage.signup(candidate);

    // Depending on backend email-verification setting, expect success banner or navigation
    await signupPage.expectSuccess(/created successfully|check your email/i);
  });
});
