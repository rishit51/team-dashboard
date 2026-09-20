import React, { useState, useMemo } from 'react';
import { api } from '../api';

const SPRINT_STATUS_TABS = [
  { id: 'all', label: 'All Sprints' },
  { id: 'active', label: 'Active', icon: '🟢' },
  { id: 'upcoming', label: 'Upcoming', icon: '⏳' },
  { id: 'completed', label: 'Completed', icon: '✅' },
  { id: 'unscheduled', label: 'Unscheduled', icon: '📅' },
];

function getSprintStatus(sprint) {
  if (!sprint.start_date || !sprint.end_date) return 'unscheduled';
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const start = new Date(sprint.start_date);
  const end = new Date(sprint.end_date);

  if (now >= start && now <= end) return 'active';
  if (now < start) return 'upcoming';
  return 'completed';
}

function getDaysRemaining(endDate) {
  if (!endDate) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  const diff = Math.ceil((end - now) / (1000 * 60 * 60 * 24));
  return diff;
}

export function SprintsView({
  projectId,
  sprints = [],
  tasks = [],
  members = [],
  currentRole,
  onSelectTask,
  onOpenTaskPage,
  onOpenCreateTask,
  onSprintCreated,
  onSprintUpdated,
  onSprintDeleted,
  onTaskUpdated,
  showToast,
}) {
  const [activeTab, setActiveTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal / Form state for Create/Edit Sprint
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSprint, setEditingSprint] = useState(null);
  const [sprintForm, setSprintForm] = useState({
    name: '',
    start_date: '',
    end_date: '',
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  // Deleting state
  const [deletingSprintId, setDeletingSprintId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const isManager = currentRole === 'manager';

  // Map member user_id to email
  const memberMap = useMemo(() => {
    const map = {};
    members.forEach((m) => {
      map[m.user_id] = m.email;
    });
    return map;
  }, [members]);

  // Categorize sprints with computed statuses
  const sprintsWithStatus = useMemo(() => {
    return sprints.map((s) => ({
      ...s,
      computedStatus: getSprintStatus(s),
    }));
  }, [sprints]);

  // Current active sprint (if any)
  const activeSprint = useMemo(() => {
    return sprintsWithStatus.find((s) => s.computedStatus === 'active') || null;
  }, [sprintsWithStatus]);

  // Filter sprints based on tab & search
  const filteredSprints = useMemo(() => {
    return sprintsWithStatus.filter((s) => {
      const matchTab = activeTab === 'all' || s.computedStatus === activeTab;
      const matchSearch = s.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchTab && matchSearch;
    });
  }, [sprintsWithStatus, activeTab, searchQuery]);

  // Tasks mapped by sprint_id
  const tasksBySprint = useMemo(() => {
    const map = { backlog: [] };
    sprints.forEach((s) => {
      map[s.id] = [];
    });

    tasks.forEach((t) => {
      if (t.sprint_id && map[t.sprint_id]) {
        map[t.sprint_id].push(t);
      } else {
        map.backlog.push(t);
      }
    });

    return map;
  }, [sprints, tasks]);

  // Open modal for Create
  const handleOpenCreateModal = () => {
    setEditingSprint(null);
    setSprintForm({
      name: `Sprint ${sprints.length + 1}`,
      start_date: new Date().toISOString().slice(0, 10),
      end_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  // Open modal for Edit
  const handleOpenEditModal = (sprint, e) => {
    if (e) e.stopPropagation();
    setEditingSprint(sprint);
    setSprintForm({
      name: sprint.name,
      start_date: sprint.start_date || '',
      end_date: sprint.end_date || '',
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  // Submit create or edit
  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!sprintForm.name.trim()) {
      setFormError('Sprint name is required.');
      return;
    }

    if ((sprintForm.start_date && !sprintForm.end_date) || (!sprintForm.start_date && sprintForm.end_date)) {
      setFormError('Both start date and end date must be provided together, or leave both empty.');
      return;
    }

    if (sprintForm.start_date && sprintForm.end_date && sprintForm.start_date >= sprintForm.end_date) {
      setFormError('End date must be strictly after start date.');
      return;
    }

    setFormSubmitting(true);
    setFormError(null);

    try {
      if (editingSprint) {
        const updated = await api.sprints.update(projectId, editingSprint.id, {
          name: sprintForm.name.trim(),
          start_date: sprintForm.start_date || null,
          end_date: sprintForm.end_date || null,
        });
        showToast(`Sprint "${updated.name}" updated!`, 'success');
        if (onSprintUpdated) onSprintUpdated(updated);
      } else {
        const created = await api.sprints.create(projectId, {
          name: sprintForm.name.trim(),
          start_date: sprintForm.start_date || null,
          end_date: sprintForm.end_date || null,
        });
        showToast(`Sprint "${created.name}" created!`, 'success');
        if (onSprintCreated) onSprintCreated(created);
      }
      setIsModalOpen(false);
    } catch (err) {
      setFormError(err.message || 'Failed to save sprint.');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Delete sprint
  const handleDeleteSprint = async (sprintId, e) => {
    if (e) e.stopPropagation();
    if (!isManager) {
      showToast('Only Project Managers can delete sprints.', 'error');
      return;
    }

    setDeletingSprintId(sprintId);
    try {
      await api.sprints.delete(projectId, sprintId);
      showToast('Sprint deleted. Associated tasks moved to backlog.', 'success');
      if (onSprintDeleted) onSprintDeleted(sprintId);
      setConfirmDeleteId(null);
    } catch (err) {
      showToast(err.message || 'Failed to delete sprint', 'error');
    } finally {
      setDeletingSprintId(null);
    }
  };

  // Quick move task between sprints
  const handleAssignTaskToSprint = async (taskId, targetSprintId) => {
    if (!isManager) {
      showToast('Only Project Managers can assign tasks to sprints.', 'error');
      return;
    }

    try {
      const updated = await api.tasks.assignSprint(projectId, taskId, targetSprintId);
      showToast('Task sprint assignment updated', 'success');
      if (onTaskUpdated) onTaskUpdated(updated);
    } catch (err) {
      showToast(err.message || 'Failed to assign task to sprint', 'error');
    }
  };

  // Metrics helper for a sprint
  const getSprintMetrics = (sprintTasks = []) => {
    const total = sprintTasks.length;
    const completed = sprintTasks.filter((t) => t.status === 'DONE').length;
    const inProgress = sprintTasks.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'IN_REVIEW').length;
    const todo = sprintTasks.filter((t) => t.status === 'TODO' || t.status === 'BLOCKED').length;
    const totalPoints = sprintTasks.reduce((acc, t) => acc + (t.story_points || 0), 0);
    const completedPoints = sprintTasks
      .filter((t) => t.status === 'DONE')
      .reduce((acc, t) => acc + (t.story_points || 0), 0);
    const percentDone = total > 0 ? Math.round((completed / total) * 100) : 0;
    const pointsPercent = totalPoints > 0 ? Math.round((completedPoints / totalPoints) * 100) : 0;

    return { total, completed, inProgress, todo, totalPoints, completedPoints, percentDone, pointsPercent };
  };

  return (
    <div className="animate-fade-in sprints-view-container">
      {/* Top Header */}
      <div className="view-header">
        <div className="view-title-group">
          <h1>🏃 Sprints & Iteration Planning</h1>
          <p>Plan iterations, manage deliverables, and track velocity across development cycles.</p>
        </div>

        <div className="filter-bar">
          <div className="search-input-wrap">
            <span className="search-icon">🔍</span>
            <input
              type="text"
              className="form-input"
              placeholder="Search sprints..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {isManager && (
            <button className="btn btn-primary" onClick={handleOpenCreateModal}>
              <span>+</span> Create Sprint
            </button>
          )}
        </div>
      </div>

      {/* Active Sprint Spotlight Hero Banner (if active sprint exists) */}
      {activeSprint && (
        <div className="active-sprint-hero">
          <div className="active-sprint-top">
            <div className="active-sprint-badge-title">
              <span className="live-pulse-dot" />
              <span className="badge badge-status-in_progress" style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Active Sprint
              </span>
              <h2 style={{ fontSize: '1.4rem', margin: 0 }}>{activeSprint.name}</h2>
            </div>

            <div className="active-sprint-dates">
              <span>📅 {activeSprint.start_date} to {activeSprint.end_date}</span>
              {getDaysRemaining(activeSprint.end_date) !== null && (
                <span className="days-pill">
                  ⏱️ {getDaysRemaining(activeSprint.end_date)} days remaining
                </span>
              )}
              {isManager && (
                <button
                  className="btn btn-outline btn-sm"
                  onClick={(e) => handleOpenEditModal(activeSprint, e)}
                  title="Edit Sprint Dates"
                >
                  Edit Sprint ✏️
                </button>
              )}
            </div>
          </div>

          {/* Active Sprint Progress Stats */}
          {(() => {
            const metrics = getSprintMetrics(tasksBySprint[activeSprint.id] || []);
            return (
              <div className="active-sprint-stats-grid">
                <div className="sprint-stat-item">
                  <span className="stat-label">Tasks Progress</span>
                  <div className="stat-value-row">
                    <span className="stat-val">{metrics.completed}/{metrics.total}</span>
                    <span className="stat-percentage">{metrics.percentDone}%</span>
                  </div>
                  <div className="progress-bar-bg">
                    <div
                      className="progress-bar-fill"
                      style={{ width: `${metrics.percentDone}%`, background: 'var(--status-done)' }}
                    />
                  </div>
                </div>

                <div className="sprint-stat-item">
                  <span className="stat-label">Story Points Burndown</span>
                  <div className="stat-value-row">
                    <span className="stat-val">{metrics.completedPoints}/{metrics.totalPoints} pts</span>
                    <span className="stat-percentage">{metrics.pointsPercent}%</span>
                  </div>
                  <div className="progress-bar-bg">
                    <div
                      className="progress-bar-fill"
                      style={{ width: `${metrics.pointsPercent}%`, background: 'var(--primary-gradient)' }}
                    />
                  </div>
                </div>

                <div className="sprint-stat-item sprint-stat-breakdown">
                  <span className="stat-label">Work Breakdown</span>
                  <div className="breakdown-chips">
                    <span className="breakdown-chip" style={{ color: '#94a3b8' }}>
                      To Do: {metrics.todo}
                    </span>
                    <span className="breakdown-chip" style={{ color: '#3b82f6' }}>
                      In Progress: {metrics.inProgress}
                    </span>
                    <span className="breakdown-chip" style={{ color: '#10b981' }}>
                      Done: {metrics.completed}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Sprints Status Navigation Tabs */}
      <div className="sprint-nav-tabs">
        {SPRINT_STATUS_TABS.map((tab) => {
          const count =
            tab.id === 'all'
              ? sprints.length
              : sprintsWithStatus.filter((s) => s.computedStatus === tab.id).length;

          return (
            <button
              key={tab.id}
              className={`sprint-nav-tab ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <span>{tab.icon || '📁'}</span>
              <span>{tab.label}</span>
              <span className="sprint-tab-count">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Sprints Content Area */}
      <div className="sprints-layout">
        {/* Sprint Iteration Cards List */}
        <div className="sprints-column">
          {filteredSprints.length === 0 ? (
            <div className="empty-state" style={{ padding: '3rem 1.5rem', background: 'var(--bg-card)', borderRadius: 'var(--radius-lg)' }}>
              <div className="empty-icon">🏃</div>
              <h3>No Sprints Found</h3>
              <p>No sprints match your filter. Create a new sprint to begin organizing iterations.</p>
              {isManager && (
                <button className="btn btn-primary" onClick={handleOpenCreateModal} style={{ marginTop: '0.75rem' }}>
                  Create First Sprint
                </button>
              )}
            </div>
          ) : (
            filteredSprints.map((sprint) => {
              const sprintTasks = tasksBySprint[sprint.id] || [];
              const metrics = getSprintMetrics(sprintTasks);
              const daysLeft = getDaysRemaining(sprint.end_date);

              let statusBadgeClass = 'badge-role-member';
              let statusText = 'Unscheduled';

              if (sprint.computedStatus === 'active') {
                statusBadgeClass = 'badge-status-in_progress';
                statusText = 'Active';
              } else if (sprint.computedStatus === 'upcoming') {
                statusBadgeClass = 'badge-status-todo';
                statusText = 'Upcoming';
              } else if (sprint.computedStatus === 'completed') {
                statusBadgeClass = 'badge-status-done';
                statusText = 'Completed';
              }

              return (
                <div key={sprint.id} className="sprint-card-block">
                  <div className="sprint-card-header">
                    <div className="sprint-card-title-group">
                      <span className={`badge ${statusBadgeClass}`}>{statusText}</span>
                      <h3 className="sprint-title">{sprint.name}</h3>
                      {sprint.start_date && sprint.end_date ? (
                        <span className="sprint-dates-text">
                          📅 {sprint.start_date} → {sprint.end_date}
                          {sprint.computedStatus === 'active' && daysLeft !== null && (
                            <span style={{ color: '#38bdf8', marginLeft: '0.5rem', fontWeight: 600 }}>
                              ({daysLeft}d left)
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="sprint-dates-text" style={{ color: 'var(--text-faint)' }}>
                          No dates scheduled
                        </span>
                      )}
                    </div>

                    <div className="sprint-header-actions">
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => onOpenCreateTask('TODO')}
                        title="Add task directly to this project"
                      >
                        + Task
                      </button>

                      {isManager && (
                        <>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={(e) => handleOpenEditModal(sprint, e)}
                            title="Edit sprint name & dates"
                          >
                            Edit
                          </button>

                          {confirmDeleteId === sprint.id ? (
                            <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                              <button
                                className="btn btn-danger btn-sm"
                                disabled={deletingSprintId === sprint.id}
                                onClick={(e) => handleDeleteSprint(sprint.id, e)}
                              >
                                {deletingSprintId === sprint.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                className="btn btn-outline btn-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteId(null);
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteId(sprint.id);
                              }}
                              title="Delete sprint (moves tasks to backlog)"
                            >
                              ✕
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Summary Bar */}
                  <div className="sprint-metrics-bar">
                    <div className="metric-pill">
                      <span>Tasks:</span>
                      <strong>{metrics.total}</strong>
                    </div>
                    <div className="metric-pill">
                      <span>Completed:</span>
                      <strong style={{ color: 'var(--status-done)' }}>{metrics.completed}</strong>
                    </div>
                    <div className="metric-pill">
                      <span>Story Points:</span>
                      <strong>{metrics.totalPoints} pts</strong>
                    </div>
                    <div className="metric-pill" style={{ flex: 1 }}>
                      <div className="progress-bar-bg" style={{ height: '6px' }}>
                        <div
                          className="progress-bar-fill"
                          style={{ width: `${metrics.percentDone}%`, background: 'var(--status-done)' }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Tasks List inside this Sprint */}
                  <div className="sprint-task-list">
                    {sprintTasks.length === 0 ? (
                      <div className="sprint-task-empty">
                        <span>No tasks in this sprint yet.</span>
                        {isManager && (
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-faint)' }}>
                            Assign tasks from the Backlog below or create a new task.
                          </span>
                        )}
                      </div>
                    ) : (
                      sprintTasks.map((task) => {
                        const assignee = task.assignee_id ? memberMap[task.assignee_id] : null;

                        return (
                          <div
                            key={task.id}
                            className="sprint-task-row"
                            onClick={() => (onOpenTaskPage ? onOpenTaskPage(task.id) : onSelectTask(task))}
                          >
                            <div className="sprint-task-left">
                              <span className="task-id-pill" style={{ fontSize: '0.72rem', padding: '0.1rem 0.35rem' }}>
                                #{task.id}
                              </span>
                              <span className="sprint-task-title">{task.title}</span>
                            </div>

                            <div className="sprint-task-right">
                              <span className={`badge badge-status-${task.status.toLowerCase()}`} style={{ fontSize: '0.7rem' }}>
                                {task.status.replace('_', ' ')}
                              </span>

                              <span className={`badge badge-priority-${task.priority.toLowerCase()}`} style={{ fontSize: '0.7rem' }}>
                                {task.priority}
                              </span>

                              {task.story_points !== null && (
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                                  {task.story_points} pts
                                </span>
                              )}

                              {assignee ? (
                                <span
                                  style={{
                                    fontSize: '0.75rem',
                                    color: 'var(--text-muted)',
                                    maxWidth: '100px',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={`Assigned to: ${assignee}`}
                                >
                                  👤 {assignee.split('@')[0]}
                                </span>
                              ) : (
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>
                                  Unassigned
                                </span>
                              )}

                              {isManager && (
                                <button
                                  className="btn-icon btn-sm"
                                  style={{ width: '22px', height: '22px', fontSize: '0.7rem' }}
                                  title="Send back to Backlog"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAssignTaskToSprint(task.id, null);
                                  }}
                                >
                                  ↩
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Backlog Section: Unassigned Tasks */}
          <div className="sprint-card-block backlog-block">
            <div className="sprint-card-header">
              <div className="sprint-card-title-group">
                <span className="badge badge-role-member">Backlog</span>
                <h3 className="sprint-title">Product Backlog (Unassigned to Sprint)</h3>
                <span className="sprint-dates-text">
                  Tasks ready for sprint planning and prioritization ({tasksBySprint.backlog?.length || 0} tasks)
                </span>
              </div>
            </div>

            <div className="sprint-task-list">
              {tasksBySprint.backlog?.length === 0 ? (
                <div className="sprint-task-empty">
                  <span>Backlog is empty! All tasks are assigned to sprints.</span>
                </div>
              ) : (
                tasksBySprint.backlog.map((task) => {
                  const assignee = task.assignee_id ? memberMap[task.assignee_id] : null;

                  return (
                    <div
                      key={task.id}
                      className="sprint-task-row backlog-task-row"
                      onClick={() => (onOpenTaskPage ? onOpenTaskPage(task.id) : onSelectTask(task))}
                    >
                      <div className="sprint-task-left">
                        <span className="task-id-pill" style={{ fontSize: '0.72rem', padding: '0.1rem 0.35rem' }}>
                          #{task.id}
                        </span>
                        <span className="sprint-task-title">{task.title}</span>
                      </div>

                      <div className="sprint-task-right">
                        <span className={`badge badge-status-${task.status.toLowerCase()}`} style={{ fontSize: '0.7rem' }}>
                          {task.status.replace('_', ' ')}
                        </span>

                        <span className={`badge badge-priority-${task.priority.toLowerCase()}`} style={{ fontSize: '0.7rem' }}>
                          {task.priority}
                        </span>

                        {task.story_points !== null && (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                            {task.story_points} pts
                          </span>
                        )}

                        {assignee ? (
                          <span
                            style={{
                              fontSize: '0.75rem',
                              color: 'var(--text-muted)',
                              maxWidth: '100px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={`Assigned to: ${assignee}`}
                          >
                            👤 {assignee.split('@')[0]}
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-faint)' }}>
                            Unassigned
                          </span>
                        )}

                        {isManager && sprints.length > 0 && (
                          <select
                            className="form-select"
                            style={{ fontSize: '0.75rem', padding: '0.15rem 0.45rem', width: 'auto' }}
                            value=""
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              if (e.target.value) {
                                handleAssignTaskToSprint(task.id, Number(e.target.value));
                              }
                            }}
                          >
                            <option value="">+ Move to Sprint...</option>
                            {sprints.map((s) => (
                              <option key={s.id} value={s.id}>
                                🏃 {s.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Create / Edit Sprint Modal */}
      {isModalOpen && (
        <div className="modal-overlay animate-fade-in" onClick={() => setIsModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editingSprint ? 'Edit Sprint Details' : 'Create New Sprint'}</h3>
              <button className="btn-icon" onClick={() => setIsModalOpen(false)}>✕</button>
            </div>

            <form onSubmit={handleFormSubmit}>
              <div className="modal-body">
                {formError && (
                  <div
                    style={{
                      padding: '0.75rem 1rem',
                      marginBottom: '1rem',
                      borderRadius: 'var(--radius-md)',
                      background: 'rgba(239, 68, 68, 0.15)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#f87171',
                      fontSize: '0.85rem',
                    }}
                  >
                    {formError}
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Sprint Name</label>
                  <input
                    type="text"
                    required
                    className="form-input"
                    placeholder="e.g. Sprint 1 - Foundation & Auth"
                    value={sprintForm.name}
                    onChange={(e) => setSprintForm((p) => ({ ...p, name: e.target.value }))}
                    autoFocus
                    disabled={formSubmitting}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">Start Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={sprintForm.start_date}
                      onChange={(e) => setSprintForm((p) => ({ ...p, start_date: e.target.value }))}
                      disabled={formSubmitting}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">End Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={sprintForm.end_date}
                      onChange={(e) => setSprintForm((p) => ({ ...p, end_date: e.target.value }))}
                      disabled={formSubmitting}
                    />
                  </div>
                </div>

                <p style={{ fontSize: '0.75rem', color: 'var(--text-faint)', marginTop: '0.5rem' }}>
                  💡 Both start and end dates must be provided together, or leave both empty for an unscheduled sprint backlog iteration.
                </p>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setIsModalOpen(false)}
                  disabled={formSubmitting}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={formSubmitting}>
                  {formSubmitting ? 'Saving...' : editingSprint ? 'Update Sprint' : 'Create Sprint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
