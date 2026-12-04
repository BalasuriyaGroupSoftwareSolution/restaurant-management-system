import { updateCachedClientIp } from '../Utils/globalToastConfig';

export class APIMethods {
  static errorHandler: ((status: number) => Promise<boolean>) | null = null;

  private static async apiRequest(
    method: string,
    url: string,
    headers: Record<string, string>,
    body: object = {},
    skipAuthHandler = false,
  ): Promise<Response> {
    const options: RequestInit = {
      method: method,
      headers: { ...headers },
      credentials: 'include',
    };

    if (method !== 'GET') {
      if (APIMethods.containsFile(body)) {
        let formData: FormData;
        if (body instanceof FormData) {
          formData = body;
        } else {
          formData = APIMethods.toFormData(body as Record<string, unknown>);
        }
        const newHeaders = { ...headers };
        delete newHeaders['Content-Type'];
        options.headers = newHeaders;
        options.body = formData;
      } else {
        options.headers = {
          'Content-Type': 'application/json',
          ...headers,
        };
        options.body = JSON.stringify(body);
      }
    }

    let response = await fetch(url, options);

    const clientIp = response.headers.get('x-client-ip');
    if (clientIp) {
      updateCachedClientIp(clientIp);
    }

    if (
      this.errorHandler &&
      !skipAuthHandler &&
      (response.status === 401 || response.status === 403)
    ) {
      const refreshSucceeded = await this.errorHandler(response.status);
      if (refreshSucceeded) {
        response = await fetch(url, options);
        const retryClientIp = response.headers.get('x-client-ip');
        if (retryClientIp) {
          updateCachedClientIp(retryClientIp);
        }
      }
    }

    return response;
  }

  public static get(
    url: string,
    headers: Record<string, string> = {},
    queryParams?: Record<string, unknown>,
    skipAuthHandler = false,
  ): Promise<Response> {
    const queryString = this.buildQueryString(queryParams);
    const fullUrl = `${url}${queryString}`;
    return this.apiRequest('GET', fullUrl, headers, {}, skipAuthHandler);
  }

  public static post(
    url: string,
    headers: Record<string, string> = {},
    data: object = {},
    skipAuthHandler = false,
  ): Promise<Response> {
    return this.apiRequest('POST', url, headers, data, skipAuthHandler);
  }

  public static patch(
    url: string,
    headers: Record<string, string> = {},
    data: object = {},
    skipAuthHandler = false,
  ): Promise<Response> {
    return this.apiRequest('PATCH', url, headers, data, skipAuthHandler);
  }

  public static delete(
    url: string,
    headers: Record<string, string> = {},
    data?: object,
    skipAuthHandler = false,
  ): Promise<Response> {
    return this.apiRequest('DELETE', url, headers, data ?? {}, skipAuthHandler);
  }

  public static put(
    url: string,
    headers: Record<string, string> = {},
    data: object = {},
    skipAuthHandler = false,
  ): Promise<Response> {
    return this.apiRequest('PUT', url, headers, data, skipAuthHandler);
  }

  private static containsFile(value: unknown): boolean {
    if (value instanceof File || value instanceof Blob || value instanceof FormData) {
      return true;
    }

    if (Array.isArray(value)) {
      return value.some((item) => this.containsFile(item));
    }

    if (typeof value === 'object' && value !== null) {
      return Object.values(value).some((item) => this.containsFile(item));
    }

    return false;
  }

  private static toFormData(
    obj: Record<string, unknown>,
    form: FormData = new FormData(),
    namespace = '',
  ): FormData {
    for (const key in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;

      const value = obj[key];
      const formKey = namespace ? `${namespace}[${key}]` : key;

      if (value instanceof File || value instanceof Blob) {
        form.append(formKey, value);
      } else if (Array.isArray(value)) {
        value.forEach((item, index) => {
          const isFile = item instanceof File || item instanceof Blob;
          const isObject = typeof item === 'object' && item !== null;

          let itemKey: string;
          if (isFile) {
            itemKey = `${formKey}`;
          } else if (isObject) {
            itemKey = `${formKey}[${index}]`;
          } else {
            itemKey = `${formKey}[]`;
          }

          if (isFile) {
            form.append(itemKey, item);
          } else if (isObject) {
            this.toFormData(item as Record<string, unknown>, form, itemKey);
          } else if (item !== undefined) {
            form.append(itemKey, String(item));
          }
        });
      } else if (typeof value === 'object' && value !== null) {
        this.toFormData(value as Record<string, unknown>, form, formKey);
      } else if (value !== undefined) {
        form.append(formKey, String(value));
      }
    }

    return form;
  }

  private static buildQueryString(params?: Record<string, unknown>): string {
    if (!params) return '';

    const searchParams = new URLSearchParams();

    Object.entries(params).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach((v) => searchParams.append(key, String(v)));
      } else if (value !== undefined && value !== null) {
        searchParams.append(key, String(value));
      }
    });

    const qs = searchParams.toString();
    return qs ? `?${qs}` : '';
  }
}
