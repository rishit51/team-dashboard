import React, { useState, useMemo } from 'react';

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

export function TaskListView({
  tasks,
  members,
  sprints = [],
  currentRole,
  onSelectTask,
  onOpenTaskPage,
  onOpenCreateTask,
  onDeleteTask,
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [sprintFilter, setSprintFilter] = useState('ALL');
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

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
      const matchSearch =
        t.title.toLowerCase().includes(search.toLowerCase()) ||
        (t.description && t.description.toLowerCase().includes(search.toLowerCase()));

      const matchStatus = statusFilter === 'ALL' || t.status === statusFilter;
      const matchPriority = priorityFilter === 'ALL' || t.priority === priorityFilter;

      let matchSprint = true;
      if (sprintFilter === 'BACKLOG') {
        matchSprint = !t.sprint_id;
      } else if (sprintFilter !== 'ALL') {
        matchSprint = t.sprint_id === Number(sprintFilter);
      }

      return matchSearch && matchStatus && matchPriority && matchSprint;
    });
  }, [tasks, search, statusFilter, priorityFilter, sprintFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const paginatedTasks = filteredTasks.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const isManager = currentRole === 'manager';

  return (
    <div className="animate-fade-in">
      <div className="view-header">
        <div className="view-title-group">
          <h1>Task Backlog & Detailed List</h1>
          <p>Structured grid view of all project deliverables, attributes, and ownership.</p>
        </div>

        <div className="filter-bar">
          <div className="search-input-wrap">
            <span className="search-icon">🔍</span>
            <input
              type="text"
              className="form-input"
              placeholder="Search by title..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
            />
          </div>

          <select
            className="form-select"
            style={{ width: 'auto' }}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setCurrentPage(1);
            }}
          >
            <option value="ALL">All Statuses</option>
            <option value="TODO">To Do</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="IN_REVIEW">In Review</option>
            <option value="BLOCKED">Blocked</option>
            <option value="DONE">Done</option>
            <option value="CANCELLED">Cancelled</option>
          </select>

          <select
            className="form-select"
            style={{ width: 'auto' }}
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setCurrentPage(1);
            }}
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
            onChange={(e) => {
              setSprintFilter(e.target.value);
              setCurrentPage(1);
            }}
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
            <span>+</span> Add Task
          </button>
        </div>
      </div>

      <div className="table-container">
        {filteredTasks.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">📝</div>
            <h3>No Tasks Found</h3>
            <p>Try modifying your filters or create a new task.</p>
          </div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '90px' }}>Task ID</th>
                <th>Title</th>
                <th style={{ width: '130px' }}>Status</th>
                <th style={{ width: '110px' }}>Priority</th>
                <th style={{ width: '130px' }}>Sprint</th>
                <th style={{ width: '80px' }}>Points</th>
                <th style={{ width: '120px' }}>Due Date</th>
                <th>Assignee</th>
                <th style={{ width: '170px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedTasks.map((task) => {
                const assigneeEmail = task.assignee_id ? memberMap[task.assignee_id] : null;
                const sprint = task.sprint_id ? sprintMap[task.sprint_id] : null;

                return (
                  <tr key={task.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-faint)' }}>
                      #{task.id}
                    </td>
                    <td style={{ fontWeight: 600 }}>
                      <span
                        onClick={() => (onOpenTaskPage ? onOpenTaskPage(task.id) : onSelectTask(task))}
                        style={{ cursor: 'pointer', color: 'var(--text-main)' }}
                        onMouseEnter={(e) => (e.target.style.color = 'var(--primary)')}
                        onMouseLeave={(e) => (e.target.style.color = 'var(--text-main)')}
                        title="Open Dedicated Task Page"
                      >
                        {task.title}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${STATUS_BADGES[task.status] || 'badge-status-todo'}`}>
                        {task.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${PRIORITY_BADGES[task.priority] || 'badge-priority-low'}`}>
                        {task.priority}
                      </span>
                    </td>
                    <td>
                      {sprint ? (
                        <span
                          style={{
                            fontSize: '0.78rem',
                            padding: '0.15rem 0.45rem',
                            borderRadius: 'var(--radius-sm)',
                            background: 'rgba(99, 102, 241, 0.12)',
                            border: '1px solid rgba(99, 102, 241, 0.25)',
                            color: '#a5b4fc',
                            fontWeight: 600,
                            display: 'inline-block',
                            maxWidth: '120px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={`Sprint: ${sprint.name}`}
                        >
                          🏃 {sprint.name}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-faint)', fontSize: '0.8rem' }}>Backlog</span>
                      )}
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                      {task.story_points !== null ? `${task.story_points} pts` : '—'}
                    </td>
                    <td style={{ color: 'var(--text-muted)' }}>
                      {task.due_date ? task.due_date.slice(0, 10) : '—'}
                    </td>
                    <td>
                      {assigneeEmail ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            fontSize: '0.85rem',
                          }}
                        >
                          👤 {assigneeEmail}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-faint)', fontSize: '0.85rem' }}>
                          Unassigned
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                        {onOpenTaskPage && (
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => onOpenTaskPage(task.id)}
                            title="Open Dedicated Task Page"
                          >
                            Open ↗
                          </button>
                        )}
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => onSelectTask(task)}
                          title="Quick Drawer View"
                        >
                          Edit
                        </button>
                        {isManager && (
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => onDeleteTask(task.id)}
                            title="Soft delete task (Manager only)"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {filteredTasks.length > 0 && (
          <div className="table-pagination">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <span>Show</span>
              <select
                className="form-select"
                style={{ width: 'auto', padding: '0.2rem 0.6rem' }}
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
              <span>per page (Total {filteredTasks.length} tasks)</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                className="btn btn-outline btn-sm"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <span>
                Page {currentPage} of {totalPages}
              </span>
              <button
                className="btn btn-outline btn-sm"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
