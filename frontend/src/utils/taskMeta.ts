import type { SprintStatus, TaskPriority, TaskStatus, UserRole } from '../types/api';

export const TASK_STATUSES: readonly TaskStatus[] = [
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'BLOCKED',
  'DONE',
  'CANCELLED',
];

export const TASK_PRIORITIES: readonly TaskPriority[] = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
];

export const TASK_STATUS_META: Record<
  TaskStatus,
  { label: string; shortLabel: string; bgVar: string; fgVar: string }
> = {
  TODO: {
    label: 'To Do',
    shortLabel: 'To Do',
    bgVar: 'var(--status-todo-bg)',
    fgVar: 'var(--status-todo-fg)',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    shortLabel: 'In Progress',
    bgVar: 'var(--status-progress-bg)',
    fgVar: 'var(--status-progress-fg)',
  },
  IN_REVIEW: {
    label: 'In Review',
    shortLabel: 'In Review',
    bgVar: 'var(--status-review-bg)',
    fgVar: 'var(--status-review-fg)',
  },
  BLOCKED: {
    label: 'Blocked',
    shortLabel: 'Blocked',
    bgVar: 'var(--status-blocked-bg)',
    fgVar: 'var(--status-blocked-fg)',
  },
  DONE: {
    label: 'Done',
    shortLabel: 'Done',
    bgVar: 'var(--status-done-bg)',
    fgVar: 'var(--status-done-fg)',
  },
  CANCELLED: {
    label: 'Cancelled',
    shortLabel: 'Cancelled',
    bgVar: 'var(--status-cancelled-bg)',
    fgVar: 'var(--status-cancelled-fg)',
  },
};

export const TASK_PRIORITY_META: Record<
  TaskPriority,
  { label: string; bgVar: string; fgVar: string; rank: number }
> = {
  LOW: {
    label: 'Low',
    bgVar: 'var(--priority-low-bg)',
    fgVar: 'var(--priority-low-fg)',
    rank: 1,
  },
  MEDIUM: {
    label: 'Medium',
    bgVar: 'var(--priority-medium-bg)',
    fgVar: 'var(--priority-medium-fg)',
    rank: 2,
  },
  HIGH: {
    label: 'High',
    bgVar: 'var(--priority-high-bg)',
    fgVar: 'var(--priority-high-fg)',
    rank: 3,
  },
  CRITICAL: {
    label: 'Critical',
    bgVar: 'var(--priority-critical-bg)',
    fgVar: 'var(--priority-critical-fg)',
    rank: 4,
  },
};

export const SPRINT_STATUS_META: Record<
  SprintStatus,
  { label: string; bgVar: string; fgVar: string }
> = {
  active: {
    label: 'Active',
    bgVar: 'var(--status-progress-bg)',
    fgVar: 'var(--status-progress-fg)',
  },
  upcoming: {
    label: 'Upcoming',
    bgVar: 'var(--status-review-bg)',
    fgVar: 'var(--status-review-fg)',
  },
  completed: {
    label: 'Completed',
    bgVar: 'var(--status-done-bg)',
    fgVar: 'var(--status-done-fg)',
  },
  unscheduled: {
    label: 'Unscheduled',
    bgVar: 'var(--status-todo-bg)',
    fgVar: 'var(--status-todo-fg)',
  },
};

export const ROLE_META: Record<UserRole, { label: string }> = {
  manager: { label: 'Manager' },
  team_member: { label: 'Team Member' },
};
