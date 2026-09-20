import React, { useState, useMemo } from 'react';
import { api } from '../api';

const COLUMNS = [
  { id: 'TODO', title: 'To Do', color: 'var(--status-todo)', dotColor: '#94a3b8' },
  { id: 'IN_PROGRESS', title: 'In Progress', color: 'var(--status-in-progress)', dotColor: '#3b82f6' },
  { id: 'IN_REVIEW', title: 'In Review', color: 'var(--status-in-review)', dotColor: '#a855f7' },
  { id: 'BLOCKED', title: 'Blocked', color: 'var(--status-blocked)', dotColor: '#f59e0b' },
  { id: 'DONE', title: 'Done', color: 'var(--status-done)', dotColor: '#10b981' },
];

export function KanbanBoardView({
  tasks,
  members,
  sprints = [],
  currentRole,
  projectId,
  onSelectTask,
  onOpenTaskPage,
  onOpenCreateTask,
  onTaskUpdated,
  showToast,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [sprintFilter, setSprintFilter] = useState('ALL'); // 'ALL' | 'BACKLOG' | sprint_id
  const [movingTaskId, setMovingTaskId] = useState(null);

  // Map member user_id to email
  const memberMap = useMemo(() => {
    const map = {};
    members.forEach((m) => {
      map[m.user_id] = m.email;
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

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      const matchesSearch =
        t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (t.description && t.description.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchesPriority = priorityFilter === 'ALL' || t.priority === priorityFilter;

      let matchesSprint = true;
      if (sprintFilter === 'BACKLOG') {
        matchesSprint = !t.sprint_id;
      } else if (sprintFilter !== 'ALL') {
        matchesSprint = t.sprint_id === Number(sprintFilter);
      }

      return matchesSearch && matchesPriority && matchesSprint;
    });
  }, [tasks, searchQuery, priorityFilter, sprintFilter]);

  const handleQuickAdvance = async (e, task) => {
    e.stopPropagation();
    const currentIndex = COLUMNS.findIndex((col) => col.id === task.status);
    if (currentIndex === -1 || currentIndex === COLUMNS.length - 1) return;

    const nextStatus = COLUMNS[currentIndex + 1].id;
    setMovingTaskId(task.id);
    try {
      const updated = await api.tasks.update(projectId, task.id, {
        status: nextStatus,
      });
      onTaskUpdated(updated);
      showToast(`Moved to ${COLUMNS[currentIndex + 1].title}`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to move task', 'error');
    } finally {
      setMovingTaskId(null);
    }
  };

  const getPriorityBadgeClass = (priority) => {
    switch (priority) {
      case 'CRITICAL':
        return 'badge-priority-critical';
      case 'HIGH':
        return 'badge-priority-high';
      case 'MEDIUM':
        return 'badge-priority-medium';
      case 'LOW':
      default:
        return 'badge-priority-low';
    }
  };

  const isOverdue = (dueDate, status) => {
    if (!dueDate || status === 'DONE') return false;
    const due = new Date(dueDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return due < today;
  };

  return (
    <div className="animate-fade-in">
      {/* Board Controls */}
      <div className="view-header">
        <div className="view-title-group">
          <h1>Agile Kanban Board</h1>
          <p>Track sprints, manage workflow stages, and advance team deliverables.</p>
        </div>

        <div className="filter-bar">
          <div className="search-input-wrap">
            <span className="search-icon">🔍</span>
            <input
              type="text"
              className="form-input"
              placeholder="Search tasks..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className="form-select"
            style={{ width: 'auto' }}
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
          >
            <option value="ALL">All Priorities</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>

          <select
            className="form-select"
            style={{ width: 'auto' }}
            value={sprintFilter}
            onChange={(e) => setSprintFilter(e.target.value)}
          >
            <option value="ALL">All Sprints & Backlog</option>
            <option value="BACKLOG">Backlog Only (No Sprint)</option>
            {sprints.map((s) => (
              <option key={s.id} value={s.id}>
                🏃 {s.name}
              </option>
            ))}
          </select>

          <button className="btn btn-primary" onClick={() => onOpenCreateTask('TODO')}>
            <span>+</span> New Task
          </button>
        </div>
      </div>

      {/* Kanban Columns */}
      <div className="kanban-board">
        {COLUMNS.map((column, idx) => {
          const columnTasks = filteredTasks.filter((t) => t.status === column.id);

          return (
            <div key={column.id} className="kanban-column">
              <div className="column-header">
                <div className="column-title-wrap">
                  <div className="column-dot" style={{ backgroundColor: column.dotColor }} />
                  <span className="column-title">{column.title}</span>
                  <span className="column-count">{columnTasks.length}</span>
                </div>
                <button
                  className="btn-icon btn-sm"
                  title={`Add task to ${column.title}`}
                  onClick={() => onOpenCreateTask(column.id)}
                >
                  +
                </button>
              </div>

              <div className="column-cards">
                {columnTasks.length === 0 ? (
                  <div
                    style={{
                      padding: '2rem 1rem',
                      textAlign: 'center',
                      color: 'var(--text-faint)',
                      fontSize: '0.85rem',
                      border: '1px dashed var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    No tasks in {column.title.toLowerCase()}
                  </div>
                ) : (
                  columnTasks.map((task) => {
                    const assigneeEmail = task.assignee_id ? memberMap[task.assignee_id] : null;
                    const overdue = isOverdue(task.due_date, task.status);

                    return (
                      <div
                        key={task.id}
                        className="task-card"
                        onClick={() => onSelectTask(task)}
                      >
                        <div className="task-card-top">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <span className={`badge ${getPriorityBadgeClass(task.priority)}`}>
                              {task.priority}
                            </span>
                            {task.story_points !== null && (
                              <span
                                style={{
                                  fontSize: '0.75rem',
                                  color: 'var(--text-faint)',
                                  fontFamily: 'var(--font-mono)',
                                }}
                              >
                                {task.story_points} pts
                              </span>
                            )}
                            {task.sprint_id && sprintMap[task.sprint_id] && (
                              <span
                                style={{
                                  fontSize: '0.7rem',
                                  padding: '0.1rem 0.4rem',
                                  borderRadius: 'var(--radius-sm)',
                                  background: 'rgba(99, 102, 241, 0.12)',
                                  border: '1px solid rgba(99, 102, 241, 0.25)',
                                  color: '#a5b4fc',
                                  fontWeight: 600,
                                }}
                                title={`Sprint: ${sprintMap[task.sprint_id].name}`}
                              >
                                🏃 {sprintMap[task.sprint_id].name}
                              </span>
                            )}
                          </div>

                          {onOpenTaskPage && (
                            <button
                              type="button"
                              className="btn-icon btn-sm"
                              style={{ width: '24px', height: '24px', fontSize: '0.75rem', padding: 0 }}
                              title="Open Dedicated Task Page"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenTaskPage(task.id);
                              }}
                            >
                              ↗
                            </button>
                          )}
                        </div>

                        <div
                          className="task-card-title"
                          onClick={(e) => {
                            if (onOpenTaskPage) {
                              e.stopPropagation();
                              onOpenTaskPage(task.id);
                            }
                          }}
                          style={{ cursor: 'pointer' }}
                          title="Click to open dedicated task page"
                        >
                          {task.title}
                        </div>

                        {task.description && (
                          <p
                            style={{
                              fontSize: '0.8rem',
                              color: 'var(--text-muted)',
                              lineHeight: '1.4',
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            }}
                          >
                            {task.description}
                          </p>
                        )}

                        <div className="task-card-footer">
                          <div className="task-card-meta">
                            {task.due_date && (
                              <span
                                className="meta-item"
                                style={{
                                  color: overdue ? '#f87171' : 'inherit',
                                  fontWeight: overdue ? '700' : 'normal',
                                }}
                                title={overdue ? 'Overdue' : 'Due date'}
                              >
                                📅 {task.due_date.slice(5)}
                              </span>
                            )}
                            {assigneeEmail ? (
                              <span
                                className="meta-item"
                                title={`Assigned to: ${assigneeEmail}`}
                                style={{
                                  background: 'rgba(255, 255, 255, 0.05)',
                                  padding: '0.1rem 0.4rem',
                                  borderRadius: 'var(--radius-sm)',
                                  maxWidth: '110px',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                👤 {assigneeEmail.split('@')[0]}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--text-faint)' }}>Unassigned</span>
                            )}
                          </div>

                          {idx < COLUMNS.length - 1 && (
                            <button
                              className="quick-move-btn"
                              title={`Advance to ${COLUMNS[idx + 1].title}`}
                              disabled={movingTaskId === task.id}
                              onClick={(e) => handleQuickAdvance(e, task)}
                            >
                              {movingTaskId === task.id ? '...' : '→'}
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
        })}
      </div>
    </div>
  );
}
