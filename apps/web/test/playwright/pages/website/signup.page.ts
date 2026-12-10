import { expect, type Locator, type Page } from '@playwright/test';
import type { SignupData } from '../../data/users';

export class WebsiteSignupPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly firstNameInput: Locator;
  readonly lastNameInput: Locator;
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly signInLink: Locator;
  readonly errorMessage: Locator;
  readonly successMessage: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole('heading', { name: 'Create your account' });
    this.firstNameInput = page.locator('#firstName');
    this.lastNameInput = page.locator('#lastName');
    this.emailInput = page.locator('#email');
    this.passwordInput = page.locator('#password');
    this.submitButton = page.getByRole('button', { name: 'Sign Up' });
    this.signInLink = page.getByRole('link', { name: 'Sign in' });
    this.errorMessage = page.locator('.alert-error');
    this.successMessage = page.locator('.alert-success');
  }

  async goto() {
    await this.page.goto('signup');
    await expect(this.heading).toBeVisible();
  }

  async fillForm(data: SignupData) {
    await this.firstNameInput.fill(data.firstName);
    await this.lastNameInput.fill(data.lastName);
    await this.emailInput.fill(data.email);
    await this.passwordInput.fill(data.password);
  }

  async signup(data: SignupData) {
    await this.fillForm(data);
    await this.submitButton.click();
  }

  async goToLogin() {
    await this.signInLink.click();
  }

  async expectError(message?: string | RegExp) {
    await expect(this.errorMessage).toBeVisible();
    if (message) {
      await expect(this.errorMessage).toContainText(message);
    }
  }

  async expectSuccess(message?: string | RegExp) {
    await expect(this.successMessage).toBeVisible();
    if (message) {
      await expect(this.successMessage).toContainText(message);
    }
  }
}
