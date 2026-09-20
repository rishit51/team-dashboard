import React from 'react';

export function Navbar({
  user,
  projects,
  currentProject,
  currentRole,
  activeTab,
  onTabChange,
  onSelectProject,
  onGoToProjects,
  onLogout,
}) {
  const userInitial = user?.email ? user.email.charAt(0).toUpperCase() : 'U';

  return (
    <header className="navbar">
      <div className="nav-brand" onClick={onGoToProjects}>
        <div className="brand-icon">⚡</div>
        <span className="brand-name">TeamFlow</span>
      </div>

      <div className="nav-center">
        {currentProject ? (
          <>
            <div className="project-selector">
              <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Project:</span>
              <select
                className="form-select"
                style={{ padding: '0.2rem 0.6rem', fontSize: '0.85rem', width: 'auto', background: 'transparent' }}
                value={currentProject.id}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'all') {
                    onGoToProjects();
                  } else {
                    const found = projects.find((p) => p.id === Number(val));
                    if (found) onSelectProject(found);
                  }
                }}
              >
                <option value="all" style={{ background: 'var(--bg-surface-elevated)' }}>
                  📁 All Projects...
                </option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id} style={{ background: 'var(--bg-surface-elevated)' }}>
                    {p.name}
                  </option>
                ))}
              </select>

              {currentRole && (
                <span
                  className={`badge ${
                    currentRole === 'manager' ? 'badge-role-manager' : 'badge-role-member'
                  }`}
                  title={
                    currentRole === 'manager'
                      ? 'You are a Project Manager (can assign members & delete tasks)'
                      : 'You are a Team Member'
                  }
                >
                  {currentRole === 'manager' ? '👑 Manager' : '👤 Member'}
                </span>
              )}
            </div>

            <nav className="nav-tabs">
              <button
                className={`nav-tab ${activeTab === 'sprints' ? 'active' : ''}`}
                onClick={() => onTabChange('sprints')}
              >
                <span>🏃</span> Sprints
              </button>
              <button
                className={`nav-tab ${activeTab === 'board' ? 'active' : ''}`}
                onClick={() => onTabChange('board')}
              >
                <span>📊</span> Kanban Board
              </button>
              <button
                className={`nav-tab ${activeTab === 'tasks' ? 'active' : ''}`}
                onClick={() => onTabChange('tasks')}
              >
                <span>📋</span> Task List
              </button>
              <button
                className={`nav-tab ${activeTab === 'members' ? 'active' : ''}`}
                onClick={() => onTabChange('members')}
              >
                <span>👥</span> Team ({currentProject.memberCount || 'Roster'})
              </button>
            </nav>
          </>
        ) : (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', fontWeight: 600 }}>
            Workspace Dashboard
          </div>
        )}
      </div>

      <div className="nav-right">
        <div className="user-profile">
          <div className="user-avatar">{userInitial}</div>
          <span style={{ maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {user?.email}
          </span>
        </div>
        <button className="btn btn-outline btn-sm" onClick={onLogout} title="Sign Out">
          Sign Out
        </button>
      </div>
    </header>
  );
}
