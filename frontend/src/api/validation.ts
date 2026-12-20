import { ApiError } from './errors';
import type {
  CommentRead,
  MembershipRead,
  PaginatedResponse,
  ProjectRead,
  SprintRead,
  TaskActivityLogRead,
  TaskRead,
  UserRead,
} from '../types/api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidShape(endpoint: string, reason: string, raw: unknown): never {
  throw new ApiError(502, `Invalid response shape from ${endpoint}: ${reason}`, {}, raw);
}

/**
 * Validates the backend paginated envelope `{ items, total, limit, offset }`
 * and each item within `items`.
 */
export function validatePaginatedResponse<T>(
  raw: unknown,
  endpoint: string,
  validateItem: (item: unknown, index: number, endpoint: string) => T,
): PaginatedResponse<T> {
  if (!isRecord(raw)) {
    invalidShape(endpoint, 'expected a paginated object {items, total, limit, offset}', raw);
  }
  if (!Array.isArray(raw.items)) {
    invalidShape(endpoint, 'expected "items" to be an array', raw);
  }
  if (typeof raw.total !== 'number' || !Number.isInteger(raw.total) || raw.total < 0) {
    invalidShape(endpoint, 'expected "total" to be a non-negative integer', raw);
  }
  if (typeof raw.limit !== 'number' || !Number.isInteger(raw.limit) || raw.limit < 1) {
    invalidShape(endpoint, 'expected "limit" to be a positive integer', raw);
  }
  if (typeof raw.offset !== 'number' || !Number.isInteger(raw.offset) || raw.offset < 0) {
    invalidShape(endpoint, 'expected "offset" to be a non-negative integer', raw);
  }

  const items = raw.items.map((item, index) => validateItem(item, index, endpoint));
  return {
    items,
    total: raw.total,
    limit: raw.limit,
    offset: raw.offset,
  };
}

/**
 * Validates a `UserRead` payload returned by `GET /users/me`.
 */
export function validateUserRead(raw: unknown, endpoint = '/users/me'): UserRead {
  if (!isRecord(raw)) {
    invalidShape(endpoint, 'expected user object', raw);
  }
  if (
    typeof raw.id !== 'number' ||
    !Number.isInteger(raw.id) ||
    typeof raw.email !== 'string' ||
    typeof raw.name !== 'string' ||
    typeof raw.is_active !== 'boolean' ||
    typeof raw.is_superuser !== 'boolean' ||
    typeof raw.is_verified !== 'boolean'
  ) {
    invalidShape(endpoint, 'missing or invalid UserRead fields', raw);
  }
  return raw as unknown as UserRead;
}

export function validateProjectRead(
  item: unknown,
  index: number,
  endpoint: string,
): ProjectRead {
  if (!isRecord(item)) {
    invalidShape(endpoint, `items[${index}] must be an object`, item);
  }
  if (
    typeof item.id !== 'number' ||
    typeof item.name !== 'string' ||
    typeof item.description !== 'string' ||
    typeof item.created_at !== 'string' ||
    typeof item.updated_at !== 'string'
  ) {
    invalidShape(endpoint, `items[${index}] has missing or invalid ProjectRead fields`, item);
  }
  if (
    'archived_at' in item &&
    item.archived_at !== null &&
    item.archived_at !== undefined &&
    typeof item.archived_at !== 'string'
  ) {
    invalidShape(endpoint, `items[${index}].archived_at must be a string or null`, item);
  }
  return item as unknown as ProjectRead;
}

export function validateMembershipRead(
  item: unknown,
  index: number,
  endpoint: string,
): MembershipRead {
  if (!isRecord(item)) {
    invalidShape(endpoint, `items[${index}] must be an object`, item);
  }
  if (
    typeof item.id !== 'number' ||
    typeof item.project_id !== 'number' ||
    typeof item.user_id !== 'number' ||
    (item.role !== 'manager' && item.role !== 'team_member') ||
    typeof item.email !== 'string' ||
    typeof item.name !== 'string'
  ) {
    invalidShape(endpoint, `items[${index}] has missing or invalid MembershipRead fields`, item);
  }
  return item as unknown as MembershipRead;
}

export function validateTaskRead(
  item: unknown,
  index: number,
  endpoint: string,
): TaskRead {
  if (!isRecord(item)) {
    invalidShape(endpoint, `items[${index}] must be an object`, item);
  }
  if (typeof item.id !== 'number' || typeof item.title !== 'string') {
    invalidShape(endpoint, `items[${index}] has missing or invalid TaskRead fields`, item);
  }
  if (
    ('project_id' in item && typeof item.project_id !== 'number') ||
    ('status' in item && typeof item.status !== 'string') ||
    ('priority' in item && typeof item.priority !== 'string') ||
    ('created_by' in item && typeof item.created_by !== 'number') ||
    ('created_at' in item && typeof item.created_at !== 'string') ||
    ('updated_at' in item && typeof item.updated_at !== 'string')
  ) {
    invalidShape(endpoint, `items[${index}] has invalid TaskRead field types`, item);
  }
  return item as unknown as TaskRead;
}

const VALID_ACTIVITY_ACTIONS = new Set(['CREATED', 'MODIFIED', 'ASSIGNED', 'DELETED']);

export function validateTaskActivityLogRead(
  item: unknown,
  index: number,
  endpoint: string,
): TaskActivityLogRead {
  if (!isRecord(item)) {
    invalidShape(endpoint, `items[${index}] must be an object`, item);
  }
  if (
    typeof item.id !== 'number' ||
    typeof item.task_id !== 'number' ||
    typeof item.action !== 'string' ||
    !VALID_ACTIVITY_ACTIONS.has(item.action) ||
    typeof item.created_at !== 'string' ||
    (item.actor_name !== null && typeof item.actor_name !== 'string') ||
    (item.changes !== null && !isRecord(item.changes))
  ) {
    invalidShape(
      endpoint,
      `items[${index}] has missing or invalid TaskActivityLogRead fields`,
      item,
    );
  }
  return item as unknown as TaskActivityLogRead;
}

export function validateSprintRead(
  item: unknown,
  index: number,
  endpoint: string,
): SprintRead {
  if (!isRecord(item)) {
    invalidShape(endpoint, `items[${index}] must be an object`, item);
  }
  if (
    typeof item.id !== 'number' ||
    typeof item.project_id !== 'number' ||
    typeof item.name !== 'string' ||
    typeof item.created_at !== 'string'
  ) {
    invalidShape(endpoint, `items[${index}] has missing or invalid SprintRead fields`, item);
  }
  return item as unknown as SprintRead;
}

export function validateCommentRead(
  item: unknown,
  index: number,
  endpoint: string,
): CommentRead {
  if (!isRecord(item)) {
    invalidShape(endpoint, `items[${index}] must be an object`, item);
  }
  if (
    typeof item.id !== 'number' ||
    typeof item.task_id !== 'number' ||
    typeof item.author_id !== 'number' ||
    typeof item.body !== 'string' ||
    typeof item.author_name !== 'string' ||
    typeof item.reply_count !== 'number'
  ) {
    invalidShape(endpoint, `items[${index}] has missing or invalid CommentRead fields`, item);
  }
  return item as unknown as CommentRead;
}
