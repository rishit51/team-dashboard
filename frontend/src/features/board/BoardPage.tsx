import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Layers, Plus, Search } from 'lucide-react';
import { sprintsApi, tasksApi, type AllTasksResult } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { CreateTaskDialog } from '../../components/tasks/CreateTaskDialog';
import { TaskInspectorDrawer } from '../../components/tasks/TaskInspectorDrawer';
import { Button } from '../../components/ui/Button';
import { EmptyState, ErrorBanner, Skeleton } from '../../components/ui/Feedback';
import { Input, Select } from '../../components/ui/FormControls';
import { TaskPriorityPill, TaskStatusPill } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { useProjectWorkspace } from '../../hooks/useProjectContext';
import type { SprintRead, TaskPriority, TaskRead, TaskStatus } from '../../types/api';
import { formatShortDate, isTaskOverdue } from '../../utils/dates';
import {
  TASK_PRIORITIES,
  TASK_PRIORITY_META,
  TASK_STATUSES,
  TASK_STATUS_META,
} from '../../utils/taskMeta';
import './board.css';

export function BoardPage() {
  const { projectId: projectIdParam } = useParams<{ projectId: string }>();
  const projectId = Number(projectIdParam);
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const { members, memberMap, canManage } = useProjectWorkspace(projectId);

  const selectedTaskParam = searchParams.get('task');
  const selectedTaskId =
    selectedTaskParam && Number.isInteger(Number(selectedTaskParam)) && Number(selectedTaskParam) > 0
      ? Number(selectedTaskParam)
      : null;

  const [searchText, setSearchText] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [sprintFilter, setSprintFilter] = useState<string>('');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaultStatus, setCreateDefaultStatus] = useState<TaskStatus>('TODO');
  const [draggingTaskId, setDraggingTaskId] = useState<number | null>(null);
  const [dropTargetStatus, setDropTargetStatus] = useState<TaskStatus | null>(null);
  const [pendingMoveTaskIds, setPendingMoveTaskIds] = useState<Set<number>>(() => new Set());

  const activeProjectIdRef = useRef(projectId);
  activeProjectIdRef.current = projectId;
  const pendingMoveTaskIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    pendingMoveTaskIdsRef.current = new Set();
    setPendingMoveTaskIds(new Set());
    setDraggingTaskId(null);
    setDropTargetStatus(null);
    setSearchText('');
    setPriorityFilter('');
    setSprintFilter('');
    setAssigneeFilter('');
    setCreateOpen(false);
  }, [projectId]);

  const tasksQueryKey = queryKeys.tasks.listAll(projectId);
  const tasksQuery = useQuery({
    queryKey: tasksQueryKey,
    queryFn: ({ signal }) => tasksApi.listAll(projectId, {}, signal),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });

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

  type MoveStatusVars = { projectId: number; taskId: number; status: TaskStatus };
  type MoveStatusContext = {
    previousListTask?: TaskRead;
    previousDetailTask?: TaskRead;
  };

  const moveStatusMutation = useMutation({
    mutationFn: ({ projectId: mutProjectId, taskId, status }: MoveStatusVars) =>
      tasksApi.update(mutProjectId, taskId, { status }),
    onMutate: async ({ projectId: mutProjectId, taskId, status }): Promise<MoveStatusContext> => {
      const listKey = queryKeys.tasks.listAll(mutProjectId);
      const detailKey = queryKeys.tasks.detail(mutProjectId, taskId);
      await queryClient.cancelQueries({ queryKey: listKey });
      await queryClient.cancelQueries({ queryKey: detailKey });

      const currentAll = queryClient.getQueryData<AllTasksResult>(listKey);
      const previousListTask = currentAll?.items.find((t) => t.id === taskId);
      const previousDetailTask = queryClient.getQueryData<TaskRead>(detailKey);

      if (previousListTask) {
        queryClient.setQueryData<AllTasksResult>(listKey, (old) =>
          old
            ? {
                ...old,
                items: old.items.map((t) => (t.id === taskId ? { ...t, status } : t)),
              }
            : old,
        );
      }
      if (previousDetailTask) {
        queryClient.setQueryData<TaskRead>(detailKey, (old) =>
          old ? { ...old, status } : old,
        );
      }
      return { previousListTask, previousDetailTask };
    },
    onError: (err, vars, context) => {
      const listKey = queryKeys.tasks.listAll(vars.projectId);
      const detailKey = queryKeys.tasks.detail(vars.projectId, vars.taskId);
      if (context?.previousListTask) {
        const prev = context.previousListTask;
        queryClient.setQueryData<AllTasksResult>(listKey, (old) =>
          old
            ? {
                ...old,
                items: old.items.map((t) =>
                  t.id === vars.taskId
                    ? { ...t, status: prev.status, completed_at: prev.completed_at }
                    : t,
                ),
              }
            : old,
        );
      }
      if (context?.previousDetailTask) {
        const prevDetail = context.previousDetailTask;
        queryClient.setQueryData<TaskRead>(detailKey, (old) =>
          old
            ? { ...old, status: prevDetail.status, completed_at: prevDetail.completed_at }
            : prevDetail,
        );
      }
      showToast(getErrorMessage(err, 'Could not move task.'), 'error');
    },
    onSuccess: (updated, vars) => {
      const listKey = queryKeys.tasks.listAll(vars.projectId);
      const detailKey = queryKeys.tasks.detail(vars.projectId, updated.id);
      queryClient.setQueryData(detailKey, updated);
      queryClient.setQueryData<AllTasksResult>(listKey, (old) =>
        old
          ? {
              ...old,
              items: old.items.map((t) => (t.id === updated.id ? updated : t)),
            }
          : old,
      );
      showToast(
        `Task #${updated.id} moved to ${TASK_STATUS_META[updated.status].label}.`,
        'success',
      );
    },
    onSettled: (_data, _err, vars) => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.tasks.activity(vars.projectId, vars.taskId),
      });
      if (vars.projectId !== activeProjectIdRef.current) {
        queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(vars.projectId) });
        return;
      }
      const nextSet = new Set(pendingMoveTaskIdsRef.current);
      nextSet.delete(vars.taskId);
      pendingMoveTaskIdsRef.current = nextSet;
      setPendingMoveTaskIds(nextSet);

      if (nextSet.size === 0) {
        queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(vars.projectId) });
      }
    },
  });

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

  const allTasks = tasksQuery.data?.items ?? [];

  const filteredTasks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return allTasks.filter((task) => {
      if (q) {
        const matchesTitle = task.title.toLowerCase().includes(q);
        const matchesId = String(task.id) === q || `#${task.id}` === q;
        if (!matchesTitle && !matchesId) return false;
      }
      if (priorityFilter && task.priority !== priorityFilter) {
        return false;
      }
      if (sprintFilter === 'backlog') {
        if (task.sprint_id !== null) return false;
      } else if (sprintFilter) {
        if (task.sprint_id !== Number(sprintFilter)) return false;
      }
      if (assigneeFilter === 'unassigned') {
        if (task.assignee_id !== null) return false;
      } else if (assigneeFilter) {
        if (task.assignee_id !== Number(assigneeFilter)) return false;
      }
      return true;
    });
  }, [allTasks, searchText, priorityFilter, sprintFilter, assigneeFilter]);

  const tasksByStatus = useMemo(() => {
    const grouped = new Map<TaskStatus, TaskRead[]>();
    for (const status of TASK_STATUSES) {
      grouped.set(status, []);
    }
    for (const task of filteredTasks) {
      grouped.get(task.status)?.push(task);
    }
    return grouped;
  }, [filteredTasks]);

  const hasActiveFilters = Boolean(searchText.trim() || priorityFilter || sprintFilter || assigneeFilter);

  const requestMoveTask = (taskId: number, targetStatus: TaskStatus) => {
    if (!canManage) return;
    if (pendingMoveTaskIdsRef.current.has(taskId)) return;
    const task = allTasks.find((t) => t.id === taskId);
    if (!task || task.status === targetStatus) return;

    const nextSet = new Set(pendingMoveTaskIdsRef.current);
    nextSet.add(taskId);
    pendingMoveTaskIdsRef.current = nextSet;
    setPendingMoveTaskIds(nextSet);

    moveStatusMutation.mutate({ projectId, taskId, status: targetStatus });
  };

  const handleDropOnStatus = (targetStatus: TaskStatus, dataTransferTaskId?: string) => {
    setDropTargetStatus(null);
    const parsedFromTransfer = dataTransferTaskId ? Number(dataTransferTaskId) : null;
    const targetTaskId = draggingTaskId ?? parsedFromTransfer;
    setDraggingTaskId(null);
    if (targetTaskId === null || !Number.isInteger(targetTaskId) || targetTaskId <= 0) return;
    requestMoveTask(targetTaskId, targetStatus);
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Board</h1>
          <p className="page-subtitle">
            Move tasks across workflow statuses. Card order within a column reflects newest first.
          </p>
        </div>
        <div className="page-actions">
          {canManage ? (
            <Button
              variant="primary"
              leftIcon={<Plus size={16} />}
              onClick={() => {
                setCreateDefaultStatus('TODO');
                setCreateOpen(true);
              }}
            >
              New task
            </Button>
          ) : null}
        </div>
      </div>

      <div className="board-toolbar">
        <div className="filter-bar" style={{ flex: 1 }}>
          <div style={{ position: 'relative', minWidth: 210, flex: '1 1 220px', maxWidth: 300 }}>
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
              placeholder="Filter tasks by title or #ID"
              aria-label="Filter loaded tasks by title or ID"
              style={{ paddingLeft: 30 }}
            />
          </div>

          <Select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
            style={{ width: 'auto', minWidth: 135 }}
          >
            <option value="">All priorities</option>
            {TASK_PRIORITIES.map((p: TaskPriority) => (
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

          {hasActiveFilters ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchText('');
                setPriorityFilter('');
                setSprintFilter('');
                setAssigneeFilter('');
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      {tasksQuery.isLoading ? (
        <div className="board-scroll">
          <div className="board-columns">
            {TASK_STATUSES.map((status) => (
              <div key={status} className="board-lane">
                <div className="board-lane-header">
                  <TaskStatusPill status={status} />
                </div>
                <Skeleton height={92} />
                <Skeleton height={92} />
              </div>
            ))}
          </div>
        </div>
      ) : tasksQuery.isError ? (
        <ErrorBanner
          message={getErrorMessage(tasksQuery.error, 'Failed to load board tasks.')}
          onRetry={() => tasksQuery.refetch()}
        />
      ) : allTasks.length === 0 ? (
        <EmptyState
          icon={<Layers size={20} />}
          title="No tasks in this project yet"
          description="Create your first task to start tracking work on the Kanban board."
          action={
            canManage ? (
              <Button
                variant="primary"
                leftIcon={<Plus size={16} />}
                onClick={() => setCreateOpen(true)}
              >
                Create first task
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="board-scroll" role="region" aria-label="Kanban columns">
          <div className="board-columns">
            {TASK_STATUSES.map((status) => {
              const laneTasks = tasksByStatus.get(status) ?? [];
              const isDropTarget = dropTargetStatus === status;

              return (
                <section
                  key={status}
                  className={`board-lane ${isDropTarget ? 'is-drop-target' : ''}`}
                  aria-label={`${TASK_STATUS_META[status].label} column`}
                  onDragOver={(e) => {
                    if (!canManage) return;
                    e.preventDefault();
                    if (dropTargetStatus !== status) {
                      setDropTargetStatus(status);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDropTargetStatus(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (!canManage) return;
                    e.preventDefault();
                    handleDropOnStatus(status, e.dataTransfer.getData('text/plain'));
                  }}
                >
                  <div className="board-lane-header">
                    <TaskStatusPill status={status} />
                    <span className="board-lane-count">{laneTasks.length}</span>
                  </div>

                  <div className="board-cards">
                    {laneTasks.length === 0 ? (
                      <div className="board-lane-empty">No tasks</div>
                    ) : (
                      laneTasks.map((task) => {
                        const assignee =
                          task.assignee_id !== null
                            ? memberMap.get(task.assignee_id)?.name ?? `User #${task.assignee_id}`
                            : 'Unassigned';
                        const sprintName =
                          task.sprint_id !== null
                            ? sprintMap.get(task.sprint_id)?.name ?? `Sprint #${task.sprint_id}`
                            : null;
                        const overdue = isTaskOverdue(task);
                        const isMoving = pendingMoveTaskIds.has(task.id);

                        return (
                          <article
                            key={task.id}
                            className={`board-card ${selectedTaskId === task.id ? 'is-selected' : ''} ${
                              task.status === 'DONE' ? 'is-done' : ''
                            } ${isMoving ? 'is-moving' : ''}`}
                            aria-busy={isMoving || undefined}
                            draggable={canManage && !isMoving}
                            onDragStart={(e) => {
                              if (!canManage || isMoving) {
                                e.preventDefault();
                                return;
                              }
                              setDraggingTaskId(task.id);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', String(task.id));
                            }}
                            onDragEnd={() => {
                              setDraggingTaskId(null);
                              setDropTargetStatus(null);
                            }}
                          >
                            <div className="board-card-top">
                              <span className="board-card-id">#{task.id}</span>
                              <TaskPriorityPill priority={task.priority} />
                            </div>

                            <button
                              type="button"
                              className="board-card-title-btn"
                              onClick={() => openTask(task.id)}
                            >
                              {task.title}
                            </button>

                            <div className="board-card-meta">
                              {sprintName ? (
                                <span className="board-card-chip">{sprintName}</span>
                              ) : null}
                              {task.due_date ? (
                                <span
                                  className={`board-card-chip ${overdue ? 'is-overdue' : ''}`}
                                >
                                  <Calendar size={11} aria-hidden="true" />
                                  <span>
                                    {formatShortDate(task.due_date)}
                                    {overdue ? ' (Overdue)' : ''}
                                  </span>
                                </span>
                              ) : null}
                              {task.story_points !== null ? (
                                <span className="board-card-chip">{task.story_points} pts</span>
                              ) : null}
                            </div>

                            <div className="board-card-footer">
                              <span className="board-card-assignee" title={assignee}>
                                {assignee}
                              </span>
                              <select
                                className="board-status-select"
                                aria-label={`Change status for task #${task.id}`}
                                value={task.status}
                                disabled={!canManage || isMoving}
                                onChange={(e) => {
                                  const next = e.target.value as TaskStatus;
                                  requestMoveTask(task.id, next);
                                }}
                              >
                                {TASK_STATUSES.map((s) => (
                                  <option key={s} value={s}>
                                    {TASK_STATUS_META[s].label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      <CreateTaskDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        projectId={projectId}
        sprints={sprintsQuery.data?.items ?? []}
        members={members}
        isManager={canManage}
        defaultStatus={createDefaultStatus}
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
