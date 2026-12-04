export enum AuthProvider {
  Local = 'local',
  Google = 'google',
  Facebook = 'facebook',
  GitHub = 'github',
}

export type OAuthProvider = Exclude<AuthProvider, AuthProvider.Local>;
