import type { SprintRead, SprintStatus, TaskRead } from '../types/api';

/** Returns local calendar date as YYYY-MM-DD */
export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function deriveSprintStatus(sprint: Pick<SprintRead, 'start_date' | 'end_date'>): SprintStatus {
  if (!sprint.start_date || !sprint.end_date) {
    return 'unscheduled';
  }
  const today = getLocalTodayIso();
  if (sprint.end_date < today) {
    return 'completed';
  }
  if (sprint.start_date > today) {
    return 'upcoming';
  }
  return 'active';
}

export function isTaskOverdue(task: Pick<TaskRead, 'due_date' | 'status'>): boolean {
  if (!task.due_date) return false;
  if (task.status === 'DONE' || task.status === 'CANCELLED') return false;
  return task.due_date < getLocalTodayIso();
}

export function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const datePart = isoDate.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return isoDate;
  const [, yearStr, monthStr, dayStr] = match;
  const dt = new Date(Number(yearStr), Number(monthStr) - 1, Number(dayStr));
  return dt.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: Number(yearStr) !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

export function formatDateRange(start: string | null, end: string | null): string {
  if (!start || !end) return 'Unscheduled';
  return `${formatShortDate(start)} – ${formatShortDate(end)}`;
}

/**
 * Backend stores naive UTC timestamps (e.g. datetime.utcnow()) without 'Z' in some models.
 * Normalize ISO timestamps missing a timezone offset as UTC before formatting locally.
 */
export function parseApiTimestamp(ts: string): Date {
  const hasZone = /([Zz]|[+-]\d{2}:?\d{2})$/.test(ts);
  return new Date(hasZone ? ts : `${ts}Z`);
}

export function formatDateTime(ts: string | null | undefined): string {
  if (!ts) return '';
  const dt = parseApiTimestamp(ts);
  if (Number.isNaN(dt.getTime())) return ts;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeTime(ts: string | null | undefined): string {
  if (!ts) return '';
  const dt = parseApiTimestamp(ts);
  if (Number.isNaN(dt.getTime())) return ts;
  const diffSeconds = Math.round((Date.now() - dt.getTime()) / 1000);
  if (Math.abs(diffSeconds) < 45) return 'Just now';
  const diffMinutes = Math.round(diffSeconds / 60);
  if (Math.abs(diffMinutes) < 60) {
    return diffMinutes > 0 ? `${diffMinutes}m ago` : `in ${-diffMinutes}m`;
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) {
    return diffHours > 0 ? `${diffHours}h ago` : `in ${-diffHours}h`;
  }
  const diffDays = Math.round(diffHours / 24);
  if (Math.abs(diffDays) < 7) {
    return diffDays > 0 ? `${diffDays}d ago` : `in ${-diffDays}d`;
  }
  return formatDateTime(ts);
}
