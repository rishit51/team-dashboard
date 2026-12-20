import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarRange, Pencil, Plus, Trash2 } from 'lucide-react';
import { sprintsApi, tasksApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { CreateTaskDialog } from '../../components/tasks/CreateTaskDialog';
import { TaskInspectorDrawer } from '../../components/tasks/TaskInspectorDrawer';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { EmptyState, ErrorBanner, Skeleton } from '../../components/ui/Feedback';
import { FormField, Input, Select, useFieldIds } from '../../components/ui/FormControls';
import {
  OverduePill,
  SprintStatusPill,
  TaskPriorityPill,
  TaskStatusPill,
} from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { useProjectWorkspace } from '../../hooks/useProjectContext';
import type {
  SortOrder,
  SprintOrderBy,
  SprintRead,
  SprintStatus,
  TaskRead,
} from '../../types/api';
import { deriveSprintStatus, formatDateRange, formatShortDate, isTaskOverdue } from '../../utils/dates';
import './sprints.css';

const SPRINT_PAGE_SIZE = 20;

export function SprintsPage() {
  const { projectId: projectIdParam } = useParams<{ projectId: string }>();
  const projectId = Number(projectIdParam);
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { members, memberMap, canManage, isArchived } = useProjectWorkspace(projectId);

  const selectedTaskParam = searchParams.get('task');
  const selectedTaskId =
    selectedTaskParam && Number.isInteger(Number(selectedTaskParam)) && Number(selectedTaskParam) > 0
      ? Number(selectedTaskParam)
      : null;

  // Server-backed sprint filter/sort/pagination
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [orderBy, setOrderBy] = useState<SprintOrderBy>('created_at');
  const [order, setOrder] = useState<SortOrder>('desc');
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    setOffset(0);
  }, [statusFilter, orderBy, order]);

  const sprintsQuery = useQuery({
    queryKey: queryKeys.sprints.list(projectId, {
      limit: SPRINT_PAGE_SIZE,
      offset,
      status: (statusFilter || undefined) as SprintStatus | undefined,
      order_by: orderBy,
      order,
    }),
    queryFn: () =>
      sprintsApi.list(projectId, {
        limit: SPRINT_PAGE_SIZE,
        offset,
        status: (statusFilter || undefined) as SprintStatus | undefined,
        order_by: orderBy,
        order,
      }),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });

  // Full sprint list for task-move dropdowns
  const allSprintsQuery = useQuery({
    queryKey: queryKeys.sprints.listAll(projectId),
    queryFn: () => sprintsApi.listAll(projectId),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });

  // Full task list for sprint task distribution & backlog
  const tasksQuery = useQuery({
    queryKey: queryKeys.tasks.listAll(projectId),
    queryFn: ({ signal }) => tasksApi.listAll(projectId, {}, signal),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });

  // Sprint create/edit modal state
  const [sprintDialogOpen, setSprintDialogOpen] = useState(false);
  const [editingSprint, setEditingSprint] = useState<SprintRead | null>(null);
  const [sprintName, setSprintName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sprintFormErrors, setSprintFormErrors] = useState<{
    name?: string;
    dates?: string;
  }>({});
  const [sprintSubmitError, setSprintSubmitError] = useState<string | null>(null);

  const [deletingSprint, setDeletingSprint] = useState<SprintRead | null>(null);
  const [createTaskSprintId, setCreateTaskSprintId] = useState<number | null>(null);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [movingTaskId, setMovingTaskId] = useState<number | null>(null);

  const nameIds = useFieldIds('sprint-name');
  const startIds = useFieldIds('sprint-start');
  const endIds = useFieldIds('sprint-end');

  const invalidateSprintAndTasks = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.sprints.all(projectId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(projectId) });
  };

  const createSprintMutation = useMutation({
    mutationFn: (payload: { name: string; start_date: string | null; end_date: string | null }) =>
      sprintsApi.create(projectId, payload),
    onSuccess: (created) => {
      invalidateSprintAndTasks();
      setSprintDialogOpen(false);
      showToast(`Sprint "${created.name}" created.`, 'success');
    },
    onError: (err) => {
      setSprintSubmitError(getErrorMessage(err, 'Unable to create sprint.'));
    },
  });

  const updateSprintMutation = useMutation({
    mutationFn: ({
      sprintId,
      payload,
    }: {
      sprintId: number;
      payload: { name?: string; start_date?: string | null; end_date?: string | null };
    }) => sprintsApi.update(projectId, sprintId, payload),
    onSuccess: (updated) => {
      invalidateSprintAndTasks();
      setSprintDialogOpen(false);
      showToast(`Sprint "${updated.name}" updated.`, 'success');
    },
    onError: (err) => {
      setSprintSubmitError(getErrorMessage(err, 'Unable to update sprint.'));
    },
  });

  const deleteSprintMutation = useMutation({
    mutationFn: (sprintId: number) => sprintsApi.delete(projectId, sprintId),
    onSuccess: () => {
      setDeletingSprint(null);
      invalidateSprintAndTasks();
      showToast('Sprint deleted. Any tasks were moved to Backlog.', 'success');
    },
    onError: (err) => {
      setDeletingSprint(null);
      showToast(getErrorMessage(err, 'Unable to delete sprint.'), 'error');
    },
  });

  const moveTaskMutation = useMutation({
    mutationFn: ({ taskId, sprintId }: { taskId: number; sprintId: number | null }) =>
      tasksApi.assignSprint(projectId, taskId, { sprint_id: sprintId }),
    onMutate: ({ taskId }) => {
      setMovingTaskId(taskId);
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.tasks.detail(projectId, updated.id), updated);
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(projectId) });
      queryClient.invalidateQueries({
        queryKey: queryKeys.tasks.activity(projectId, updated.id),
      });
      showToast(
        updated.sprint_id ? `Task #${updated.id} moved to sprint.` : `Task #${updated.id} moved to backlog.`,
        'success',
      );
    },
    onError: (err) => {
      showToast(getErrorMessage(err, 'Unable to move task between sprints.'), 'error');
    },
    onSettled: () => {
      setMovingTaskId(null);
    },
  });

  const openCreateSprint = () => {
    if (!canManage) return;
    setEditingSprint(null);
    setSprintName('');
    setStartDate('');
    setEndDate('');
    setSprintFormErrors({});
    setSprintSubmitError(null);
    setSprintDialogOpen(true);
  };

  const openEditSprint = (sprint: SprintRead) => {
    if (!canManage) return;
    setEditingSprint(sprint);
    setSprintName(sprint.name);
    setStartDate(sprint.start_date ?? '');
    setEndDate(sprint.end_date ?? '');
    setSprintFormErrors({});
    setSprintSubmitError(null);
    setSprintDialogOpen(true);
  };

  const handleSprintSubmit = (e: FormEvent) => {
    e.preventDefault();
    const isSaving = createSprintMutation.isPending || updateSprintMutation.isPending;
    if (isSaving || !canManage) return;
    setSprintSubmitError(null);

    const trimmedName = sprintName.trim();
    const nextErrors: { name?: string; dates?: string } = {};

    if (!trimmedName) {
      nextErrors.name = 'Sprint name is required.';
    } else if (trimmedName.length > 255) {
      nextErrors.name = 'Sprint name must be 255 characters or fewer.';
    }

    const hasStart = Boolean(startDate);
    const hasEnd = Boolean(endDate);
    if (hasStart !== hasEnd) {
      nextErrors.dates = 'Provide both start and end dates, or leave both blank for unscheduled.';
    } else if (hasStart && hasEnd && startDate >= endDate) {
      nextErrors.dates = 'Start date must be strictly before end date.';
    }

    setSprintFormErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const payload = {
      name: trimmedName,
      start_date: hasStart ? startDate : null,
      end_date: hasEnd ? endDate : null,
    };

    if (editingSprint) {
      updateSprintMutation.mutate({ sprintId: editingSprint.id, payload });
    } else {
      createSprintMutation.mutate(payload);
    }
  };

  const allTasks = tasksQuery.data?.items ?? [];
  const tasksComplete = tasksQuery.data?.complete ?? false;

  const tasksBySprintId = useMemo(() => {
    const map = new Map<number | null, TaskRead[]>();
    map.set(null, []);
    for (const task of allTasks) {
      const key = task.sprint_id;
      const list = map.get(key);
      if (list) {
        list.push(task);
      } else {
        map.set(key, [task]);
      }
    }
    return map;
  }, [allTasks]);

  const backlogTasks = tasksBySprintId.get(null) ?? [];
  const sprints = sprintsQuery.data?.items ?? [];
  const sprintTotal = sprintsQuery.data?.total ?? 0;
  const allSprints = allSprintsQuery.data?.items ?? [];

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

  const renderTaskRow = (task: TaskRead) => {
    const assigneeName =
      task.assignee_id !== null
        ? memberMap.get(task.assignee_id)?.name ?? `User #${task.assignee_id}`
        : 'Unassigned';
    const overdue = isTaskOverdue(task);

    return (
      <div key={task.id} className="sprint-task-row">
        <div className="sprint-task-main">
          <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            #{task.id}
          </span>
          <button
            type="button"
            className="task-row-title-btn"
            onClick={() => openTask(task.id)}
          >
            {task.title}
          </button>
          <TaskStatusPill status={task.status} />
          <TaskPriorityPill priority={task.priority} />
          {overdue ? <OverduePill /> : null}
        </div>

        <div className="sprint-task-controls">
          {task.story_points !== null ? (
            <span className="ui-pill ui-pill--neutral tabular-nums">{task.story_points} pts</span>
          ) : null}
          {task.due_date ? (
            <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Due {formatShortDate(task.due_date)}
            </span>
          ) : null}
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{assigneeName}</span>

          {canManage ? (
            <Select
              aria-label={`Move task #${task.id} to sprint`}
              value={task.sprint_id !== null ? String(task.sprint_id) : ''}
              disabled={movingTaskId === task.id}
              onChange={(e) => {
                const nextSprintId = e.target.value ? Number(e.target.value) : null;
                if (nextSprintId !== task.sprint_id) {
                  moveTaskMutation.mutate({ taskId: task.id, sprintId: nextSprintId });
                }
              }}
              style={{ width: 'auto', minWidth: 145, height: 30, fontSize: 12.5 }}
            >
              <option value="">Backlog</option>
              {allSprints.map((sp) => (
                <option key={sp.id} value={String(sp.id)}>
                  {sp.name}
                </option>
              ))}
            </Select>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Sprints</h1>
          <p className="page-subtitle">
            Plan iterations, inspect sprint progress, and organize backlog tasks. Sprint status is
            derived automatically from dates.
          </p>
        </div>
        <div className="page-actions">
          {canManage ? (
            <Button variant="primary" leftIcon={<Plus size={16} />} onClick={openCreateSprint}>
              New sprint
            </Button>
          ) : null}
        </div>
      </div>

      <div className="filter-bar">
        <Select
          aria-label="Filter sprints by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ width: 'auto', minWidth: 160 }}
        >
          <option value="">All sprint states</option>
          <option value="active">Active</option>
          <option value="upcoming">Upcoming</option>
          <option value="unscheduled">Unscheduled</option>
          <option value="completed">Completed</option>
        </Select>

        <Select
          aria-label="Sort sprints by"
          value={orderBy}
          onChange={(e) => setOrderBy(e.target.value as SprintOrderBy)}
          style={{ width: 'auto', minWidth: 160 }}
        >
          <option value="created_at">Sort: Created date</option>
          <option value="start_date">Sort: Start date</option>
          <option value="end_date">Sort: End date</option>
          <option value="name">Sort: Name</option>
        </Select>

        <Select
          aria-label="Sort direction"
          value={order}
          onChange={(e) => setOrder(e.target.value as SortOrder)}
          style={{ width: 'auto', minWidth: 130 }}
        >
          <option value="desc">Descending</option>
          <option value="asc">Ascending</option>
        </Select>
      </div>

      {sprintsQuery.isLoading ? (
        <div className="sprint-stack">
          <Skeleton height={130} />
          <Skeleton height={130} />
        </div>
      ) : sprintsQuery.isError ? (
        <ErrorBanner
          message={getErrorMessage(sprintsQuery.error, 'Failed to load sprints.')}
          onRetry={() => sprintsQuery.refetch()}
        />
      ) : sprints.length === 0 ? (
        <EmptyState
          icon={<CalendarRange size={20} />}
          title={statusFilter ? 'No sprints match this status' : 'No sprints yet'}
          description={
            statusFilter
              ? 'Try choosing another status filter.'
              : isArchived
                ? 'This project is archived and read-only.'
                : 'Create a sprint to organize tasks into scheduled iterations.'
          }
          action={
            statusFilter ? (
              <Button variant="secondary" onClick={() => setStatusFilter('')}>
                Show all sprints
              </Button>
            ) : canManage ? (
              <Button variant="primary" leftIcon={<Plus size={16} />} onClick={openCreateSprint}>
                Create sprint
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="sprint-stack">
          {sprints.map((sprint) => {
            const sprintStatus = deriveSprintStatus(sprint);
            const sprintTasks = tasksBySprintId.get(sprint.id) ?? [];
            const doneTasks = sprintTasks.filter((t) => t.status === 'DONE').length;
            const totalPoints = sprintTasks.reduce((acc, t) => acc + (t.story_points ?? 0), 0);
            const donePoints = sprintTasks
              .filter((t) => t.status === 'DONE')
              .reduce((acc, t) => acc + (t.story_points ?? 0), 0);
            const pct = sprintTasks.length > 0 ? Math.round((doneTasks / sprintTasks.length) * 100) : 0;

            return (
              <section key={sprint.id} className="sprint-card" aria-label={sprint.name}>
                <div className="sprint-card-head">
                  <div>
                    <div className="sprint-card-title-row">
                      <h2 className="sprint-card-name">{sprint.name}</h2>
                      <SprintStatusPill status={sprintStatus} />
                    </div>
                    <div className="sprint-card-meta">
                      <span>{formatDateRange(sprint.start_date, sprint.end_date)}</span>
                      {tasksComplete ? (
                        <>
                          <span>
                            {doneTasks}/{sprintTasks.length} tasks done ({pct}%)
                          </span>
                          {totalPoints > 0 ? (
                            <span>
                              {donePoints}/{totalPoints} story points
                            </span>
                          ) : null}
                          {sprintTasks.length > 0 ? (
                            <span className="sprint-progress-bar" aria-hidden="true">
                              <span
                                className="sprint-progress-fill"
                                style={{ width: `${pct}%`, display: 'block' }}
                              />
                            </span>
                          ) : null}
                        </>
                      ) : tasksQuery.isLoading ? (
                        <span>Loading sprint tasks...</span>
                      ) : null}
                    </div>
                  </div>

                  {canManage ? (
                    <div className="page-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Plus size={14} />}
                        onClick={() => {
                          setCreateTaskSprintId(sprint.id);
                          setCreateTaskOpen(true);
                        }}
                      >
                        Add task
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditSprint(sprint)}
                        aria-label={`Edit ${sprint.name}`}
                      >
                        <Pencil size={14} aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        variant="danger-ghost"
                        size="sm"
                        onClick={() => setDeletingSprint(sprint)}
                        aria-label={`Delete ${sprint.name}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  ) : null}
                </div>

                {tasksQuery.isError ? (
                  <div style={{ padding: 12 }}>
                    <ErrorBanner
                      message={getErrorMessage(tasksQuery.error, 'Unable to load sprint tasks.')}
                      onRetry={() => tasksQuery.refetch()}
                    />
                  </div>
                ) : tasksQuery.isLoading ? (
                  <div style={{ padding: 14 }}>
                    <Skeleton height={32} />
                  </div>
                ) : sprintTasks.length === 0 ? (
                  <div className="sprint-empty-tasks">
                    No tasks assigned to this sprint yet.
                  </div>
                ) : (
                  <div className="sprint-tasks-list">{sprintTasks.map(renderTaskRow)}</div>
                )}
              </section>
            );
          })}

          {sprintTotal > SPRINT_PAGE_SIZE ? (
            <div className="pagination-row">
              <span>
                Sprints {offset + 1}–{Math.min(offset + SPRINT_PAGE_SIZE, sprintTotal)} of{' '}
                {sprintTotal}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset((o) => Math.max(0, o - SPRINT_PAGE_SIZE))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={offset + SPRINT_PAGE_SIZE >= sprintTotal}
                  onClick={() => setOffset((o) => o + SPRINT_PAGE_SIZE)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Backlog section */}
      <section className="sprint-card" aria-labelledby="backlog-heading">
        <div className="sprint-card-head">
          <div>
            <div className="sprint-card-title-row">
              <h2 id="backlog-heading" className="sprint-card-name">
                Backlog
              </h2>
              <span className="ui-pill ui-pill--neutral tabular-nums">
                {tasksComplete ? `${backlogTasks.length} tasks` : '...'}
              </span>
            </div>
            <div className="sprint-card-meta">
              <span>Tasks not currently assigned to any sprint.</span>
            </div>
          </div>
          {canManage ? (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Plus size={14} />}
              onClick={() => {
                setCreateTaskSprintId(null);
                setCreateTaskOpen(true);
              }}
            >
              New backlog task
            </Button>
          ) : null}
        </div>

        {tasksQuery.isLoading ? (
          <div style={{ padding: 14 }}>
            <Skeleton height={36} />
          </div>
        ) : tasksQuery.isError ? (
          <div style={{ padding: 12 }}>
            <ErrorBanner
              message={getErrorMessage(tasksQuery.error, 'Unable to load backlog.')}
              onRetry={() => tasksQuery.refetch()}
            />
          </div>
        ) : backlogTasks.length === 0 ? (
          <div className="sprint-empty-tasks">Backlog is empty.</div>
        ) : (
          <div className="sprint-tasks-list">{backlogTasks.map(renderTaskRow)}</div>
        )}
      </section>

      {/* Create / Edit Sprint Dialog */}
      <Dialog
        open={sprintDialogOpen}
        onClose={() => {
          if (!createSprintMutation.isPending && !updateSprintMutation.isPending) {
            setSprintDialogOpen(false);
          }
        }}
        closeDisabled={createSprintMutation.isPending || updateSprintMutation.isPending}
        title={editingSprint ? `Edit ${editingSprint.name}` : 'New sprint'}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setSprintDialogOpen(false)}
              disabled={createSprintMutation.isPending || updateSprintMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="sprint-form"
              variant="primary"
              loading={createSprintMutation.isPending || updateSprintMutation.isPending}
            >
              {editingSprint ? 'Save sprint' : 'Create sprint'}
            </Button>
          </>
        }
      >
        <form id="sprint-form" onSubmit={handleSprintSubmit} className="auth-form" noValidate>
          {sprintSubmitError ? <ErrorBanner message={sprintSubmitError} /> : null}

          <FormField label="Sprint name" htmlFor={nameIds.inputId} error={sprintFormErrors.name}>
            <Input
              id={nameIds.inputId}
              placeholder="e.g. Sprint 14"
              value={sprintName}
              onChange={(e) => setSprintName(e.target.value)}
              hasError={Boolean(sprintFormErrors.name)}
              disabled={createSprintMutation.isPending || updateSprintMutation.isPending}
              maxLength={255}
            />
          </FormField>

          <div className="task-props-grid">
            <FormField label="Start date" htmlFor={startIds.inputId}>
              <Input
                id={startIds.inputId}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                hasError={Boolean(sprintFormErrors.dates)}
                disabled={createSprintMutation.isPending || updateSprintMutation.isPending}
              />
            </FormField>
            <FormField label="End date" htmlFor={endIds.inputId}>
              <Input
                id={endIds.inputId}
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                hasError={Boolean(sprintFormErrors.dates)}
                disabled={createSprintMutation.isPending || updateSprintMutation.isPending}
              />
            </FormField>
          </div>

          {startDate || endDate ? (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                  setSprintFormErrors((prev) => ({ ...prev, dates: undefined }));
                }}
              >
                Clear dates (Unscheduled)
              </Button>
            </div>
          ) : null}

          {sprintFormErrors.dates ? (
            <div className="ui-field-error" role="alert">
              {sprintFormErrors.dates}
            </div>
          ) : (
            <div className="ui-field-help">
              Provide both dates with start strictly before end, or leave both empty.
            </div>
          )}
        </form>
      </Dialog>

      <ConfirmDialog
        open={deletingSprint !== null}
        onClose={() => setDeletingSprint(null)}
        onConfirm={() => {
          if (deletingSprint) deleteSprintMutation.mutate(deletingSprint.id);
        }}
        loading={deleteSprintMutation.isPending}
        title={`Delete sprint "${deletingSprint?.name ?? ''}"?`}
        description="Deleting this sprint will move any assigned tasks back to the project Backlog."
        confirmLabel="Delete sprint"
      />

      <CreateTaskDialog
        open={createTaskOpen}
        onClose={() => setCreateTaskOpen(false)}
        projectId={projectId}
        sprints={allSprints}
        members={members}
        canManage={canManage}
        defaultSprintId={createTaskSprintId}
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
