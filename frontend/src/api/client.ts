import { API_BASE_URL } from './config';
import { ApiError, parseApiErrorPayload } from './errors';

type TokenGetter = () => string | null;
type UnauthorizedHandler = () => void;

let getToken: TokenGetter = () => null;
let onUnauthorized: UnauthorizedHandler = () => {};

export function configureApiClient(handlers: {
  getToken: TokenGetter;
  onUnauthorized: UnauthorizedHandler;
}) {
  getToken = handlers.getToken;
  onUnauthorized = handlers.onUnauthorized;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  handleUnauthorized?: boolean;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    headers = {},
    skipAuth = false,
    handleUnauthorized = true,
    signal,
  } = options;

  const finalHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };

  if (!skipAuth) {
    const token = getToken();
    if (token) {
      finalHeaders.Authorization = `Bearer ${token}`;
    }
  }

  let encodedBody: BodyInit | undefined;
  if (body instanceof URLSearchParams) {
    encodedBody = body;
    if (!finalHeaders['Content-Type']) {
      finalHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
    }
  } else if (body !== undefined) {
    encodedBody = JSON.stringify(body);
    if (!finalHeaders['Content-Type']) {
      finalHeaders['Content-Type'] = 'application/json';
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: finalHeaders,
    body: encodedBody,
    signal,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  let parsed: unknown = null;
  if (contentType.includes('application/json')) {
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
  } else {
    try {
      const text = await response.text();
      parsed = text ? { detail: text } : null;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && handleUnauthorized) {
      onUnauthorized();
    }
    const { detail, fieldErrors } = parseApiErrorPayload(response.status, parsed);
    throw new ApiError(response.status, detail, fieldErrors, parsed);
  }

  return parsed as T;
}
