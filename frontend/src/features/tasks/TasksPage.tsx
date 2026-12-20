import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ListTodo, Plus, Search } from 'lucide-react';
import { sprintsApi, tasksApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { CreateTaskDialog } from '../../components/tasks/CreateTaskDialog';
import { TaskInspectorDrawer } from '../../components/tasks/TaskInspectorDrawer';
import { Button } from '../../components/ui/Button';
import { EmptyState, ErrorBanner, Skeleton } from '../../components/ui/Feedback';
import { Input, Select } from '../../components/ui/FormControls';
import { OverduePill, TaskPriorityPill, TaskStatusPill } from '../../components/ui/StatusBadge';
import { useProjectWorkspace } from '../../hooks/useProjectContext';
import type { SprintRead, TaskPriority, TaskStatus } from '../../types/api';
import { formatShortDate, isTaskOverdue } from '../../utils/dates';
import {
  TASK_PRIORITIES,
  TASK_PRIORITY_META,
  TASK_STATUSES,
  TASK_STATUS_META,
} from '../../utils/taskMeta';
import './taskList.css';

export function TasksPage() {
  const { projectId: projectIdParam } = useParams<{ projectId: string }>();
  const projectId = Number(projectIdParam);
  const [searchParams, setSearchParams] = useSearchParams();
  const { members, memberMap, isManager } = useProjectWorkspace(projectId);

  const selectedTaskParam = searchParams.get('task');
  const selectedTaskId =
    selectedTaskParam && Number.isInteger(Number(selectedTaskParam)) && Number(selectedTaskParam) > 0
      ? Number(selectedTaskParam)
      : null;

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [sprintFilter, setSprintFilter] = useState<string>('');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [searchText, setSearchText] = useState('');

  // Pagination
  const [pageSize, setPageSize] = useState<number>(25);
  const [offset, setOffset] = useState<number>(0);

  const [createOpen, setCreateOpen] = useState(false);

  const sprintsQuery = useQuery({
    queryKey: queryKeys.sprints.listAll(projectId),
    queryFn: () => sprintsApi.listAll(projectId),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });

  const sprintMap = useMemo(() => {
    const map = new Map<number, SprintRead>();
    for (const s of sprintsQuery.data?.items ?? []) {
      map.set(s.id, s);
    }
    return map;
  }, [sprintsQuery.data]);

  const serverFilters = useMemo(
    () => ({
      status: (statusFilter || undefined) as TaskStatus | undefined,
      priority: (priorityFilter || undefined) as TaskPriority | undefined,
      sprint_id:
        sprintFilter && sprintFilter !== 'backlog' ? Number(sprintFilter) : undefined,
    }),
    [statusFilter, priorityFilter, sprintFilter],
  );

  const hasClientOnlyFilter = Boolean(
    searchText.trim() || assigneeFilter || sprintFilter === 'backlog' || overdueOnly,
  );

  useEffect(() => {
    setOffset(0);
  }, [statusFilter, priorityFilter, sprintFilter, assigneeFilter, overdueOnly, searchText, pageSize]);

  // Server-paginated query when only server-supported filters are active
  const pagedQuery = useQuery({
    queryKey: queryKeys.tasks.page(projectId, {
      ...serverFilters,
      limit: pageSize,
      offset,
    }),
    queryFn: ({ signal }) =>
      tasksApi.list(
        projectId,
        {
          ...serverFilters,
          limit: pageSize,
          offset,
        },
        signal,
      ),
    enabled: Number.isInteger(projectId) && projectId > 0 && !hasClientOnlyFilter,
  });

  // Exhaustive fetch across all pages whenever any client-only filter is active
  const allFilteredQuery = useQuery({
    queryKey: queryKeys.tasks.listAll(projectId, serverFilters),
    queryFn: ({ signal }) => tasksApi.listAll(projectId, serverFilters, signal),
    enabled: Number.isInteger(projectId) && projectId > 0 && hasClientOnlyFilter,
  });

  const clientMatchedTasks = useMemo(() => {
    if (!hasClientOnlyFilter || !allFilteredQuery.data) return [];
    const q = searchText.trim().toLowerCase();
    return allFilteredQuery.data.items.filter((task) => {
      if (q) {
        const matchesTitle = task.title.toLowerCase().includes(q);
        const matchesId = String(task.id) === q || `#${task.id}` === q;
        if (!matchesTitle && !matchesId) return false;
      }
      if (sprintFilter === 'backlog' && task.sprint_id !== null) {
        return false;
      }
      if (assigneeFilter === 'unassigned') {
        if (task.assignee_id !== null) return false;
      } else if (assigneeFilter && task.assignee_id !== Number(assigneeFilter)) {
        return false;
      }
      if (overdueOnly && !isTaskOverdue(task)) {
        return false;
      }
      return true;
    });
  }, [
    hasClientOnlyFilter,
    allFilteredQuery.data,
    searchText,
    sprintFilter,
    assigneeFilter,
    overdueOnly,
  ]);

  const displayedTasks = useMemo(() => {
    if (!hasClientOnlyFilter) {
      return pagedQuery.data ?? [];
    }
    return clientMatchedTasks.slice(offset, offset + pageSize);
  }, [hasClientOnlyFilter, pagedQuery.data, clientMatchedTasks, offset, pageSize]);

  const isLoading = hasClientOnlyFilter ? allFilteredQuery.isLoading : pagedQuery.isLoading;
  const isError = hasClientOnlyFilter ? allFilteredQuery.isError : pagedQuery.isError;
  const error = hasClientOnlyFilter ? allFilteredQuery.error : pagedQuery.error;
  const refetch = hasClientOnlyFilter ? allFilteredQuery.refetch : pagedQuery.refetch;

  const hasNextPage = hasClientOnlyFilter
    ? offset + pageSize < clientMatchedTasks.length
    : (pagedQuery.data?.length ?? 0) === pageSize;

  const hasAnyFilter = Boolean(
    statusFilter ||
      priorityFilter ||
      sprintFilter ||
      assigneeFilter ||
      overdueOnly ||
      searchText.trim(),
  );

  const openTask = (taskId: number) => {
    const next = new URLSearchParams(searchParams);
    next.set('task', String(taskId));
    setSearchParams(next);
  };

  const closeTask = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next);
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Tasks</h1>
          <p className="page-subtitle">
            Browse, filter, and edit tasks across sprints and backlog.
          </p>
        </div>
        <div className="page-actions">
          <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setCreateOpen(true)}>
            New task
          </Button>
        </div>
      </div>

      <div className="filter-bar">
        <div style={{ position: 'relative', minWidth: 210, flex: '1 1 220px', maxWidth: 280 }}>
          <Search
            size={14}
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 10,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-secondary)',
              pointerEvents: 'none',
            }}
          />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter by title or #ID"
            aria-label="Filter project tasks by title or ID"
            style={{ paddingLeft: 30 }}
          />
        </div>

        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          style={{ width: 'auto', minWidth: 140 }}
        >
          <option value="">All statuses</option>
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TASK_STATUS_META[s].label}
            </option>
          ))}
        </Select>

        <Select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          aria-label="Filter by priority"
          style={{ width: 'auto', minWidth: 135 }}
        >
          <option value="">All priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {TASK_PRIORITY_META[p].label}
            </option>
          ))}
        </Select>

        <Select
          value={sprintFilter}
          onChange={(e) => setSprintFilter(e.target.value)}
          aria-label="Filter by sprint"
          style={{ width: 'auto', minWidth: 155 }}
        >
          <option value="">All sprints</option>
          <option value="backlog">Backlog (No sprint)</option>
          {(sprintsQuery.data?.items ?? []).map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
        </Select>

        <Select
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          aria-label="Filter by assignee"
          style={{ width: 'auto', minWidth: 155 }}
        >
          <option value="">All assignees</option>
          <option value="unassigned">Unassigned</option>
          {members.map((m) => (
            <option key={m.user_id} value={String(m.user_id)}>
              {m.name}
            </option>
          ))}
        </Select>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            color: 'var(--text-primary)',
            cursor: 'pointer',
            padding: '0 6px',
          }}
        >
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => setOverdueOnly(e.target.checked)}
          />
          <span>Overdue only</span>
        </label>

        {hasAnyFilter ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setStatusFilter('');
              setPriorityFilter('');
              setSprintFilter('');
              setAssigneeFilter('');
              setOverdueOnly(false);
              setSearchText('');
            }}
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      {isLoading ? (
        <div className="tasks-table-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} height={24} />
          ))}
        </div>
      ) : isError ? (
        <ErrorBanner
          message={getErrorMessage(error, 'Failed to load tasks.')}
          onRetry={() => refetch()}
        />
      ) : displayedTasks.length === 0 ? (
        <EmptyState
          icon={<ListTodo size={20} />}
          title={hasAnyFilter ? 'No tasks match your filters' : 'No tasks in this project'}
          description={
            hasAnyFilter
              ? 'Try clearing or adjusting your filters to see other tasks.'
              : 'Create your first task to start tracking work.'
          }
          action={
            hasAnyFilter ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setStatusFilter('');
                  setPriorityFilter('');
                  setSprintFilter('');
                  setAssigneeFilter('');
                  setOverdueOnly(false);
                  setSearchText('');
                }}
              >
                Clear filters
              </Button>
            ) : (
              <Button
                variant="primary"
                leftIcon={<Plus size={16} />}
                onClick={() => setCreateOpen(true)}
              >
                Create task
              </Button>
            )
          }
        />
      ) : (
        <div className="tasks-table-card">
          <div className="tasks-table-scroll">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Sprint</th>
                  <th>Assignee</th>
                  <th>Points</th>
                  <th>Due date</th>
                </tr>
              </thead>
              <tbody>
                {displayedTasks.map((task) => {
                  const assigneeName =
                    task.assignee_id !== null
                      ? memberMap.get(task.assignee_id)?.name ?? `User #${task.assignee_id}`
                      : 'Unassigned';
                  const sprintName =
                    task.sprint_id !== null
                      ? sprintMap.get(task.sprint_id)?.name ?? `Sprint #${task.sprint_id}`
                      : 'Backlog';
                  const overdue = isTaskOverdue(task);

                  return (
                    <tr
                      key={task.id}
                      className={selectedTaskId === task.id ? 'is-selected' : undefined}
                    >
                      <td className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        <Link to={`/projects/${projectId}/tasks/${task.id}`}>#{task.id}</Link>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="task-row-title-btn"
                          onClick={() => openTask(task.id)}
                        >
                          {task.title}
                        </button>
                      </td>
                      <td>
                        <TaskStatusPill status={task.status} />
                      </td>
                      <td>
                        <TaskPriorityPill priority={task.priority} />
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>{sprintName}</td>
                      <td
                        style={{
                          color:
                            task.assignee_id === null ? 'var(--text-secondary)' : 'var(--text-primary)',
                        }}
                      >
                        {assigneeName}
                      </td>
                      <td className="tabular-nums">
                        {task.story_points !== null ? task.story_points : '—'}
                      </td>
                      <td className="tabular-nums">
                        {task.due_date ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ color: overdue ? 'var(--danger)' : undefined }}>
                              {formatShortDate(task.due_date)}
                            </span>
                            {overdue ? <OverduePill /> : null}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="tasks-table-footer">
            <div className="tabular-nums">
              {hasClientOnlyFilter && allFilteredQuery.data ? (
                <span>
                  Showing {offset + 1}–{Math.min(offset + pageSize, clientMatchedTasks.length)} of{' '}
                  {clientMatchedTasks.length} matching{' '}
                  {clientMatchedTasks.length === 1 ? 'task' : 'tasks'} (searched all{' '}
                  {allFilteredQuery.data.items.length} fetched)
                </span>
              ) : (
                <span>
                  Showing {offset + 1}–{offset + displayedTasks.length}
                  {hasNextPage ? ' (more pages may be available)' : ' (end of list)'}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Select
                aria-label="Rows per page"
                value={String(pageSize)}
                onChange={(e) => setPageSize(Number(e.target.value))}
                style={{ width: 'auto', height: 32, fontSize: 12.5 }}
              >
                <option value="25">25 / page</option>
                <option value="50">50 / page</option>
                <option value="100">100 / page</option>
              </Select>
              <Button
                variant="secondary"
                size="sm"
                disabled={offset === 0}
                onClick={() => setOffset((o) => Math.max(0, o - pageSize))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!hasNextPage}
                onClick={() => setOffset((o) => o + pageSize)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      <CreateTaskDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        projectId={projectId}
        sprints={sprintsQuery.data?.items ?? []}
        members={members}
        isManager={isManager}
        onCreated={(created) => openTask(created.id)}
      />

      <TaskInspectorDrawer
        projectId={projectId}
        taskId={selectedTaskId}
        onClose={closeTask}
      />
    </div>
  );
}
