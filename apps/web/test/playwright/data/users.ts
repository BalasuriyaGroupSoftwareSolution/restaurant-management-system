export interface Credentials {
  email: string;
  password: string;
}

export interface SignupData extends Credentials {
  firstName: string;
  lastName: string;
}

export const testUsers = {
  admin: {
    email: 'admin@balasuriya-software.com',
    password: 'Password123!',
  },
  newCandidate: (): SignupData => ({
    firstName: 'Test',
    lastName: 'User',
    email: `test-${Date.now()}@example.com`,
    password: 'Password123!',
  }),
};
