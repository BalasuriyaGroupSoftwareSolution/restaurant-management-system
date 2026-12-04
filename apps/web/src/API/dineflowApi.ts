import { TENANT_HEADER } from '@dineflow/shared-types';
import { API_URL } from '../constants';
import { APIMethods } from './ApiMethods';

/** An API error with the server's message, ready to show to the user. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

/**
 * Calls a DineFlow API route. Pass tenantId for every tenant-scoped route:
 * it goes in the x-dineflow-tenant header, and the API checks the user
 * really works for that tenant.
 */
export async function dfApi<T>(method: Method, path: string, tenantId?: string | null, body?: object): Promise<T> {
  const headers: Record<string, string> = tenantId ? { [TENANT_HEADER]: tenantId } : {};
  const url = API_URL + path;
  const response =
    method === 'get'
      ? await APIMethods.get(url, headers)
      : await APIMethods[method](url, headers, body ?? {});
  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const message = (data as { message?: string | string[] } | null)?.message;
    throw new ApiError(response.status, Array.isArray(message) ? message.join('. ') : message || response.statusText);
  }
  return data as T;
}
