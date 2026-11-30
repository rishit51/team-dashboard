import React, { useState, useEffect } from 'react';
import { api } from '../api';

const STATUSES = [
  { value: 'TODO', label: 'To Do' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'IN_REVIEW', label: 'In Review' },
  { value: 'BLOCKED', label: 'Blocked' },
  { value: 'DONE', label: 'Done' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const PRIORITIES = [
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' },
  { value: 'CRITICAL', label: 'Critical' },
];

export function TaskDrawer({
  task,
  projectId,
  currentRole,
  members,
  sprints = [],
  isOpen,
  onClose,
  onOpenTaskPage,
  onTaskUpdated,
  onTaskDeleted,
  showToast,
}) {
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    status: 'TODO',
    priority: 'MEDIUM',
    story_points: '',
    due_date: '',
    assignee_id: '',
    sprint_id: '',
  });
  const [saving, setSaving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [assigningSprint, setAssigningSprint] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (task) {
      setFormData({
        title: task.title || '',
        description: task.description || '',
        status: task.status || 'TODO',
        priority: task.priority || 'MEDIUM',
        story_points: task.story_points !== null && task.story_points !== undefined ? task.story_points : '',
        due_date: task.due_date ? task.due_date.slice(0, 10) : '',
        assignee_id: task.assignee_id ? String(task.assignee_id) : '',
        sprint_id: task.sprint_id ? String(task.sprint_id) : '',
      });
      setConfirmDelete(false);
    }
  }, [task]);

  if (!isOpen || !task) return null;

  const isManager = currentRole === 'manager';

  const handleFieldChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveDetails = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updates = {
        title: formData.title.trim(),
        description: formData.description.trim() || null,
        status: formData.status,
        priority: formData.priority,
        story_points: formData.story_points !== '' ? Number(formData.story_points) : null,
        due_date: formData.due_date || null,
      };

      const updated = await api.tasks.update(projectId, task.id, updates);
      showToast('Task details saved!', 'success');
      onTaskUpdated(updated);
    } catch (err) {
      showToast(err.message || 'Failed to update task', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAssigneeChange = async (newAssigneeId) => {
    if (!isManager) {
      showToast('Only Project Managers can assign tasks.', 'error');
      return;
    }

    setAssigning(true);
    try {
      const updated = await api.tasks.assign(projectId, task.id, newAssigneeId);
      handleFieldChange('assignee_id', newAssigneeId);
      showToast('Task assignee updated!', 'success');
      onTaskUpdated(updated);
    } catch (err) {
      showToast(err.message || 'Failed to reassign task', 'error');
    } finally {
      setAssigning(false);
    }
  };

  const handleSprintChange = async (newSprintId) => {
    if (!isManager) {
      showToast('Only Project Managers can assign sprints.', 'error');
      return;
    }

    setAssigningSprint(true);
    try {
      const updated = await api.tasks.assignSprint(projectId, task.id, newSprintId);
      handleFieldChange('sprint_id', newSprintId);
      showToast('Sprint assignment updated!', 'success');
      onTaskUpdated(updated);
    } catch (err) {
      showToast(err.message || 'Failed to change sprint', 'error');
    } finally {
      setAssigningSprint(false);
    }
  };

  const handleDelete = async () => {
    if (!isManager) {
      showToast('Only Project Managers can delete tasks.', 'error');
      return;
    }

    setDeleting(true);
    try {
      await api.tasks.delete(projectId, task.id);
      showToast('Task deleted successfully.', 'success');
      onTaskDeleted(task.id);
      onClose();
    } catch (err) {
      showToast(err.message || 'Failed to delete task', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="drawer-overlay animate-fade-in" onClick={onClose}>
      <div className="drawer-content animate-slide-right" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-faint)', fontFamily: 'var(--font-mono)' }}>
              TASK-{task.id}
            </span>
            <h2 style={{ fontSize: '1.25rem', marginTop: '0.2rem' }}>Task Details</h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {onOpenTaskPage && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                title="Open Dedicated Task Page"
                onClick={() => {
                  onClose();
                  onOpenTaskPage(task.id);
                }}
              >
                Open Full Page ↗
              </button>
            )}
            <button className="btn-icon" onClick={onClose}>✕</button>
          </div>
        </div>

        <div className="drawer-body">
          <form id="task-details-form" onSubmit={handleSaveDetails}>
            <div className="form-group">
              <label className="form-label">Title</label>
              <input
                type="text"
                className="form-input"
                required
                value={formData.title}
                onChange={(e) => handleFieldChange('title', e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Description</label>
              <textarea
                className="form-textarea"
                rows={4}
                value={formData.description}
                onChange={(e) => handleFieldChange('description', e.target.value)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">Status</label>
                <select
                  className="form-select"
                  value={formData.status}
                  onChange={(e) => handleFieldChange('status', e.target.value)}
                >
                  {STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Priority</label>
                <select
                  className="form-select"
                  value={formData.priority}
                  onChange={(e) => handleFieldChange('priority', e.target.value)}
                >
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">Story Points</label>
                <input
                  type="number"
                  min="0"
                  className="form-input"
                  value={formData.story_points}
                  onChange={(e) => handleFieldChange('story_points', e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Due Date</label>
                <input
                  type="date"
                  className="form-input"
                  value={formData.due_date}
                  onChange={(e) => handleFieldChange('due_date', e.target.value)}
                />
              </div>
            </div>

            {/* Sprint Section */}
            <div className="form-group" style={{ marginTop: '0.5rem' }}>
              <div className="form-label">
                <span>Sprint</span>
                {!isManager && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>
                    🔒 Manager Only
                  </span>
                )}
              </div>
              <select
                className="form-select"
                value={formData.sprint_id}
                disabled={!isManager || assigningSprint}
                onChange={(e) => handleSprintChange(e.target.value)}
              >
                <option value="">No Sprint (Backlog)</option>
                {sprints.map((s) => (
                  <option key={s.id} value={s.id}>
                    🏃 {s.name}
                  </option>
                ))}
              </select>
              {!isManager && (
                <p style={{ fontSize: '0.75rem', color: 'var(--text-faint)', marginTop: '0.3rem' }}>
                  Only Project Managers can change sprint assignment.
                </p>
              )}
            </div>

            {/* Assignee Section */}
            <div className="form-group" style={{ marginTop: '0.5rem' }}>
              <div className="form-label">
                <span>Assignee</span>
                {!isManager && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>
                    🔒 Manager Only
                  </span>
                )}
              </div>
              <select
                className="form-select"
                value={formData.assignee_id}
                disabled={!isManager || assigning}
                onChange={(e) => handleAssigneeChange(e.target.value)}
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.email} ({m.role})
                  </option>
                ))}
              </select>
              {!isManager && (
                <p style={{ fontSize: '0.75rem', color: 'var(--text-faint)', marginTop: '0.3rem' }}>
                  Only Project Managers can assign tasks.
                </p>
              )}
            </div>

            {/* Metadata Summary */}
            <div
              style={{
                marginTop: '1.5rem',
                padding: '1rem',
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.8rem',
                color: 'var(--text-muted)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
              }}
            >
              <div>Created: {new Date(task.created_at).toLocaleString()}</div>
              <div>Last Updated: {new Date(task.updated_at).toLocaleString()}</div>
              {task.completed_at && (
                <div style={{ color: 'var(--status-done)' }}>
                  Completed: {new Date(task.completed_at).toLocaleString()}
                </div>
              )}
            </div>
          </form>
        </div>

        <div className="drawer-footer">
          {isManager ? (
            <div>
              {confirmDelete ? (
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleDelete}
                    disabled={deleting}
                  >
                    {deleting ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete Task
                </button>
              )}
            </div>
          ) : (
            <div />
          )}

          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Close
            </button>
            <button
              type="submit"
              form="task-details-form"
              className="btn btn-primary"
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
