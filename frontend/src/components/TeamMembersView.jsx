import React, { useState } from 'react';
import { api } from '../api';

export function TeamMembersView({
  projectId,
  members,
  currentRole,
  onMemberAdded,
  showToast,
}) {
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newRole, setNewRole] = useState('team_member');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const isManager = currentRole === 'manager';

  const handleAddMember = async (e) => {
    e.preventDefault();
    if (!newUserEmail.trim()) {
      setError('User email is required.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await api.members.add(projectId, {
        email: newUserEmail.trim(),
        role: newRole,
      });
      showToast('New team member added successfully!', 'success');
      setNewUserEmail('');
      setNewRole('team_member');
      onMemberAdded();
    } catch (err) {
      setError(err.message || 'Failed to add member to project.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <div className="view-header">
        <div className="view-title-group">
          <h1>Project Team & Access Control</h1>
          <p>Manage project collaborators, assign role-based permissions, and review the team roster.</p>
        </div>
      </div>

      <div className="manager-banner">
        <span style={{ fontSize: '1.25rem' }}>ℹ️</span>
        <div>
          <strong>Role Permissions:</strong> <strong>Managers</strong> have authority to invite collaborators, assign task owners, and delete tasks. <strong>Team Members</strong> can view the workspace, create deliverables, and update task progress.
        </div>
      </div>

      <div className="members-container">
        {/* Left Column: Member Roster */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
            <h3 style={{ fontSize: '1.1rem' }}>Active Team Members ({members.length})</h3>
          </div>

          <div className="members-list">
            {members.map((member) => {
              const initial = member.email ? member.email.charAt(0).toUpperCase() : 'U';
              const isMemManager = member.role === 'manager';

              return (
                <div key={member.id} className="member-row">
                  <div className="member-info">
                    <div
                      className="user-avatar"
                      style={{
                        background: isMemManager
                          ? 'linear-gradient(135deg, #f59e0b, #d97706)'
                          : 'linear-gradient(135deg, #3b82f6, #06b6d4)',
                      }}
                    >
                      {initial}
                    </div>
                    <div className="member-meta">
                      <span className="member-email">{member.email}</span>
                      <span className="member-sub">
                        User ID: #{member.user_id} • Membership #{member.id}
                      </span>
                    </div>
                  </div>

                  <div>
                    <span className={`badge ${isMemManager ? 'badge-role-manager' : 'badge-role-member'}`}>
                      {isMemManager ? '👑 Manager' : '👤 Team Member'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Invite / Add Member Card */}
        <div>
          <div className="glass-card" style={{ padding: '1.75rem' }}>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '0.5rem' }}>
              Add Team Member
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
              Enroll existing users into this project workspace.
            </p>

            {isManager ? (
              <form onSubmit={handleAddMember}>
                {error && (
                  <div
                    style={{
                      padding: '0.75rem',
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
                  <label className="form-label">User Email</label>
                  <input
                    type='email'
                    required
                    className="form-input"
                    placeholder="e.g. user@example.com"
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    disabled={loading}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Project Role</label>
                  <select
                    className="form-select"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value)}
                    disabled={loading}
                  >
                    <option value="team_member">Team Member</option>
                    <option value="manager">Manager</option>
                  </select>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%', marginTop: '0.5rem' }}
                  disabled={loading}
                >
                  {loading ? 'Adding Member...' : 'Enroll Member'}
                </button>
              </form>
            ) : (
              <div
                style={{
                  padding: '1.25rem',
                  background: 'var(--bg-input)',
                  borderRadius: 'var(--radius-md)',
                  textAlign: 'center',
                  fontSize: '0.85rem',
                  color: 'var(--text-faint)',
                }}
              >
                🔒 Only <strong>Managers</strong> have permission to add new members to this project.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
