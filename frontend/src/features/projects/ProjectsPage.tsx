import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FolderKanban, Plus } from 'lucide-react';
import { projectsApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState, ErrorBanner, Skeleton } from '../../components/ui/Feedback';
import { FormField, Input, Textarea, useFieldIds } from '../../components/ui/FormControls';
import { useToast } from '../../components/ui/Toast';
import { isProjectArchived, useProjectsList } from '../../hooks/useProjectContext';
import { formatShortDate } from '../../utils/dates';
import './projects.css';

export function ProjectsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { data: projects, isLoading, isError, error, refetch } = useProjectsList();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [nameError, setNameError] = useState<string | undefined>();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const nameIds = useFieldIds('proj-name');
  const descIds = useFieldIds('proj-desc');

  const createMutation = useMutation({
    mutationFn: projectsApi.create,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      setCreateOpen(false);
      setName('');
      setDescription('');
      setNameError(undefined);
      setSubmitError(null);
      showToast(`Project "${created.name}" created.`, 'success');
      navigate(`/projects/${created.id}/overview`);
    },
    onError: (err) => {
      setSubmitError(getErrorMessage(err, 'Unable to create project.'));
    },
  });

  const handleOpenCreate = () => {
    setName('');
    setDescription('');
    setNameError(undefined);
    setSubmitError(null);
    setCreateOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (createMutation.isPending) return;
    setSubmitError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setNameError('Project name is required.');
      return;
    }
    if (trimmedName.length > 255) {
      setNameError('Project name must be 255 characters or fewer.');
      return;
    }
    setNameError(undefined);
    createMutation.mutate({
      name: trimmedName,
      description: description.trim(),
    });
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Projects</h1>
          <p className="page-subtitle">
            Select a project workspace or create a new project.
          </p>
        </div>
        <div className="page-actions">
          <Button variant="primary" leftIcon={<Plus size={16} />} onClick={handleOpenCreate}>
            New project
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="projects-grid">
          {[1, 2, 3].map((n) => (
            <div key={n} className="project-card">
              <Skeleton width="60%" height={20} />
              <Skeleton width="100%" height={42} />
              <Skeleton width="45%" height={14} />
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorBanner
          message={getErrorMessage(error, 'Failed to load projects.')}
          onRetry={() => refetch()}
        />
      ) : !projects || projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban size={20} />}
          title="No projects yet"
          description="Create your first project to organize sprints, tasks, and team members."
          action={
            <Button variant="primary" leftIcon={<Plus size={16} />} onClick={handleOpenCreate}>
              Create project
            </Button>
          }
        />
      ) : (
        <div className="projects-grid">
          {projects.map((project) => {
            const archived = isProjectArchived(project);
            return (
              <article key={project.id} className="project-card">
                <div className="project-card-header">
                  <h2 className="project-card-title">{project.name}</h2>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {archived ? <span className="ui-pill ui-pill--neutral">Archived</span> : null}
                    <span className="ui-pill ui-pill--neutral tabular-nums">#{project.id}</span>
                  </div>
                </div>
                <p className="project-card-desc">
                  {project.description ? project.description : 'No description provided.'}
                </p>
                <div className="project-card-meta">
                  <span className="tabular-nums">
                    Updated {formatShortDate(project.updated_at)}
                  </span>
                  <div className="project-card-actions">
                    <Link
                      to={`/projects/${project.id}/overview`}
                      className="ui-btn ui-btn--secondary ui-btn--sm"
                      style={{ textDecoration: 'none' }}
                    >
                      <span>Open</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Dialog
        open={createOpen}
        onClose={() => {
          if (!createMutation.isPending) setCreateOpen(false);
        }}
        closeDisabled={createMutation.isPending}
        title="New project"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setCreateOpen(false)}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-project-form"
              variant="primary"
              loading={createMutation.isPending}
            >
              Create project
            </Button>
          </>
        }
      >
        <form id="create-project-form" onSubmit={handleSubmit} className="auth-form" noValidate>
          {submitError ? <ErrorBanner message={submitError} /> : null}
          <FormField label="Project name" htmlFor={nameIds.inputId} error={nameError}>
            <Input
              id={nameIds.inputId}
              placeholder="e.g. Platform Core"
              value={name}
              onChange={(e) => setName(e.target.value)}
              hasError={Boolean(nameError)}
              disabled={createMutation.isPending}
              maxLength={255}
            />
          </FormField>
          <FormField
            label="Description"
            htmlFor={descIds.inputId}
            hint="Optional"
          >
            <Textarea
              id={descIds.inputId}
              placeholder="Goals, scope, or team notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={createMutation.isPending}
              rows={3}
            />
          </FormField>
        </form>
      </Dialog>
    </div>
  );
}
