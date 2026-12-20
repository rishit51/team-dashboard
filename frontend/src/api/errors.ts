export class ApiError extends Error {
  status: number;
  detail: string;
  fieldErrors: Record<string, string>;
  raw: unknown;

  constructor(
    status: number,
    detail: string,
    fieldErrors: Record<string, string> = {},
    raw: unknown = null,
  ) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.fieldErrors = fieldErrors;
    this.raw = raw;
  }
}

const AUTH_ERROR_MAP: Record<string, string> = {
  LOGIN_BAD_CREDENTIALS: 'Invalid email or password.',
  LOGIN_USER_NOT_VERIFIED: 'This account is not verified.',
  REGISTER_USER_ALREADY_EXISTS: 'An account with this email already exists.',
  REGISTER_INVALID_PASSWORD: 'Password does not meet requirements.',
  UPDATE_USER_INVALID_PASSWORD: 'Password does not meet requirements.',
};

interface ValidationIssue {
  loc?: Array<string | number>;
  msg?: string;
}

export function parseApiErrorPayload(status: number, payload: unknown): {
  detail: string;
  fieldErrors: Record<string, string>;
} {
  if (status === 401) {
    if (
      payload &&
      typeof payload === 'object' &&
      'detail' in payload &&
      typeof (payload as { detail: unknown }).detail === 'string'
    ) {
      const d = (payload as { detail: string }).detail;
      return {
        detail: AUTH_ERROR_MAP[d] ?? d,
        fieldErrors: {},
      };
    }
    return {
      detail: 'Your session has expired. Please sign in again.',
      fieldErrors: {},
    };
  }

  if (payload && typeof payload === 'object' && 'detail' in payload) {
    const detailVal = (payload as { detail: unknown }).detail;

    if (typeof detailVal === 'string') {
      return {
        detail: AUTH_ERROR_MAP[detailVal] ?? detailVal,
        fieldErrors: {},
      };
    }

    if (detailVal && typeof detailVal === 'object' && !Array.isArray(detailVal)) {
      const obj = detailVal as { code?: string; reason?: string };
      if (obj.reason) {
        return { detail: obj.reason, fieldErrors: {} };
      }
      if (obj.code && AUTH_ERROR_MAP[obj.code]) {
        return { detail: AUTH_ERROR_MAP[obj.code]!, fieldErrors: {} };
      }
    }

    if (Array.isArray(detailVal)) {
      const fieldErrors: Record<string, string> = {};
      const messages: string[] = [];
      for (const item of detailVal as ValidationIssue[]) {
        const msg = typeof item?.msg === 'string' ? item.msg : 'Invalid value';
        const loc = Array.isArray(item?.loc) ? item.loc : [];
        const fieldPart = loc[loc.length - 1];
        if (typeof fieldPart === 'string' && fieldPart !== 'body') {
          fieldErrors[fieldPart] = msg;
          messages.push(`${fieldPart}: ${msg}`);
        } else {
          messages.push(msg);
        }
      }
      return {
        detail: messages.length > 0 ? messages.join('; ') : 'Validation error.',
        fieldErrors,
      };
    }
  }

  if (status === 403) {
    return { detail: 'You do not have permission to perform this action.', fieldErrors: {} };
  }
  if (status === 404) {
    return { detail: 'The requested resource was not found.', fieldErrors: {} };
  }
  if (status === 409) {
    return { detail: 'This action conflicts with existing data.', fieldErrors: {} };
  }
  if (status === 422) {
    return { detail: 'Please check the submitted fields and try again.', fieldErrors: {} };
  }
  return {
    detail: `Request failed (HTTP ${status}).`,
    fieldErrors: {},
  };
}

export function getErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (error instanceof ApiError) {
    return error.detail;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
