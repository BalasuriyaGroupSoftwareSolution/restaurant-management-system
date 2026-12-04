import { API_URL } from '../../../constants';

export function getOAuthLoginUrl(provider: 'google' | 'facebook' | 'github'): string {
  const origin = window.location.origin;
  const isDev = import.meta.env.VITE_DEV_MODE === 'true';
  const entryPath = isDev
    ? window.location.pathname.startsWith('/_Pages/Portal')
      ? '/_Pages/Portal'
      : '/_Pages/Website'
    : '';

  const params = new URLSearchParams();
  params.set('origin', origin);
  if (entryPath) {
    params.set('entryPath', entryPath);
  }

  return `${API_URL}/auth/${provider}?${params.toString()}`;
}
