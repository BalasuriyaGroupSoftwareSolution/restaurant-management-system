import { API_URL } from '../constants';
import { EndPoints } from './endPoints';
import { APIMethods } from './ApiMethods';
import type {
  LoginParams,
  CreateUserParams,
  UpdateUserParams,
  ForgotPasswordParams,
  ResetPasswordParams,
  ChangePasswordParams,
  ResendVerificationParams,
  VerifyEmailParams,
} from './requests.interfaces';

export class APIManager {
  static login(params: LoginParams, skipAuthHandler = true): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.LOGIN(), {}, params, skipAuthHandler);
  }

  static signup(params: CreateUserParams, skipAuthHandler = true): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.SIGNUP(), {}, params, skipAuthHandler);
  }

  static logout(skipAuthHandler = true): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.LOGOUT(), {}, {}, skipAuthHandler);
  }

  static refresh(skipAuthHandler = true): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.REFRESH(), {}, {}, skipAuthHandler);
  }

  static getProfile(skipAuthHandler = false): Promise<Response> {
    return APIMethods.get(API_URL + EndPoints.PROFILE(), {}, undefined, skipAuthHandler);
  }

  static forgotPassword(params: ForgotPasswordParams, skipAuthHandler = true): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.FORGOT_PASSWORD(), {}, params, skipAuthHandler);
  }

  static resetPassword(params: ResetPasswordParams, skipAuthHandler = true): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.RESET_PASSWORD(), {}, params, skipAuthHandler);
  }

  static changePassword(params: ChangePasswordParams, skipAuthHandler = false): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.CHANGE_PASSWORD(), {}, params, skipAuthHandler);
  }

  static verifyEmail(params: VerifyEmailParams, skipAuthHandler = true): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.VERIFY_EMAIL(), {}, params, skipAuthHandler);
  }

  static resendVerification(params: ResendVerificationParams, skipAuthHandler = true): Promise<Response> {
    return APIMethods.post(API_URL + EndPoints.RESEND_VERIFICATION(), {}, params, skipAuthHandler);
  }

  static getSessions(skipAuthHandler = false): Promise<Response> {
    return APIMethods.get(API_URL + EndPoints.SESSIONS(), {}, undefined, skipAuthHandler);
  }

  static revokeSession(sid: string, skipAuthHandler = false): Promise<Response> {
    return APIMethods.delete(API_URL + EndPoints.SESSION_BY_ID(sid), {}, undefined, skipAuthHandler);
  }

  static revokeOtherSessions(skipAuthHandler = false): Promise<Response> {
    return APIMethods.delete(API_URL + EndPoints.REVOKE_OTHER_SESSIONS(), {}, undefined, skipAuthHandler);
  }

  static updateUser(id: string, params: UpdateUserParams, skipAuthHandler = false): Promise<Response> {
    return APIMethods.patch(API_URL + EndPoints.USER_BY_ID(id), {}, params, skipAuthHandler);
  }

  static getUser(id: string, skipAuthHandler = false): Promise<Response> {
    return APIMethods.get(API_URL + EndPoints.USER_BY_ID(id), {}, undefined, skipAuthHandler);
  }

  // Media API Methods
  static uploadMedia(file: File, skipAuthHandler = false): Promise<Response> {
    const formData = new FormData();
    formData.append('file', file);
    return APIMethods.post(API_URL + EndPoints.MEDIA_UPLOAD(), {}, formData, skipAuthHandler);
  }

  static getMyMedia(skipAuthHandler = false): Promise<Response> {
    return APIMethods.get(API_URL + EndPoints.MEDIA(), {}, undefined, skipAuthHandler);
  }

  static deleteMedia(id: string, skipAuthHandler = false): Promise<Response> {
    return APIMethods.delete(API_URL + EndPoints.MEDIA_BY_ID(id), {}, undefined, skipAuthHandler);
  }
}
