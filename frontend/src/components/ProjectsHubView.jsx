import React from 'react';

export function ProjectsHubView({
  projects,
  loading,
  onSelectProject,
  onOpenCreateModal,
}) {
  return (
    <div className="animate-fade-in">
      <div className="projects-header">
        <div>
          <h1>Workspaces & Projects</h1>
          <p>Select a project workspace to inspect the agile board, backlog, and team roster.</p>
        </div>
        <button className="btn btn-primary" onClick={onOpenCreateModal}>
          <span>+</span> Create Project
        </button>
      </div>

      <div className="stats-strip">
        <div className="stat-card">
          <span className="stat-label">Active Workspaces</span>
          <span className="stat-value">{projects.length}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Total Sprints</span>
          <span className="stat-value">Agile Ready</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Team Access</span>
          <span className="stat-value">Active</span>
        </div>
      </div>

      {loading ? (
        <div className="empty-state">
          <div className="brand-icon" style={{ animation: 'pulseGlow 1.5s infinite' }}>⚡</div>
          <p>Loading projects...</p>
        </div>
      ) : projects.length === 0 ? (
        <div className="empty-state glass-card">
          <div className="empty-icon">📁</div>
          <h3>No Projects Yet</h3>
          <p>You haven't created or been invited to any projects yet.</p>
          <button className="btn btn-primary" onClick={onOpenCreateModal} style={{ marginTop: '0.5rem' }}>
            Create Your First Project
          </button>
        </div>
      ) : (
        <div className="projects-grid">
          {projects.map((project) => (
            <div
              key={project.id}
              className="project-card"
              onClick={() => onSelectProject(project)}
            >
              <div>
                <div className="project-card-header">
                  <h3 className="project-card-title">{project.name}</h3>
                  <span className="badge" style={{ background: 'rgba(99, 102, 241, 0.15)', color: '#818cf8' }}>
                    #{project.id}
                  </span>
                </div>
                <p className="project-card-desc">
                  {project.description || 'No description provided.'}
                </p>
              </div>

              <div className="project-card-footer">
                <span>Created {new Date(project.created_at).toLocaleDateString()}</span>
                <span style={{ color: 'var(--primary)', fontWeight: 600 }}>Open Workspace →</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
