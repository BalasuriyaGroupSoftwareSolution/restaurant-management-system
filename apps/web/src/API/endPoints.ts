export const EndPoints = {
  AUTH: () => {
    return `/auth`;
  },

  LOGIN: () => {
    return EndPoints.AUTH() + `/login`;
  },

  LOGOUT: () => {
    return EndPoints.AUTH() + `/logout`;
  },

  REFRESH: () => {
    return EndPoints.AUTH() + `/refresh`;
  },

  PROFILE: () => {
    return EndPoints.AUTH() + `/profile`;
  },

  FORGOT_PASSWORD: () => {
    return EndPoints.AUTH() + `/forgot-password`;
  },

  RESET_PASSWORD: () => {
    return EndPoints.AUTH() + `/reset-password`;
  },

  CHANGE_PASSWORD: () => {
    return EndPoints.AUTH() + `/change-password`;
  },

  VERIFY_EMAIL: () => {
    return EndPoints.AUTH() + `/verify-email`;
  },

  RESEND_VERIFICATION: () => {
    return EndPoints.AUTH() + `/resend-verification`;
  },

  // Multi-Device Session Endpoints
  SESSIONS: () => {
    return EndPoints.AUTH() + `/sessions`;
  },

  SESSION_BY_ID: (sid: string) => {
    return EndPoints.SESSIONS() + `/${encodeURIComponent(sid)}`;
  },

  REVOKE_OTHER_SESSIONS: () => {
    return EndPoints.SESSIONS();
  },

  // User Endpoints
  USERS: () => {
    return `/user`;
  },

  SIGNUP: () => {
    return EndPoints.USERS();
  },

  USER_BY_ID: (id: string) => {
    return EndPoints.USERS() + `/${encodeURIComponent(id)}`;
  },

  // Media Endpoints
  MEDIA: () => {
    return `/media`;
  },

  MEDIA_UPLOAD: () => {
    return EndPoints.MEDIA() + `/upload`;
  },

  MEDIA_BY_ID: (id: string) => {
    return EndPoints.MEDIA() + `/${encodeURIComponent(id)}`;
  },
};
