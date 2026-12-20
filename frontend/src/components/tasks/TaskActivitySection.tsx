import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { activityApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import type {
  ActivityAction,
  MembershipRead,
  SprintRead,
  TaskActivityLogRead,
  TaskPriority,
  TaskStatus,
} from '../../types/api';
import { formatDateTime, formatRelativeTime, formatShortDate } from '../../utils/dates';
import { TASK_PRIORITY_META, TASK_STATUS_META } from '../../utils/taskMeta';
import { EmptyState, ErrorBanner, Skeleton } from '../ui/Feedback';
import './tasks.css';

const ACTION_LABEL: Record<ActivityAction, string> = {
  CREATED: 'created this task',
  MODIFIED: 'updated fields',
  ASSIGNED: 'updated assignment',
  DELETED: 'deleted this task',
};

function formatFieldValue(
  field: string,
  val: unknown,
  memberMap: Map<number, MembershipRead>,
  sprintMap: Map<number, SprintRead>,
): string {
  if (field === 'deleted_at') {
    if (val === null || val === undefined || val === '') return 'Active';
    if (typeof val === 'string') return formatDateTime(val);
  }
  if (val === null || val === undefined || val === '') {
    if (field === 'assignee_id') return 'Unassigned';
    if (field === 'sprint_id') return 'Backlog';
    return 'None';
  }
  if (field === 'status' && typeof val === 'string' && val in TASK_STATUS_META) {
    return TASK_STATUS_META[val as TaskStatus].label;
  }
  if (field === 'priority' && typeof val === 'string' && val in TASK_PRIORITY_META) {
    return TASK_PRIORITY_META[val as TaskPriority].label;
  }
  if (field === 'assignee_id' && typeof val === 'number') {
    return memberMap.get(val)?.name ?? `User #${val}`;
  }
  if (field === 'sprint_id' && typeof val === 'number') {
    return sprintMap.get(val)?.name ?? `Sprint #${val}`;
  }
  if (field === 'due_date' && typeof val === 'string') {
    return formatShortDate(val);
  }
  return String(val);
}

const FIELD_NAMES: Record<string, string> = {
  title: 'Title',
  description: 'Description',
  status: 'Status',
  priority: 'Priority',
  story_points: 'Story points',
  due_date: 'Due date',
  assignee_id: 'Assignee',
  sprint_id: 'Sprint',
  deleted_at: 'Deleted at',
};

export function TaskActivitySection({
  projectId,
  taskId,
  memberMap,
  sprintMap,
}: {
  projectId: number;
  taskId: number;
  memberMap: Map<number, MembershipRead>;
  sprintMap: Map<number, SprintRead>;
}) {
  const activityQuery = useQuery({
    queryKey: queryKeys.tasks.activity(projectId, taskId),
    queryFn: ({ signal }) => activityApi.list(projectId, taskId, {}, signal),
    enabled:
      Number.isInteger(projectId) &&
      projectId > 0 &&
      Number.isInteger(taskId) &&
      taskId > 0,
  });

  if (activityQuery.isLoading) {
    return (
      <div className="activity-list">
        <Skeleton height={54} />
        <Skeleton height={54} />
      </div>
    );
  }

  if (activityQuery.isError) {
    return (
      <ErrorBanner
        message={getErrorMessage(activityQuery.error, 'Unable to load activity history.')}
        onRetry={() => activityQuery.refetch()}
      />
    );
  }

  const rawData = activityQuery.data as
    | TaskActivityLogRead[]
    | { items: TaskActivityLogRead[]; total?: number }
    | undefined;
  const entries = Array.isArray(rawData) ? rawData : (rawData?.items ?? []);
  const totalCount = Array.isArray(rawData) ? rawData.length : (rawData?.total ?? entries.length);

  if (entries.length === 0) {
    return (
      <EmptyState
        icon={<History size={18} />}
        title="No activity recorded"
        description="Task changes and assignments will appear here."
      />
    );
  }

  return (
    <div className="task-section">
      <div className="activity-list">
        {entries.map((entry) => {
          const changes = entry.changes ?? {};
          const diffEntries = Object.entries(changes);

          return (
            <div key={entry.id} className="activity-item">
              <div className="activity-item-head">
                <span>
                  <strong>{entry.actor_name ?? 'Unknown user'}</strong>{' '}
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {ACTION_LABEL[entry.action]}
                  </span>
                </span>
                <span className="comment-time" title={formatDateTime(entry.created_at)}>
                  {formatRelativeTime(entry.created_at)}
                </span>
              </div>

              {diffEntries.length > 0 ? (
                <div className="activity-diff-list">
                  {diffEntries.map(([field, rawVal]) => {
                    const label = FIELD_NAMES[field] ?? field;
                    if (
                      rawVal &&
                      typeof rawVal === 'object' &&
                      'old' in rawVal &&
                      'new' in rawVal
                    ) {
                      const diff = rawVal as { old: unknown; new: unknown };
                      return (
                        <div key={field}>
                          <span>{label}: </span>
                          <span className="activity-diff-old">
                            {formatFieldValue(field, diff.old, memberMap, sprintMap)}
                          </span>
                          {' → '}
                          <span className="activity-diff-new">
                            {formatFieldValue(field, diff.new, memberMap, sprintMap)}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div key={field}>
                        <span>{label}: </span>
                        <span className="activity-diff-new">
                          {formatFieldValue(field, rawVal, memberMap, sprintMap)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <p className="ui-field-help" style={{ marginTop: 2 }}>
        {totalCount > entries.length
          ? `Showing ${entries.length} of ${totalCount} most recent activity entries.`
          : `Showing ${totalCount} activity ${totalCount === 1 ? 'entry' : 'entries'}.`}
      </p>
    </div>
  );
}
