import {
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Ban,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock,
  Eye,
  Flame,
  PlayCircle,
  Shield,
  User,
} from 'lucide-react';
import type { SprintStatus, TaskPriority, TaskStatus, UserRole } from '../../types/api';
import { ROLE_META, SPRINT_STATUS_META, TASK_PRIORITY_META, TASK_STATUS_META } from '../../utils/taskMeta';
import './ui.css';

export function TaskStatusPill({ status }: { status: TaskStatus }) {
  const meta = TASK_STATUS_META[status];
  const Icon =
    status === 'TODO'
      ? Circle
      : status === 'IN_PROGRESS'
        ? PlayCircle
        : status === 'IN_REVIEW'
          ? Eye
          : status === 'BLOCKED'
            ? AlertOctagon
            : status === 'DONE'
              ? CheckCircle2
              : Ban;

  return (
    <span
      className="ui-pill"
      style={{ backgroundColor: meta.bgVar, color: meta.fgVar }}
    >
      <Icon size={12} strokeWidth={2.1} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function TaskPriorityPill({ priority }: { priority: TaskPriority }) {
  const meta = TASK_PRIORITY_META[priority];
  const Icon =
    priority === 'LOW'
      ? ArrowDown
      : priority === 'MEDIUM'
        ? ArrowRight
        : priority === 'HIGH'
          ? ArrowUp
          : Flame;

  return (
    <span
      className="ui-pill"
      style={{ backgroundColor: meta.bgVar, color: meta.fgVar }}
    >
      <Icon size={12} strokeWidth={2.1} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function SprintStatusPill({ status }: { status: SprintStatus }) {
  const meta = SPRINT_STATUS_META[status];
  const Icon =
    status === 'active'
      ? PlayCircle
      : status === 'upcoming'
        ? CalendarClock
        : status === 'completed'
          ? CheckCircle2
          : Clock;

  return (
    <span
      className="ui-pill"
      style={{ backgroundColor: meta.bgVar, color: meta.fgVar }}
    >
      <Icon size={12} strokeWidth={2.1} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  const meta = ROLE_META[role];
  const Icon = role === 'manager' ? Shield : User;
  return (
    <span className={`ui-pill ${role === 'manager' ? 'ui-pill--accent' : 'ui-pill--neutral'}`}>
      <Icon size={12} strokeWidth={2} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function OverduePill() {
  return (
    <span className="ui-pill ui-pill--danger">
      <AlertTriangle size={12} strokeWidth={2.1} aria-hidden="true" />
      <span>Overdue</span>
    </span>
  );
}
