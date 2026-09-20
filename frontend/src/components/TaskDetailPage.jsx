import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../api';

const STATUSES = [
  { value: 'TODO', label: 'To Do', color: '#94a3b8' },
  { value: 'IN_PROGRESS', label: 'In Progress', color: '#3b82f6' },
  { value: 'IN_REVIEW', label: 'In Review', color: '#a855f7' },
  { value: 'BLOCKED', label: 'Blocked', color: '#f59e0b' },
  { value: 'DONE', label: 'Done', color: '#10b981' },
  { value: 'CANCELLED', label: 'Cancelled', color: '#64748b' },
];

const PRIORITIES = [
  { value: 'LOW', label: 'Low', color: '#60a5fa' },
  { value: 'MEDIUM', label: 'Medium', color: '#fbbf24' },
  { value: 'HIGH', label: 'High', color: '#f97316' },
  { value: 'CRITICAL', label: 'Critical', color: '#ef4444' },
];

const STATUS_BADGES = {
  TODO: 'badge-status-todo',
  IN_PROGRESS: 'badge-status-in_progress',
  IN_REVIEW: 'badge-status-in_review',
  BLOCKED: 'badge-status-blocked',
  DONE: 'badge-status-done',
  CANCELLED: 'badge-status-cancelled',
};

const PRIORITY_BADGES = {
  LOW: 'badge-priority-low',
  MEDIUM: 'badge-priority-medium',
  HIGH: 'badge-priority-high',
  CRITICAL: 'badge-priority-critical',
};

function formatRelativeTime(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  const now = new Date();
  const diffInSeconds = Math.floor((now - date) / 1000);

  if (diffInSeconds < 60) return 'just now';
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours}h ago`;
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 30) return `${diffInDays}d ago`;
  return date.toLocaleDateString();
}

export function TaskDetailPage({
  projectId,
  taskId,
  currentRole,
  members = [],
  sprints = [],
  currentProject,
  onBack,
  onTaskUpdated,
  onTaskDeleted,
  showToast,
}) {
  const [task, setTask] = useState(null);
  const [activityLogs, setActivityLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [activityFilter, setActivityFilter] = useState('ALL'); // ALL | STATUS | ASSIGNMENT | EDIT

  // Form edit state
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

  const [hasChanges, setHasChanges] = useState(false);

  // Map member user_id to email & name
  const memberMap = useMemo(() => {
    const map = {};
    members.forEach((m) => {
      map[m.user_id] = m;
    });
    return map;
  }, [members]);

  const sprintMap = useMemo(() => {
    const map = {};
    sprints.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [sprints]);

  const isManager = currentRole === 'manager';

  // Load Task & Activity
  const fetchTaskDetails = useCallback(async () => {
    setLoading(true);
    try {
      const taskData = await api.tasks.get(projectId, taskId);
      setTask(taskData);
      setFormData({
        title: taskData.title || '',
        description: taskData.description || '',
        status: taskData.status || 'TODO',
        priority: taskData.priority || 'MEDIUM',
        story_points:
          taskData.story_points !== null && taskData.story_points !== undefined
            ? taskData.story_points
            : '',
        due_date: taskData.due_date ? taskData.due_date.slice(0, 10) : '',
        assignee_id: taskData.assignee_id ? String(taskData.assignee_id) : '',
        sprint_id: taskData.sprint_id ? String(taskData.sprint_id) : '',
      });
      setHasChanges(false);
    } catch (err) {
      showToast(err.message || 'Failed to load task details', 'error');
    } finally {
      setLoading(false);
    }
  }, [projectId, taskId, showToast]);

  const fetchActivity = useCallback(async () => {
    setLoadingActivity(true);
    try {
      const logs = await api.tasks.getActivity(projectId, taskId);
      setActivityLogs(logs || []);
    } catch (err) {
      console.warn('Failed to load activity logs:', err);
    } finally {
      setLoadingActivity(false);
    }
  }, [projectId, taskId]);

  useEffect(() => {
    fetchTaskDetails();
    fetchActivity();
  }, [fetchTaskDetails, fetchActivity]);

  const handleFieldChange = (field, value) => {
    setFormData((prev) => {
      const next = { ...prev, [field]: value };
      if (!task) return next;

      // Check if anything is different from loaded task
      const changed =
        next.title !== (task.title || '') ||
        next.description !== (task.description || '') ||
        next.status !== (task.status || 'TODO') ||
        next.priority !== (task.priority || 'MEDIUM') ||
        String(next.story_points) !==
          String(task.story_points !== null && task.story_points !== undefined ? task.story_points : '') ||
        next.due_date !== (task.due_date ? task.due_date.slice(0, 10) : '') ||
        String(next.assignee_id) !== String(task.assignee_id || '') ||
        String(next.sprint_id) !== String(task.sprint_id || '');

      setHasChanges(changed);
      return next;
    });
  };

  // Quick status advance / transition
  const handleQuickStatusChange = async (newStatus) => {
    if (newStatus === formData.status) return;

    // If there are unsaved title/desc changes, warn or update form state
    handleFieldChange('status', newStatus);

    try {
      const updated = await api.tasks.update(projectId, taskId, {
        status: newStatus,
      });
      setTask(updated);
      showToast(`Status updated to ${newStatus.replace('_', ' ')}`, 'success');
      onTaskUpdated(updated);
      fetchActivity();
    } catch (err) {
      showToast(err.message || 'Failed to update status', 'error');
    }
  };

  // Save all task details
  const handleSaveDetails = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const updates = {
        title: formData.title.trim(),
        description: formData.description.trim() || null,
        status: formData.status,
        priority: formData.priority,
        story_points: formData.story_points !== '' ? parseInt(formData.story_points, 10) : null,
        due_date: formData.due_date || null,
      };

      let updated = await api.tasks.update(projectId, taskId, updates);

      // If assignee changed and user is manager, call assign endpoint
      const currentAssignee = task.assignee_id ? String(task.assignee_id) : '';
      if (isManager && formData.assignee_id !== currentAssignee) {
        updated = await api.tasks.assign(
          projectId,
          taskId,
          formData.assignee_id ? Number(formData.assignee_id) : null
        );
      }

      // If sprint changed and user is manager, call assignSprint endpoint
      const currentSprint = task.sprint_id ? String(task.sprint_id) : '';
      if (isManager && formData.sprint_id !== currentSprint) {
        updated = await api.tasks.assignSprint(
          projectId,
          taskId,
          formData.sprint_id ? Number(formData.sprint_id) : null
        );
      }

      setTask(updated);
      setHasChanges(false);
      showToast('Task updated successfully!', 'success');
      onTaskUpdated(updated);
      fetchActivity();
    } catch (err) {
      showToast(err.message || 'Failed to save changes', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Quick Assignee change (Manager only)
  const handleAssigneeChange = async (newAssigneeId) => {
    if (!isManager) {
      showToast('Only Project Managers can assign tasks.', 'error');
      return;
    }

    handleFieldChange('assignee_id', newAssigneeId);

    try {
      const updated = await api.tasks.assign(
        projectId,
        taskId,
        newAssigneeId ? Number(newAssigneeId) : null
      );
      setTask(updated);
      showToast('Assignee updated!', 'success');
      onTaskUpdated(updated);
      fetchActivity();
    } catch (err) {
      showToast(err.message || 'Failed to update assignee', 'error');
    }
  };

  // Quick Sprint change (Manager only)
  const handleSprintChange = async (newSprintId) => {
    if (!isManager) {
      showToast('Only Project Managers can assign sprints.', 'error');
      return;
    }

    handleFieldChange('sprint_id', newSprintId);

    try {
      const updated = await api.tasks.assignSprint(
        projectId,
        taskId,
        newSprintId ? Number(newSprintId) : null
      );
      setTask(updated);
      showToast('Sprint updated!', 'success');
      onTaskUpdated(updated);
      fetchActivity();
    } catch (err) {
      showToast(err.message || 'Failed to update sprint', 'error');
    }
  };

  // Delete Task
  const handleDeleteTask = async () => {
    if (!isManager) {
      showToast('Only Project Managers can delete tasks.', 'error');
      return;
    }

    setDeleting(true);
    try {
      await api.tasks.delete(projectId, taskId);
      showToast(`Task #${taskId} deleted.`, 'success');
      onTaskDeleted(taskId);
      onBack();
    } catch (err) {
      showToast(err.message || 'Failed to delete task', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyLink = () => {
    const url = `${window.location.origin}${window.location.pathname}#project=${projectId}&task=${taskId}`;
    navigator.clipboard.writeText(url);
    showToast('Task link copied to clipboard!', 'info');
  };

  // Filtered Activity Logs
  const filteredActivities = useMemo(() => {
    return activityLogs.filter((log) => {
      if (activityFilter === 'ALL') return true;
      if (activityFilter === 'STATUS') {
        return (
          log.action === 'MODIFIED' &&
          log.changes &&
          Object.prototype.hasOwnProperty.call(log.changes, 'status')
        );
      }
      if (activityFilter === 'ASSIGNMENT') {
        return log.action === 'ASSIGNED';
      }
      if (activityFilter === 'EDIT') {
        return log.action === 'MODIFIED';
      }
      return true;
    });
  }, [activityLogs, activityFilter]);

  // Render individual change item
  const renderChangeItem = (field, change) => {
    if (field === 'status') {
      return (
        <div key={field} className="activity-change-row">
          <span className="activity-change-field">Status:</span>
          <span className={`badge ${STATUS_BADGES[change.old] || 'badge-status-todo'}`}>
            {change.old}
          </span>
          <span className="activity-arrow">→</span>
          <span className={`badge ${STATUS_BADGES[change.new] || 'badge-status-todo'}`}>
            {change.new}
          </span>
        </div>
      );
    }

    if (field === 'priority') {
      return (
        <div key={field} className="activity-change-row">
          <span className="activity-change-field">Priority:</span>
          <span className={`badge ${PRIORITY_BADGES[change.old] || 'badge-priority-low'}`}>
            {change.old}
          </span>
          <span className="activity-arrow">→</span>
          <span className={`badge ${PRIORITY_BADGES[change.new] || 'badge-priority-low'}`}>
            {change.new}
          </span>
        </div>
      );
    }

    if (field === 'assignee_id') {
      const oldEmail = change.old && memberMap[change.old] ? memberMap[change.old].email : 'Unassigned';
      const newEmail = change.new && memberMap[change.new] ? memberMap[change.new].email : 'Unassigned';
      return (
        <div key={field} className="activity-change-row">
          <span className="activity-change-field">Assignee:</span>
          <span className="activity-val-old">{oldEmail}</span>
          <span className="activity-arrow">→</span>
          <span className="activity-val-new">{newEmail}</span>
        </div>
      );
    }

    if (field === 'sprint_id') {
      const oldSprint = change.old && sprintMap[change.old] ? sprintMap[change.old].name : change.old ? `Sprint #${change.old}` : 'Backlog';
      const newSprint = change.new && sprintMap[change.new] ? sprintMap[change.new].name : change.new ? `Sprint #${change.new}` : 'Backlog';
      return (
        <div key={field} className="activity-change-row">
          <span className="activity-change-field">Sprint:</span>
          <span className="activity-val-old">🏃 {oldSprint}</span>
          <span className="activity-arrow">→</span>
          <span className="activity-val-new">🏃 {newSprint}</span>
        </div>
      );
    }

    if (field === 'title') {
      return (
        <div key={field} className="activity-change-row">
          <span className="activity-change-field">Title:</span>
          <span className="activity-val-old">"{change.old}"</span>
          <span className="activity-arrow">→</span>
          <span className="activity-val-new">"{change.new}"</span>
        </div>
      );
    }

    if (field === 'description') {
      return (
        <div key={field} className="activity-change-row">
          <span className="activity-change-field">Description:</span>
          <span className="activity-val-new">Updated description text</span>
        </div>
      );
    }

    if (field === 'story_points') {
      return (
        <div key={field} className="activity-change-row">
          <span className="activity-change-field">Story Points:</span>
          <span className="activity-val-old">{change.old ?? 'None'}</span>
          <span className="activity-arrow">→</span>
          <span className="activity-val-new">{change.new ?? 'None'}</span>
        </div>
      );
    }

    if (field === 'due_date') {
      return (
        <div key={field} className="activity-change-row">
          <span className="activity-change-field">Due Date:</span>
          <span className="activity-val-old">{change.old ? change.old.slice(0, 10) : 'None'}</span>
          <span className="activity-arrow">→</span>
          <span className="activity-val-new">{change.new ? change.new.slice(0, 10) : 'None'}</span>
        </div>
      );
    }

    // Default fallback
    return (
      <div key={field} className="activity-change-row">
        <span className="activity-change-field">{field}:</span>
        <span className="activity-val-old">{String(change.old ?? '')}</span>
        <span className="activity-arrow">→</span>
        <span className="activity-val-new">{String(change.new ?? '')}</span>
      </div>
    );
  };

  const isOverdue = (dueDate, status) => {
    if (!dueDate || status === 'DONE' || status === 'CANCELLED') return false;
    const due = new Date(dueDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return due < today;
  };

  if (loading) {
    return (
      <div className="task-detail-page animate-fade-in">
        <div className="empty-state" style={{ minHeight: '60vh' }}>
          <div className="brand-icon" style={{ animation: 'pulseGlow 1.5s infinite' }}>
            ⚡
          </div>
          <h3>Loading task details...</h3>
          <p>Fetching entity attributes and audit history.</p>
        </div>
      </div>
    );
  }

  if (!task) {
    return (
      <div className="task-detail-page animate-fade-in">
        <div className="empty-state" style={{ minHeight: '60vh' }}>
          <div className="empty-icon">⚠️</div>
          <h3>Task Not Found</h3>
          <p>The requested task does not exist or has been deleted.</p>
          <button className="btn btn-primary" onClick={onBack}>
            ← Back to Board
          </button>
        </div>
      </div>
    );
  }

  const assigneeMember = task.assignee_id ? memberMap[task.assignee_id] : null;
  const overdue = isOverdue(task.due_date, task.status);

  return (
    <div className="task-detail-page animate-fade-in">
      {/* Breadcrumb Navigation & Top Action Bar */}
      <div className="task-detail-header-bar">
        <div className="task-detail-breadcrumbs">
          <button className="breadcrumb-back-btn" onClick={onBack} title="Back to Project View">
            ← Back to Project
          </button>
          <span className="breadcrumb-separator">/</span>
          <span className="breadcrumb-item">{currentProject?.name || 'Project'}</span>
          <span className="breadcrumb-separator">/</span>
          <span className="breadcrumb-item">Tasks</span>
          <span className="breadcrumb-separator">/</span>
          <span className="breadcrumb-item current">TASK-{task.id}</span>
        </div>

        <div className="task-detail-top-actions">
          <button
            className="btn btn-outline btn-sm"
            onClick={handleCopyLink}
            title="Copy shareable link to this task"
          >
            🔗 Copy Link
          </button>

          <button
            className="btn btn-outline btn-sm"
            onClick={() => {
              fetchTaskDetails();
              fetchActivity();
              showToast('Task reloaded', 'info');
            }}
            title="Reload task & activity"
          >
            🔄 Refresh
          </button>

          {isManager && (
            confirmDelete ? (
              <div style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={handleDeleteTask}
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
                title="Soft delete task (Manager only)"
              >
                Delete Task
              </button>
            )
          )}

          <button
            className={`btn btn-primary ${hasChanges ? 'btn-pulse' : ''}`}
            onClick={handleSaveDetails}
            disabled={saving || !hasChanges}
          >
            {saving ? 'Saving...' : hasChanges ? '💾 Save Changes' : '✓ Saved'}
          </button>
        </div>
      </div>

      {/* Main Grid Layout */}
      <div className="task-detail-layout">
        {/* Left Column: Primary Content & History */}
        <div className="task-detail-main">
          {/* Header Title Card */}
          <div className="task-card-section">
            <div className="task-title-meta-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <span className="task-id-pill">TASK-{task.id}</span>
                <span className={`badge ${STATUS_BADGES[task.status] || 'badge-status-todo'}`}>
                  {task.status.replace('_', ' ')}
                </span>
                <span className={`badge ${PRIORITY_BADGES[task.priority] || 'badge-priority-low'}`}>
                  {task.priority}
                </span>
                {overdue && <span className="badge badge-overdue">⚠️ Overdue</span>}
                {task.status === 'DONE' && (
                  <span className="badge badge-completed">🎉 Completed</span>
                )}
              </div>

              {hasChanges && (
                <span className="unsaved-badge animate-fade-in">
                  Unsaved changes
                </span>
              )}
            </div>

            {/* Editable Title */}
            <div className="form-group" style={{ marginTop: '1rem', marginBottom: '1.25rem' }}>
              <input
                type="text"
                className="task-title-input"
                placeholder="Task title..."
                value={formData.title}
                onChange={(e) => handleFieldChange('title', e.target.value)}
              />
            </div>

            {/* Status Workflow Stepper */}
            <div className="status-workflow-container">
              <span className="status-workflow-label">Workflow Stage:</span>
              <div className="status-workflow-stepper">
                {STATUSES.map((s) => {
                  const isActive = formData.status === s.value;
                  return (
                    <button
                      key={s.value}
                      type="button"
                      className={`status-workflow-step ${isActive ? 'active' : ''}`}
                      onClick={() => handleQuickStatusChange(s.value)}
                      title={`Move to ${s.label}`}
                    >
                      <span className="step-dot" style={{ backgroundColor: s.color }} />
                      <span className="step-label">{s.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Description Section */}
            <div className="form-group" style={{ marginTop: '1.5rem' }}>
              <label className="form-label" style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                Description & Acceptance Criteria
              </label>
              <textarea
                className="form-textarea task-description-area"
                rows={6}
                placeholder="Add rich details, acceptance criteria, or implementation notes..."
                value={formData.description}
                onChange={(e) => handleFieldChange('description', e.target.value)}
              />
            </div>
          </div>

          {/* Activity & History Log Section */}
          <div className="task-card-section" style={{ marginTop: '1.5rem' }}>
            <div className="activity-section-header">
              <div className="activity-header-left">
                <span style={{ fontSize: '1.2rem' }}>📜</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem' }}>Task Activity & History</h3>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Complete audit trail of changes, assignments, and workflow transitions.
                  </p>
                </div>
              </div>

              {/* Filter Pills */}
              <div className="activity-filter-pills">
                <button
                  type="button"
                  className={`activity-filter-pill ${activityFilter === 'ALL' ? 'active' : ''}`}
                  onClick={() => setActivityFilter('ALL')}
                >
                  All ({activityLogs.length})
                </button>
                <button
                  type="button"
                  className={`activity-filter-pill ${activityFilter === 'STATUS' ? 'active' : ''}`}
                  onClick={() => setActivityFilter('STATUS')}
                >
                  Status
                </button>
                <button
                  type="button"
                  className={`activity-filter-pill ${activityFilter === 'ASSIGNMENT' ? 'active' : ''}`}
                  onClick={() => setActivityFilter('ASSIGNMENT')}
                >
                  Assignments
                </button>
                <button
                  type="button"
                  className={`activity-filter-pill ${activityFilter === 'EDIT' ? 'active' : ''}`}
                  onClick={() => setActivityFilter('EDIT')}
                >
                  Edits
                </button>
              </div>
            </div>

            {/* Timeline List */}
            {loadingActivity ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                Loading activity logs...
              </div>
            ) : filteredActivities.length === 0 ? (
              <div className="activity-empty">
                <div style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>📋</div>
                <p>No activity recorded for this filter.</p>
              </div>
            ) : (
              <div className="activity-timeline">
                {filteredActivities.map((log) => {
                  let actionBadge = 'badge-action-mod';
                  let actionIcon = '✏️';
                  let actionText = 'modified the task';

                  if (log.action === 'CREATED') {
                    actionBadge = 'badge-action-create';
                    actionIcon = '✨';
                    actionText = 'created this task';
                  } else if (log.action === 'ASSIGNED') {
                    actionBadge = 'badge-action-assign';
                    actionIcon = '👤';
                    actionText = 'updated task assignment';
                  } else if (log.action === 'DELETED') {
                    actionBadge = 'badge-action-delete';
                    actionIcon = '🗑️';
                    actionText = 'deleted this task';
                  }

                  const actorName = log.actor_name || 'System User';

                  return (
                    <div key={log.id} className="timeline-item">
                      <div className="timeline-connector" />
                      <div className={`timeline-icon ${actionBadge}`}>{actionIcon}</div>

                      <div className="timeline-card">
                        <div className="timeline-card-header">
                          <div className="timeline-actor-info">
                            <span className="timeline-actor-name">{actorName}</span>
                            <span className="timeline-action-desc">{actionText}</span>
                          </div>
                          <span
                            className="timeline-timestamp"
                            title={new Date(log.created_at).toLocaleString()}
                          >
                            {formatRelativeTime(log.created_at)}
                          </span>
                        </div>

                        {/* Detailed changes display */}
                        {log.changes && Object.keys(log.changes).length > 0 && (
                          <div className="timeline-changes">
                            {Object.entries(log.changes).map(([field, change]) =>
                              renderChangeItem(field, change)
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Properties & Metadata Sidebar */}
        <div className="task-detail-sidebar">
          {/* Attributes Card */}
          <div className="sidebar-card">
            <h4 className="sidebar-card-title">Attributes & Assignment</h4>

            {/* Assignee */}
            <div className="sidebar-property">
              <div className="sidebar-label-row">
                <span className="sidebar-label">Assignee</span>
                {!isManager && (
                  <span className="sidebar-badge-lock" title="Only managers can assign">
                    🔒 Manager Only
                  </span>
                )}
              </div>

              {assigneeMember ? (
                <div className="assignee-active-box">
                  <div className="user-avatar" style={{ width: '28px', height: '28px', fontSize: '0.75rem' }}>
                    {assigneeMember.email.charAt(0).toUpperCase()}
                  </div>
                  <div className="assignee-info-text">
                    <span className="assignee-name">{assigneeMember.email.split('@')[0]}</span>
                    <span className="assignee-email">{assigneeMember.email}</span>
                  </div>
                </div>
              ) : (
                <div className="assignee-unassigned-box">
                  <span>👤 Unassigned</span>
                </div>
              )}

              {isManager && (
                <select
                  className="form-select"
                  style={{ marginTop: '0.5rem', fontSize: '0.85rem' }}
                  value={formData.assignee_id}
                  onChange={(e) => handleAssigneeChange(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.email} ({m.role})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Sprint Section */}
            <div className="sidebar-property">
              <div className="sidebar-label-row">
                <span className="sidebar-label">Sprint</span>
                {!isManager && (
                  <span className="sidebar-badge-lock" title="Only managers can assign sprint">
                    🔒 Manager Only
                  </span>
                )}
              </div>

              {task.sprint_id && sprintMap[task.sprint_id] ? (
                <div className="assignee-active-box">
                  <div className="user-avatar" style={{ width: '28px', height: '28px', fontSize: '0.85rem', background: 'var(--primary-gradient)' }}>
                    🏃
                  </div>
                  <div className="assignee-info-text">
                    <span className="assignee-name">{sprintMap[task.sprint_id].name}</span>
                    <span className="assignee-email">
                      {sprintMap[task.sprint_id].start_date ? `${sprintMap[task.sprint_id].start_date} → ${sprintMap[task.sprint_id].end_date}` : 'No dates set'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="assignee-unassigned-box">
                  <span>🏃 Backlog (No Sprint)</span>
                </div>
              )}

              {isManager && (
                <select
                  className="form-select"
                  style={{ marginTop: '0.5rem', fontSize: '0.85rem' }}
                  value={formData.sprint_id}
                  onChange={(e) => handleSprintChange(e.target.value)}
                >
                  <option value="">No Sprint (Backlog)</option>
                  {sprints.map((s) => (
                    <option key={s.id} value={s.id}>
                      🏃 {s.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Status Selector */}
            <div className="sidebar-property">
              <label className="sidebar-label">Status</label>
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

            {/* Priority Selector */}
            <div className="sidebar-property">
              <label className="sidebar-label">Priority</label>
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

            {/* Story Points */}
            <div className="sidebar-property">
              <label className="sidebar-label">Story Points</label>
              <input
                type="number"
                min="0"
                max="100"
                className="form-input"
                placeholder="e.g. 3, 5, 8"
                value={formData.story_points}
                onChange={(e) => handleFieldChange('story_points', e.target.value)}
              />
            </div>

            {/* Due Date */}
            <div className="sidebar-property">
              <label className="sidebar-label">Due Date</label>
              <input
                type="date"
                className="form-input"
                value={formData.due_date}
                onChange={(e) => handleFieldChange('due_date', e.target.value)}
              />
              {overdue && (
                <div style={{ color: '#ef4444', fontSize: '0.75rem', marginTop: '0.25rem', fontWeight: 600 }}>
                  ⚠️ Task is past its due date!
                </div>
              )}
            </div>
          </div>

          {/* Audit & Metadata Card */}
          <div className="sidebar-card">
            <h4 className="sidebar-card-title">Task Metadata & Audit</h4>

            <div className="metadata-list">
              <div className="metadata-row">
                <span className="metadata-key">Project:</span>
                <span className="metadata-val">{currentProject?.name || `#${projectId}`}</span>
              </div>
              <div className="metadata-row">
                <span className="metadata-key">Task ID:</span>
                <span className="metadata-val" style={{ fontFamily: 'var(--font-mono)' }}>
                  #{task.id}
                </span>
              </div>
              <div className="metadata-row">
                <span className="metadata-key">Created:</span>
                <span className="metadata-val">{new Date(task.created_at).toLocaleString()}</span>
              </div>
              <div className="metadata-row">
                <span className="metadata-key">Updated:</span>
                <span className="metadata-val">{new Date(task.updated_at).toLocaleString()}</span>
              </div>
              {task.completed_at && (
                <div className="metadata-row">
                  <span className="metadata-key">Completed:</span>
                  <span className="metadata-val" style={{ color: 'var(--status-done)', fontWeight: 600 }}>
                    {new Date(task.completed_at).toLocaleString()}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Quick Actions Card */}
          <div className="sidebar-card">
            <h4 className="sidebar-card-title">Quick Actions</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={handleCopyLink}
              >
                🔗 Copy Direct Link
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => {
                  navigator.clipboard.writeText(`TASK-${task.id}`);
                  showToast('Task ID copied!', 'info');
                }}
              >
                📋 Copy Task ID (TASK-{task.id})
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
