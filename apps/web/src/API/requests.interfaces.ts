export interface LoginParams {
  userEmail: string;
  password: string;
  captchaToken?: string;
}

export interface CreateUserParams {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

export interface UpdateUserParams {
  firstName?: string;
  lastName?: string;
  profilePic?: File | null;
}

export interface ForgotPasswordParams {
  email: string;
  captchaToken?: string;
}

export interface ResetPasswordParams {
  token: string;
  newPassword: string;
}

export interface ChangePasswordParams {
  currentPassword: string;
  newPassword: string;
}

export interface ResendVerificationParams {
  email: string;
}

export interface VerifyEmailParams {
  token: string;
}
