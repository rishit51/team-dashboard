import { useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarRange, Kanban, ListTodo, Pencil, Users } from 'lucide-react';
import { sprintsApi, tasksApi, projectsApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState, ErrorBanner, Skeleton } from '../../components/ui/Feedback';
import { FormField, Input, Textarea, useFieldIds } from '../../components/ui/FormControls';
import { SprintStatusPill, TaskStatusPill } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { useProjectWorkspace } from '../../hooks/useProjectContext';
import { deriveSprintStatus, formatDateRange, formatShortDate, isTaskOverdue } from '../../utils/dates';
import { TASK_STATUSES, TASK_STATUS_META } from '../../utils/taskMeta';
import './overview.css';

export function OverviewPage() {
  const { projectId: projectIdParam } = useParams<{ projectId: string }>();
  const projectId = Number(projectIdParam);
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const { projectQuery, members, project, canManage, isArchived } = useProjectWorkspace(projectId);

  const tasksQuery = useQuery({
    queryKey: queryKeys.tasks.listAll(projectId),
    queryFn: ({ signal }) => tasksApi.listAll(projectId, {}, signal),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });

  const sprintsQuery = useQuery({
    queryKey: queryKeys.sprints.listAll(projectId),
    queryFn: () => sprintsApi.listAll(projectId),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editNameError, setEditNameError] = useState<string | undefined>();
  const [editSubmitError, setEditSubmitError] = useState<string | null>(null);

  const editNameIds = useFieldIds('edit-proj-name');
  const editDescIds = useFieldIds('edit-proj-desc');

  const updateProjectMutation = useMutation({
    mutationFn: (payload: { name?: string; description?: string }) =>
      projectsApi.update(projectId, payload),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.projects.detail(projectId), updated);
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      setEditOpen(false);
      showToast('Project details updated.', 'success');
    },
    onError: (err) => {
      setEditSubmitError(getErrorMessage(err, 'Unable to update project.'));
    },
  });

  const openEditDialog = () => {
    if (!project || !canManage) return;
    setEditName(project.name);
    setEditDesc(project.description);
    setEditNameError(undefined);
    setEditSubmitError(null);
    setEditOpen(true);
  };

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (updateProjectMutation.isPending || !project || !canManage) return;
    setEditSubmitError(null);

    const trimmedName = editName.trim();
    const trimmedDesc = editDesc.trim();
    if (!trimmedName) {
      setEditNameError('Project name cannot be empty.');
      return;
    }
    if (trimmedName.length > 255) {
      setEditNameError('Project name must be 255 characters or fewer.');
      return;
    }
    setEditNameError(undefined);

    const updates: { name?: string; description?: string } = {};
    if (trimmedName !== project.name) updates.name = trimmedName;
    if (trimmedDesc !== project.description) updates.description = trimmedDesc;
    if (Object.keys(updates).length === 0) {
      setEditOpen(false);
      return;
    }
    updateProjectMutation.mutate(updates);
  };

  const tasksComplete = tasksQuery.data?.complete ?? false;
  const tasks = tasksQuery.data?.items ?? [];

  const summary = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'DONE').length;
    const overdue = tasks.filter((t) => isTaskOverdue(t)).length;
    const unassigned = tasks.filter((t) => t.assignee_id === null).length;

    const byStatus = TASK_STATUSES.map((status) => {
      const count = tasks.filter((t) => t.status === status).length;
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      return { status, count, pct };
    });

    return { total, completed, overdue, unassigned, byStatus };
  }, [tasks]);

  const sprintSummaries = useMemo(() => {
    const sprints = sprintsQuery.data?.items ?? [];
    const prioritized = [...sprints].sort((a, b) => {
      const rank = { active: 0, upcoming: 1, unscheduled: 2, completed: 3 } as const;
      return rank[deriveSprintStatus(a)] - rank[deriveSprintStatus(b)];
    });

    return prioritized.slice(0, 5).map((sprint) => {
      const sprintTasks = tasks.filter((t) => t.sprint_id === sprint.id);
      const doneCount = sprintTasks.filter((t) => t.status === 'DONE').length;
      const totalPoints = sprintTasks.reduce((acc, t) => acc + (t.story_points ?? 0), 0);
      const donePoints = sprintTasks
        .filter((t) => t.status === 'DONE')
        .reduce((acc, t) => acc + (t.story_points ?? 0), 0);

      return {
        sprint,
        status: deriveSprintStatus(sprint),
        taskCount: sprintTasks.length,
        doneCount,
        totalPoints,
        donePoints,
      };
    });
  }, [sprintsQuery.data, tasks]);

  if (projectQuery.isLoading) {
    return (
      <div className="page-container">
        <Skeleton width="35%" height={30} />
        <Skeleton width="60%" height={18} />
        <div className="overview-stats-grid">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="stat-card">
              <Skeleton width="50%" height={14} />
              <Skeleton width="40%" height={30} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (projectQuery.isError) {
    return (
      <div className="page-container">
        <ErrorBanner
          message={getErrorMessage(projectQuery.error, 'Unable to load project.')}
          onRetry={() => projectQuery.refetch()}
        />
      </div>
    );
  }

  if (!project) return null;

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h1 className="page-title">{project.name}</h1>
            {isArchived ? <span className="ui-pill ui-pill--neutral">Archived</span> : null}
          </div>
          <p className="page-subtitle">
            {project.description ? project.description : 'No project description.'}
            {' · '}
            <span className="tabular-nums">
              Created {formatShortDate(project.created_at)} · {members.length}{' '}
              {members.length === 1 ? 'member' : 'members'}
            </span>
          </p>
        </div>
        <div className="page-actions">
          {canManage ? (
            <Button variant="secondary" leftIcon={<Pencil size={15} />} onClick={openEditDialog}>
              Edit project
            </Button>
          ) : null}
          <Link
            to={`/projects/${projectId}/board`}
            className="ui-btn ui-btn--primary"
            style={{ textDecoration: 'none' }}
          >
            <Kanban size={15} aria-hidden="true" />
            <span>Open board</span>
          </Link>
        </div>
      </div>

      {tasksQuery.isError ? (
        <ErrorBanner
          message={`Unable to fetch complete task data: ${getErrorMessage(tasksQuery.error)}`}
          onRetry={() => tasksQuery.refetch()}
        />
      ) : null}

      <section aria-label="Task summary metrics">
        {tasksQuery.isLoading ? (
          <div className="overview-stats-grid">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="stat-card">
                <Skeleton width="55%" height={14} />
                <Skeleton width="35%" height={28} />
              </div>
            ))}
          </div>
        ) : !tasksComplete ? (
          <ErrorBanner
            tone="warning"
            message="Complete task totals are unavailable until all task pages load."
          />
        ) : (
          <div className="overview-stats-grid">
            <div className="stat-card">
              <span className="stat-label">Total tasks</span>
              <span className="stat-value">{summary.total}</span>
              <span className="stat-hint">Active non-deleted tasks</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Completed</span>
              <span className="stat-value">{summary.completed}</span>
              <span className="stat-hint">
                {summary.total > 0
                  ? `${Math.round((summary.completed / summary.total) * 100)}% of total`
                  : 'No tasks yet'}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Overdue</span>
              <span
                className="stat-value"
                style={{ color: summary.overdue > 0 ? 'var(--danger)' : undefined }}
              >
                {summary.overdue}
              </span>
              <span className="stat-hint">Past due and unfinished</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Unassigned</span>
              <span className="stat-value">{summary.unassigned}</span>
              <span className="stat-hint">Awaiting owner</span>
            </div>
          </div>
        )}
      </section>

      <div className="overview-two-col">
        <section className="overview-panel" aria-labelledby="status-dist-heading">
          <div className="overview-panel-head">
            <h2 id="status-dist-heading" className="section-title">
              Status distribution
            </h2>
            <Link to={`/projects/${projectId}/tasks`} style={{ fontSize: 13, fontWeight: 500 }}>
              View all tasks
            </Link>
          </div>

          {tasksQuery.isLoading ? (
            <div className="status-dist-list">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} height={24} />
              ))}
            </div>
          ) : !tasksComplete ? (
            <p className="page-subtitle">Status breakdown requires complete task data.</p>
          ) : summary.total === 0 ? (
            <EmptyState
              icon={<ListTodo size={18} />}
              title="No tasks created yet"
              description="Add tasks from the Board or Task List to see status distribution."
            />
          ) : (
            <div className="status-dist-list">
              {summary.byStatus.map(({ status, count, pct }) => {
                const meta = TASK_STATUS_META[status];
                return (
                  <div key={status} className="status-dist-row">
                    <div className="status-dist-meta">
                      <TaskStatusPill status={status} />
                      <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        <strong style={{ color: 'var(--text-primary)' }}>{count}</strong> ({pct}%)
                      </span>
                    </div>
                    <div className="status-bar-track" aria-hidden="true">
                      <div
                        className="status-bar-fill"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: meta.fgVar,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="overview-panel" aria-labelledby="sprint-summary-heading">
          <div className="overview-panel-head">
            <h2 id="sprint-summary-heading" className="section-title">
              Sprints
            </h2>
            <Link to={`/projects/${projectId}/sprints`} style={{ fontSize: 13, fontWeight: 500 }}>
              Manage sprints
            </Link>
          </div>

          {sprintsQuery.isLoading ? (
            <div className="sprint-summary-list">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} height={58} />
              ))}
            </div>
          ) : sprintsQuery.isError ? (
            <ErrorBanner
              message={getErrorMessage(sprintsQuery.error, 'Unable to load sprints.')}
              onRetry={() => sprintsQuery.refetch()}
            />
          ) : sprintSummaries.length === 0 ? (
            <EmptyState
              icon={<CalendarRange size={18} />}
              title="No sprints yet"
              description="Sprints organize work into time-boxed iterations or unscheduled buckets."
            />
          ) : (
            <div className="sprint-summary-list">
              {sprintSummaries.map(
                ({ sprint, status, taskCount, doneCount, totalPoints, donePoints }) => (
                  <div key={sprint.id} className="sprint-summary-item">
                    <div className="sprint-summary-top">
                      <span className="sprint-summary-name">{sprint.name}</span>
                      <SprintStatusPill status={status} />
                    </div>
                    <div className="sprint-summary-top">
                      <span className="sprint-summary-dates">
                        {formatDateRange(sprint.start_date, sprint.end_date)}
                      </span>
                      {tasksComplete ? (
                        <span className="sprint-summary-dates">
                          {doneCount}/{taskCount} tasks done
                          {totalPoints > 0 ? ` · ${donePoints}/${totalPoints} pts` : ''}
                        </span>
                      ) : (
                        <span className="sprint-summary-dates">Loading task counts...</span>
                      )}
                    </div>
                  </div>
                ),
              )}
            </div>
          )}
        </section>
      </div>

      <section className="overview-panel" aria-labelledby="quick-links-heading">
        <div className="overview-panel-head">
          <h2 id="quick-links-heading" className="section-title">
            Workspace shortcuts
          </h2>
          <Link
            to={`/projects/${projectId}/members`}
            style={{ fontSize: 13, fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 5 }}
          >
            <Users size={14} aria-hidden="true" />
            <span>Team ({members.length})</span>
          </Link>
        </div>
        <div className="filter-bar">
          <Link
            to={`/projects/${projectId}/board`}
            className="ui-btn ui-btn--secondary ui-btn--sm"
            style={{ textDecoration: 'none' }}
          >
            Kanban board
          </Link>
          <Link
            to={`/projects/${projectId}/tasks`}
            className="ui-btn ui-btn--secondary ui-btn--sm"
            style={{ textDecoration: 'none' }}
          >
            Task table
          </Link>
          <Link
            to={`/projects/${projectId}/sprints`}
            className="ui-btn ui-btn--secondary ui-btn--sm"
            style={{ textDecoration: 'none' }}
          >
            Sprints &amp; backlog
          </Link>
          <Link
            to={`/projects/${projectId}/members`}
            className="ui-btn ui-btn--secondary ui-btn--sm"
            style={{ textDecoration: 'none' }}
          >
            Project members
          </Link>
        </div>
      </section>

      <Dialog
        open={editOpen}
        onClose={() => {
          if (!updateProjectMutation.isPending) setEditOpen(false);
        }}
        closeDisabled={updateProjectMutation.isPending}
        title="Edit project"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setEditOpen(false)}
              disabled={updateProjectMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="edit-project-form"
              variant="primary"
              loading={updateProjectMutation.isPending}
            >
              Save changes
            </Button>
          </>
        }
      >
        <form id="edit-project-form" onSubmit={handleEditSubmit} className="auth-form" noValidate>
          {editSubmitError ? <ErrorBanner message={editSubmitError} /> : null}
          <FormField label="Project name" htmlFor={editNameIds.inputId} error={editNameError}>
            <Input
              id={editNameIds.inputId}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              hasError={Boolean(editNameError)}
              disabled={updateProjectMutation.isPending}
              maxLength={255}
            />
          </FormField>
          <FormField label="Description" htmlFor={editDescIds.inputId}>
            <Textarea
              id={editDescIds.inputId}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              disabled={updateProjectMutation.isPending}
              rows={4}
            />
          </FormField>
        </form>
      </Dialog>
    </div>
  );
}
