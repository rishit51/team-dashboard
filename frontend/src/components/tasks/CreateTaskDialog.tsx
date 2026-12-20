import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { tasksApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { ErrorBanner } from '../ui/Feedback';
import { FormField, Input, Select, Textarea, useFieldIds } from '../ui/FormControls';
import { MarkdownView } from '../ui/MarkdownView';
import { useToast } from '../ui/Toast';
import type { MembershipRead, SprintRead, TaskPriority, TaskRead, TaskStatus } from '../../types/api';
import { TASK_PRIORITIES, TASK_PRIORITY_META, TASK_STATUSES, TASK_STATUS_META } from '../../utils/taskMeta';

export interface CreateTaskDialogProps {
  open: boolean;
  onClose: () => void;
  projectId: number;
  sprints: SprintRead[];
  members: MembershipRead[];
  isManager: boolean;
  defaultSprintId?: number | null;
  defaultStatus?: TaskStatus;
  onCreated?: (task: TaskRead) => void;
}

export function CreateTaskDialog({
  open,
  onClose,
  projectId,
  sprints,
  members,
  isManager,
  defaultSprintId = null,
  defaultStatus = 'TODO',
  onCreated,
}: CreateTaskDialogProps) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [descTab, setDescTab] = useState<'write' | 'preview'>('write');
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [storyPointsInput, setStoryPointsInput] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [sprintId, setSprintId] = useState<string>(defaultSprintId ? String(defaultSprintId) : '');
  const [status, setStatus] = useState<TaskStatus>(defaultStatus);
  const [assigneeId, setAssigneeId] = useState<string>('');

  const [errors, setErrors] = useState<{ title?: string; storyPoints?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const titleIds = useFieldIds('create-task-title');
  const descIds = useFieldIds('create-task-desc');
  const prioIds = useFieldIds('create-task-prio');
  const spIds = useFieldIds('create-task-sp');
  const dueIds = useFieldIds('create-task-due');
  const sprintIds = useFieldIds('create-task-sprint');
  const statusIds = useFieldIds('create-task-status');
  const assigneeIds = useFieldIds('create-task-assignee');

  useEffect(() => {
    if (open) {
      setTitle('');
      setDescription('');
      setDescTab('write');
      setPriority('MEDIUM');
      setStoryPointsInput('');
      setDueDate('');
      setSprintId(defaultSprintId ? String(defaultSprintId) : '');
      setStatus(defaultStatus);
      setAssigneeId('');
      setErrors({});
      setSubmitError(null);
      setSubmitting(false);
    }
  }, [open, defaultSprintId, defaultStatus]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);

    const trimmedTitle = title.trim();
    const nextErrors: { title?: string; storyPoints?: string } = {};

    if (!trimmedTitle) {
      nextErrors.title = 'Title is required.';
    } else if (trimmedTitle.length > 255) {
      nextErrors.title = 'Title must be 255 characters or fewer.';
    }

    let parsedPoints: number | null = null;
    if (storyPointsInput.trim() !== '') {
      const n = Number(storyPointsInput.trim());
      if (!Number.isInteger(n) || n < 0 || n > 32767) {
        nextErrors.storyPoints = 'Story points must be a whole number between 0 and 32767.';
      } else {
        parsedPoints = n;
      }
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    let created: TaskRead;
    try {
      created = await tasksApi.create(projectId, {
        title: trimmedTitle,
        description: description.trim() ? description : null,
        priority,
        story_points: parsedPoints,
        sprint_id: sprintId ? Number(sprintId) : null,
        due_date: dueDate || null,
      });
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Unable to create task.'));
      setSubmitting(false);
      return;
    }

    // Apply optional follow-up mutations explicitly without risking duplicate creation on retry.
    const partialFailures: string[] = [];
    let latest = created;

    if (status !== 'TODO') {
      try {
        latest = await tasksApi.update(projectId, created.id, { status });
      } catch (err) {
        partialFailures.push(`status (${getErrorMessage(err)})`);
      }
    }

    if (isManager && assigneeId) {
      try {
        latest = await tasksApi.assign(projectId, created.id, {
          assignee_id: Number(assigneeId),
        });
      } catch (err) {
        partialFailures.push(`assignee (${getErrorMessage(err)})`);
      }
    }

    await queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all(projectId) });
    setSubmitting(false);
    onClose();

    if (partialFailures.length > 0) {
      showToast(
        `Task #${created.id} was created, but follow-up update failed: ${partialFailures.join('; ')}.`,
        'error',
      );
    } else {
      showToast(`Task #${created.id} created.`, 'success');
    }

    onCreated?.(latest);
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      closeDisabled={submitting}
      title="New task"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="create-task-form" variant="primary" loading={submitting}>
            Create task
          </Button>
        </>
      }
    >
      <form id="create-task-form" onSubmit={handleSubmit} className="auth-form" noValidate>
        {submitError ? <ErrorBanner message={submitError} /> : null}

        <FormField label="Title" htmlFor={titleIds.inputId} error={errors.title}>
          <Input
            id={titleIds.inputId}
            placeholder="Describe the task clearly"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            hasError={Boolean(errors.title)}
            disabled={submitting}
            maxLength={255}
          />
        </FormField>

        <div className="ui-field">
          <div className="ui-label">
            <label htmlFor={descIds.inputId}>Description</label>
            <div className="md-tabs" role="tablist" aria-label="Description mode">
              <button
                type="button"
                role="tab"
                aria-selected={descTab === 'write'}
                className={`md-tab-btn ${descTab === 'write' ? 'is-active' : ''}`}
                onClick={() => setDescTab('write')}
              >
                Write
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
              id={descIds.inputId}
              placeholder="Supports Markdown formatting (headings, lists, code)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
              rows={4}
            />
          ) : (
            <div className="md-preview-box">
              {description.trim() ? (
                <MarkdownView content={description} />
              ) : (
                <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                  Nothing to preview.
                </span>
              )}
            </div>
          )}
        </div>

        <div className="task-props-grid">
          <FormField label="Priority" htmlFor={prioIds.inputId}>
            <Select
              id={prioIds.inputId}
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              disabled={submitting}
            >
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {TASK_PRIORITY_META[p].label}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField
            label="Story points"
            htmlFor={spIds.inputId}
            hint="0–32767"
            error={errors.storyPoints}
          >
            <Input
              id={spIds.inputId}
              type="number"
              min={0}
              max={32767}
              step={1}
              placeholder="Optional"
              value={storyPointsInput}
              onChange={(e) => setStoryPointsInput(e.target.value)}
              hasError={Boolean(errors.storyPoints)}
              disabled={submitting}
            />
          </FormField>

          <FormField label="Due date" htmlFor={dueIds.inputId}>
            <Input
              id={dueIds.inputId}
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              disabled={submitting}
            />
          </FormField>

          <FormField label="Sprint" htmlFor={sprintIds.inputId}>
            <Select
              id={sprintIds.inputId}
              value={sprintId}
              onChange={(e) => setSprintId(e.target.value)}
              disabled={submitting}
            >
              <option value="">Backlog (No sprint)</option>
              {sprints.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField
            label="Initial status"
            htmlFor={statusIds.inputId}
            helpText="Created as To Do, then updated if changed."
          >
            <Select
              id={statusIds.inputId}
              value={status}
              onChange={(e) => setStatus(e.target.value as TaskStatus)}
              disabled={submitting}
            >
              {TASK_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {TASK_STATUS_META[st].label}
                </option>
              ))}
            </Select>
          </FormField>

          {isManager ? (
            <FormField
              label="Assignee"
              htmlFor={assigneeIds.inputId}
              helpText="Applied immediately after creation."
            >
              <Select
                id={assigneeIds.inputId}
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                disabled={submitting}
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.user_id} value={String(m.user_id)}>
                    {m.name} ({m.email})
                  </option>
                ))}
              </Select>
            </FormField>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
