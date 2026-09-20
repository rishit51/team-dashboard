import React, { useState } from 'react';
import { api } from '../api';

const PRIORITIES = [
  { value: 'LOW', label: 'Low', badgeClass: 'badge-priority-low' },
  { value: 'MEDIUM', label: 'Medium', badgeClass: 'badge-priority-medium' },
  { value: 'HIGH', label: 'High', badgeClass: 'badge-priority-high' },
  { value: 'CRITICAL', label: 'Critical', badgeClass: 'badge-priority-critical' },
];

export function CreateTaskModal({
  isOpen,
  onClose,
  projectId,
  initialStatus = 'TODO',
  sprints = [],
  initialSprintId = '',
  onTaskCreated,
  showToast,
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [storyPoints, setStoryPoints] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [sprintId, setSprintId] = useState(initialSprintId);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Sync initialSprintId when opened
  React.useEffect(() => {
    setSprintId(initialSprintId || '');
  }, [initialSprintId, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Task title is required.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const created = await api.tasks.create(projectId, {
        title: title.trim(),
        description: description.trim() || null,
        priority,
        story_points: storyPoints ? parseInt(storyPoints, 10) : null,
        sprint_id: sprintId ? parseInt(sprintId, 10) : null,
        due_date: dueDate || null,
      });

      // If initialStatus is different from default TODO, update it
      if (initialStatus && initialStatus !== 'TODO') {
        const updated = await api.tasks.update(projectId, created.id, {
          status: initialStatus,
        });
        showToast(`Task "${updated.title}" created!`, 'success');
        onTaskCreated(updated);
      } else {
        showToast(`Task "${created.title}" created!`, 'success');
        onTaskCreated(created);
      }

      setTitle('');
      setDescription('');
      setPriority('MEDIUM');
      setStoryPoints('');
      setDueDate('');
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to create task.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay animate-fade-in" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Create New Task</h3>
          <button className="btn-icon" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && (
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
                {error}
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Task Title</label>
              <input
                type="text"
                required
                className="form-input"
                placeholder="e.g. Implement OAuth Bearer validation"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
                disabled={loading}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Description</label>
              <textarea
                className="form-textarea"
                placeholder="Provide task acceptance criteria or technical details..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={loading}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">Priority</label>
                <select
                  className="form-select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  disabled={loading}
                >
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Story Points</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  className="form-input"
                  placeholder="e.g. 3, 5, 8"
                  value={storyPoints}
                  onChange={(e) => setStoryPoints(e.target.value)}
                  disabled={loading}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">Due Date</label>
                <input
                  type="date"
                  className="form-input"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Sprint</label>
                <select
                  className="form-select"
                  value={sprintId}
                  onChange={(e) => setSprintId(e.target.value)}
                  disabled={loading}
                >
                  <option value="">No Sprint (Backlog)</option>
                  {sprints.map((s) => (
                    <option key={s.id} value={s.id}>
                      🏃 {s.name} {s.start_date && s.end_date ? `(${s.start_date.slice(5)} to ${s.end_date.slice(5)})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Creating...' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
