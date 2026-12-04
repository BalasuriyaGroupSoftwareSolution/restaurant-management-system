export const AuthProvider = {
  LOCAL: 'local',
  GOOGLE: 'google',
  FACEBOOK: 'facebook',
  GITHUB: 'github',
} as const;

export type AuthProvider = (typeof AuthProvider)[keyof typeof AuthProvider];

export const AccountStatus = {
  PENDING: 'Pending',
  ACTIVE: 'Active',
  DELETED: 'Deleted',
} as const;

export type AccountStatus = (typeof AccountStatus)[keyof typeof AccountStatus];
