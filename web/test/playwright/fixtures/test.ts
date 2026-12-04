import { test as base } from '@playwright/test';
import { WebsiteLoginPage } from '../pages/website/login.page';
import { WebsiteSignupPage } from '../pages/website/signup.page';

/**
 * Fixture-augmented test runner.
 * Tests import `test` and `expect` from this file instead of `@playwright/test`.
 */
type Fixtures = {
  loginPage: WebsiteLoginPage;
  signupPage: WebsiteSignupPage;
};

export const test = base.extend<Fixtures>({
  loginPage: async ({ page }, use) => use(new WebsiteLoginPage(page)),
  signupPage: async ({ page }, use) => use(new WebsiteSignupPage(page)),
});

export { expect } from '@playwright/test';
