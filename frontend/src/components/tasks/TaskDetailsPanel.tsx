import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, History, Maximize2, MessageSquare, Trash2, X } from 'lucide-react';
import { sprintsApi, tasksApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { useProjectWorkspace } from '../../hooks/useProjectContext';
import type { SprintRead, TaskPriority, TaskRead, TaskStatus, TaskUpdate } from '../../types/api';
import { formatDateTime, isTaskOverdue } from '../../utils/dates';
import { TASK_PRIORITIES, TASK_PRIORITY_META, TASK_STATUSES, TASK_STATUS_META } from '../../utils/taskMeta';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/Dialog';
import { ErrorBanner, Skeleton } from '../ui/Feedback';
import { Input, Select, Textarea } from '../ui/FormControls';
import { MarkdownView } from '../ui/MarkdownView';
import { OverduePill, TaskPriorityPill, TaskStatusPill } from '../ui/StatusBadge';
import { useToast } from '../ui/Toast';
import { TaskActivitySection } from './TaskActivitySection';
import { TaskCommentsSection } from './TaskCommentsSection';
import './tasks.css';

export interface TaskDetailsPanelProps {
  projectId: number;
  taskId: number;
  mode: 'drawer' | 'page';
  onClose?: () => void;
  onDeleted?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export function TaskDetailsPanel({
  projectId,
  taskId,
  mode,
  onClose,
  onDeleted,
  onDirtyChange,
}: TaskDetailsPanelProps) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { members, memberMap, canManage } = useProjectWorkspace(projectId);

  const taskQuery = useQuery({
    queryKey: queryKeys.tasks.detail(projectId, taskId),
    queryFn: () => tasksApi.get(projectId, taskId),
    enabled:
      Number.isInteger(projectId) &&
      projectId > 0 &&
      Number.isInteger(taskId) &&
      taskId > 0,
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

  const task = taskQuery.data;

  // Draft state for explicit-save fields (title, description, story points)
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftStoryPoints, setDraftStoryPoints] = useState('');
  const [descTab, setDescTab] = useState<'write' | 'preview'>('write');
  const [draftErrors, setDraftErrors] = useState<{ title?: string; storyPoints?: string }>({});
  const [draftSaveError, setDraftSaveError] = useState<string | null>(null);
  const [propError, setPropError] = useState<string | null>(null);
  const [savingProp, setSavingProp] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'comments' | 'activity'>('comments');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const lastSyncedRef = useRef<{
    projectId: number;
    taskId: number;
    title: string;
    description: string;
    storyPoints: string;
  } | null>(null);

  // Sync clean draft fields on load/refresh without overwriting dirty edits
  useEffect(() => {
    if (!task) return;
    const serverTitle = task.title;
    const serverDesc = task.description ?? '';
    const serverSp = task.story_points !== null ? String(task.story_points) : '';

    const prev = lastSyncedRef.current;
    const isNewTask = !prev || prev.projectId !== projectId || prev.taskId !== task.id;

    lastSyncedRef.current = {
      projectId,
      taskId: task.id,
      title: serverTitle,
      description: serverDesc,
      storyPoints: serverSp,
    };

    if (isNewTask) {
      setDraftTitle(serverTitle);
      setDraftDescription(serverDesc);
      setDraftStoryPoints(serverSp);
      setDraftErrors({});
      setDraftSaveError(null);
      setPropError(null);
      setConfirmDeleteOpen(false);
      setDescTab('write');
      setActiveTab('comments');
      return;
    }

    setDraftTitle((current) => (current === prev.title ? serverTitle : current));
    setDraftDescription((current) => (current === prev.description ? serverDesc : current));
    setDraftStoryPoints((current) => (current === prev.storyPoints ? serverSp : current));
  }, [projectId, task]);

  const isDirty = useMemo(() => {
    if (!task) return false;
    const synced = lastSyncedRef.current;
    if (!synced || synced.projectId !== projectId || synced.taskId !== task.id) {
      return false;
    }
    const origDesc = task.description ?? '';
    const origSp = task.story_points !== null ? String(task.story_points) : '';
    return (
      draftTitle !== task.title ||
      draftDescription !== origDesc ||
      draftStoryPoints !== origSp
    );
  }, [projectId, task, draftTitle, draftDescription, draftStoryPoints]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const syncUpdatedTask = (updated: TaskRead) => {
    queryClient.setQueryData(queryKeys.tasks.detail(projectId, taskId), updated);
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(projectId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.activity(projectId, taskId) });
  };

  const saveDraftMutation = useMutation({
    mutationFn: (payload: TaskUpdate) => tasksApi.update(projectId, taskId, payload),
    onSuccess: (updated) => {
      const syncedTitle = updated.title;
      const syncedDesc = updated.description ?? '';
      const syncedSp = updated.story_points !== null ? String(updated.story_points) : '';
      lastSyncedRef.current = {
        projectId,
        taskId: updated.id,
        title: syncedTitle,
        description: syncedDesc,
        storyPoints: syncedSp,
      };
      setDraftTitle(syncedTitle);
      setDraftDescription(syncedDesc);
      setDraftStoryPoints(syncedSp);
      setDraftErrors({});
      setDraftSaveError(null);
      syncUpdatedTask(updated);
      showToast('Task changes saved.', 'success');
    },
    onError: (err) => {
      setDraftSaveError(getErrorMessage(err, 'Unable to save task changes.'));
    },
  });

  const handleDiscardDraft = () => {
    if (!task) return;
    const syncedTitle = task.title;
    const syncedDesc = task.description ?? '';
    const syncedSp = task.story_points !== null ? String(task.story_points) : '';
    lastSyncedRef.current = {
      projectId,
      taskId: task.id,
      title: syncedTitle,
      description: syncedDesc,
      storyPoints: syncedSp,
    };
    setDraftTitle(syncedTitle);
    setDraftDescription(syncedDesc);
    setDraftStoryPoints(syncedSp);
    setDraftErrors({});
    setDraftSaveError(null);
  };

  const handleSaveDraft = () => {
    if (!task || !canManage || saveDraftMutation.isPending) return;
    setDraftSaveError(null);

    const trimmedTitle = draftTitle.trim();
    const nextErrors: { title?: string; storyPoints?: string } = {};
    if (!trimmedTitle) {
      nextErrors.title = 'Title cannot be empty.';
    } else if (trimmedTitle.length > 255) {
      nextErrors.title = 'Title must be 255 characters or fewer.';
    }

    let parsedPoints: number | null = null;
    if (draftStoryPoints.trim() !== '') {
      const n = Number(draftStoryPoints.trim());
      if (!Number.isInteger(n) || n < 0 || n > 32767) {
        nextErrors.storyPoints = 'Must be an integer between 0 and 32767.';
      } else {
        parsedPoints = n;
      }
    }

    setDraftErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const updates: TaskUpdate = {};
    if (trimmedTitle !== task.title) updates.title = trimmedTitle;
    const normalizedDesc = draftDescription.trim() === '' ? null : draftDescription;
    if (normalizedDesc !== (task.description ?? null)) {
      updates.description = normalizedDesc;
    }
    if (parsedPoints !== task.story_points) {
      updates.story_points = parsedPoints;
    }

    if (Object.keys(updates).length === 0) {
      handleDiscardDraft();
      return;
    }
    saveDraftMutation.mutate(updates);
  };

  const updateProperty = async (
    propName: string,
    fn: () => Promise<TaskRead>,
    successMsg: string,
  ) => {
    if (!canManage || savingProp) return;
    setPropError(null);
    setSavingProp(propName);
    try {
      const updated = await fn();
      syncUpdatedTask(updated);
      showToast(successMsg, 'success');
    } catch (err) {
      setPropError(getErrorMessage(err, `Unable to update ${propName}.`));
    } finally {
      setSavingProp(null);
    }
  };

  const deleteMutation = useMutation({
    mutationFn: () => tasksApi.delete(projectId, taskId),
    onSuccess: () => {
      setConfirmDeleteOpen(false);
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(projectId) });
      queryClient.removeQueries({ queryKey: queryKeys.tasks.detail(projectId, taskId) });
      showToast(`Task #${taskId} deleted.`, 'success');
      onDeleted?.();
    },
    onError: (err) => {
      setConfirmDeleteOpen(false);
      setPropError(getErrorMessage(err, 'Unable to delete task.'));
    },
  });

  if (taskQuery.isLoading) {
    return (
      <div className="task-detail-shell">
        <div className="task-detail-header">
          <Skeleton width={90} height={18} />
          {onClose ? (
            <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Close">
              <X size={16} />
            </Button>
          ) : null}
        </div>
        <div className="task-detail-scroll">
          <Skeleton width="75%" height={28} />
          <Skeleton height={110} />
          <Skeleton height={140} />
        </div>
      </div>
    );
  }

  if (taskQuery.isError) {
    return (
      <div className="task-detail-shell">
        <div className="task-detail-header">
          <span className="task-detail-id">Task #{taskId}</span>
          {onClose ? (
            <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Close">
              <X size={16} />
            </Button>
          ) : null}
        </div>
        <div className="task-detail-scroll">
          <ErrorBanner
            message={getErrorMessage(taskQuery.error, 'Unable to load task.')}
            onRetry={() => taskQuery.refetch()}
          />
        </div>
      </div>
    );
  }

  if (!task) return null;

  const overdue = isTaskOverdue(task);
  const reporterName = memberMap.get(task.created_by)?.name ?? `User #${task.created_by}`;
  const assigneeName =
    task.assignee_id !== null
      ? memberMap.get(task.assignee_id)?.name ?? `User #${task.assignee_id}`
      : 'Unassigned';
  const sprintName =
    task.sprint_id !== null
      ? sprintMap.get(task.sprint_id)?.name ?? `Sprint #${task.sprint_id}`
      : 'Backlog';

  return (
    <div className="task-detail-shell">
      <div className="task-detail-header">
        <div className="task-detail-header-left">
          <span className="task-detail-id">Task #{task.id}</span>
          <TaskStatusPill status={task.status} />
          <TaskPriorityPill priority={task.priority} />
          {overdue ? <OverduePill /> : null}
        </div>

        <div className="task-detail-header-actions">
          {mode === 'drawer' ? (
            <Link
              to={`/projects/${projectId}/tasks/${task.id}`}
              className="ui-btn ui-btn--ghost ui-btn--sm"
              title="Open full page"
              aria-label="Open full task page"
              style={{ textDecoration: 'none' }}
            >
              <Maximize2 size={14} aria-hidden="true" />
              <span>Full page</span>
            </Link>
          ) : (
            <Link
              to={`/projects/${projectId}/board?task=${task.id}`}
              className="ui-btn ui-btn--ghost ui-btn--sm"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>View on board</span>
            </Link>
          )}

          {canManage ? (
            <Button
              variant="danger-ghost"
              size="sm"
              onClick={() => setConfirmDeleteOpen(true)}
              aria-label="Delete task"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Delete</span>
            </Button>
          ) : null}

          {onClose ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={onClose}
              aria-label="Close task inspector"
            >
              <X size={16} />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="task-detail-scroll">
        {/* Editable content section */}
        <section className="task-section" aria-label="Task content">
          {isDirty ? (
            <div
              className="ui-banner ui-banner--info"
              style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
            >
              <span>You have unsaved text or story-point changes.</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleDiscardDraft}
                  disabled={saveDraftMutation.isPending}
                >
                  Discard
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleSaveDraft}
                  loading={saveDraftMutation.isPending}
                >
                  Save changes
                </Button>
              </div>
            </div>
          ) : null}

          {draftSaveError ? <ErrorBanner message={draftSaveError} /> : null}

          <div className="ui-field">
            <label htmlFor={`task-title-${task.id}`} className="ui-label">
              Title
            </label>
            <Input
              id={`task-title-${task.id}`}
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              hasError={Boolean(draftErrors.title)}
              disabled={!canManage || saveDraftMutation.isPending}
              maxLength={255}
            />
            {draftErrors.title ? (
              <div className="ui-field-error" role="alert">
                {draftErrors.title}
              </div>
            ) : null}
          </div>

          <div className="ui-field">
            <div className="ui-label">
              <label htmlFor={`task-desc-${task.id}`}>Description</label>
              <div className="md-tabs" role="tablist" aria-label="Description view mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={descTab === 'write'}
                  className={`md-tab-btn ${descTab === 'write' ? 'is-active' : ''}`}
                  onClick={() => setDescTab('write')}
                >
                  Edit
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={descTab === 'preview'}
                  className={`md-tab-btn ${descTab === 'preview' ? 'is-active' : ''}`}
                  onClick={() => setDescTab('preview')}
                >
                  Preview
                </button>
              </div>
            </div>

            {descTab === 'write' ? (
              <Textarea
                id={`task-desc-${task.id}`}
                value={draftDescription}
                placeholder="Add details, acceptance criteria, or notes (Markdown supported)"
                onChange={(e) => setDraftDescription(e.target.value)}
                disabled={!canManage || saveDraftMutation.isPending}
                rows={4}
              />
            ) : (
              <div className="md-preview-box">
                {draftDescription.trim() ? (
                  <MarkdownView content={draftDescription} />
                ) : (
                  <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                    No description.
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="task-meta-line">
            <span>Reporter: {reporterName}</span>
            <span>Created {formatDateTime(task.created_at)}</span>
            <span>Updated {formatDateTime(task.updated_at)}</span>
            {task.completed_at ? <span>Completed {formatDateTime(task.completed_at)}</span> : null}
          </div>
        </section>

        {/* Properties section */}
        <section className="task-section" aria-label="Task properties">
          <div className="task-section-head">
            <span className="task-section-label">Properties</span>
            {savingProp ? (
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Saving {savingProp}...
              </span>
            ) : null}
          </div>

          {propError ? <ErrorBanner message={propError} /> : null}

          <div className="task-props-grid">
            <div className="task-prop-item">
              <label htmlFor={`prop-status-${task.id}`} className="task-prop-label">
                Status
              </label>
              <Select
                id={`prop-status-${task.id}`}
                value={task.status}
                disabled={!canManage || savingProp !== null}
                onChange={(e) => {
                  const next = e.target.value as TaskStatus;
                  if (next === task.status) return;
                  updateProperty(
                    'status',
                    () => tasksApi.update(projectId, task.id, { status: next }),
                    `Status changed to ${TASK_STATUS_META[next].label}.`,
                  );
                }}
              >
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {TASK_STATUS_META[s].label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="task-prop-item">
              <label htmlFor={`prop-priority-${task.id}`} className="task-prop-label">
                Priority
              </label>
              <Select
                id={`prop-priority-${task.id}`}
                value={task.priority}
                disabled={!canManage || savingProp !== null}
                onChange={(e) => {
                  const next = e.target.value as TaskPriority;
                  if (next === task.priority) return;
                  updateProperty(
                    'priority',
                    () => tasksApi.update(projectId, task.id, { priority: next }),
                    `Priority changed to ${TASK_PRIORITY_META[next].label}.`,
                  );
                }}
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {TASK_PRIORITY_META[p].label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="task-prop-item">
              <div className="task-prop-label">
                <label htmlFor={`prop-assignee-${task.id}`}>Assignee</label>
              </div>
              {canManage ? (
                <Select
                  id={`prop-assignee-${task.id}`}
                  value={task.assignee_id !== null ? String(task.assignee_id) : ''}
                  disabled={savingProp !== null}
                  onChange={(e) => {
                    const nextId = e.target.value ? Number(e.target.value) : null;
                    if (nextId === task.assignee_id) return;
                    updateProperty(
                      'assignee',
                      () => tasksApi.assign(projectId, task.id, { assignee_id: nextId }),
                      nextId ? 'Assignee updated.' : 'Task unassigned.',
                    );
                  }}
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={String(m.user_id)}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <div className="task-prop-readonly" id={`prop-assignee-${task.id}`}>
                  {assigneeName}
                </div>
              )}
            </div>

            <div className="task-prop-item">
              <div className="task-prop-label">
                <label htmlFor={`prop-sprint-${task.id}`}>Sprint</label>
              </div>
              {canManage ? (
                <Select
                  id={`prop-sprint-${task.id}`}
                  value={task.sprint_id !== null ? String(task.sprint_id) : ''}
                  disabled={savingProp !== null}
                  onChange={(e) => {
                    const nextId = e.target.value ? Number(e.target.value) : null;
                    if (nextId === task.sprint_id) return;
                    updateProperty(
                      'sprint',
                      () => tasksApi.assignSprint(projectId, task.id, { sprint_id: nextId }),
                      nextId ? 'Moved to sprint.' : 'Moved to backlog.',
                    );
                  }}
                >
                  <option value="">Backlog (No sprint)</option>
                  {(sprintsQuery.data?.items ?? []).map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <div className="task-prop-readonly" id={`prop-sprint-${task.id}`}>
                  {sprintName}
                </div>
              )}
            </div>

            <div className="task-prop-item">
              <div className="task-prop-label">
                <label htmlFor={`prop-sp-${task.id}`}>Story points</label>
                <span className="ui-label-hint">0–32767</span>
              </div>
              <Input
                id={`prop-sp-${task.id}`}
                type="number"
                min={0}
                max={32767}
                step={1}
                placeholder="Unset"
                value={draftStoryPoints}
                onChange={(e) => setDraftStoryPoints(e.target.value)}
                hasError={Boolean(draftErrors.storyPoints)}
                disabled={!canManage || saveDraftMutation.isPending}
              />
              {draftErrors.storyPoints ? (
                <div className="ui-field-error" role="alert">
                  {draftErrors.storyPoints}
                </div>
              ) : null}
            </div>

            <div className="task-prop-item">
              <div className="task-prop-label">
                <label htmlFor={`prop-due-${task.id}`}>Due date</label>
                {canManage && task.due_date ? (
                  <button
                    type="button"
                    onClick={() =>
                      updateProperty(
                        'due date',
                        () => tasksApi.update(projectId, task.id, { due_date: null }),
                        'Due date cleared.',
                      )
                    }
                    disabled={savingProp !== null}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: 'var(--accent-text)',
                      cursor: 'pointer',
                      fontSize: 12,
                    }}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
              <Input
                id={`prop-due-${task.id}`}
                type="date"
                value={task.due_date ?? ''}
                disabled={!canManage || savingProp !== null}
                onChange={(e) => {
                  const nextDate = e.target.value || null;
                  if (nextDate === task.due_date) return;
                  updateProperty(
                    'due date',
                    () => tasksApi.update(projectId, task.id, { due_date: nextDate }),
                    nextDate ? 'Due date updated.' : 'Due date cleared.',
                  );
                }}
              />
            </div>
          </div>
        </section>

        {/* Comments & Activity tabs */}
        <section aria-label="Collaboration and history">
          <div className="task-subtabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'comments'}
              className={`task-subtab-btn ${activeTab === 'comments' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('comments')}
            >
              <MessageSquare size={14} aria-hidden="true" />
              <span>Comments</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'activity'}
              className={`task-subtab-btn ${activeTab === 'activity' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('activity')}
            >
              <History size={14} aria-hidden="true" />
              <span>Activity</span>
            </button>
          </div>

          <div style={{ marginTop: 14 }}>
            {activeTab === 'comments' ? (
              <TaskCommentsSection
                projectId={projectId}
                taskId={task.id}
                isManager={canManage}
              />
            ) : (
              <TaskActivitySection
                projectId={projectId}
                taskId={task.id}
                memberMap={memberMap}
                sprintMap={sprintMap}
              />
            )}
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
        title={`Delete task #${task.id}?`}
        description="This will soft-delete the task and remove it from boards, lists, and sprint totals."
        confirmLabel="Delete task"
      />
    </div>
  );
}
