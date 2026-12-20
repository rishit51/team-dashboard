import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CalendarRange,
  FolderKanban,
  Kanban,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import {
  isProjectArchived,
  useProjectsList,
  useProjectWorkspace,
} from '../../hooks/useProjectContext';
import { useTheme, type ThemePreference } from '../../hooks/useTheme';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/Feedback';
import { Select } from '../ui/FormControls';
import { RoleBadge } from '../ui/StatusBadge';
import './layout.css';

export function AppShell({ children }: { children: ReactNode }) {
  const { projectId: projectIdParam } = useParams<{ projectId?: string }>();
  const projectId = projectIdParam ? Number(projectIdParam) : null;
  const hasProject = projectId !== null && Number.isInteger(projectId) && projectId > 0;

  const navigate = useNavigate();
  const location = useLocation();
  const { session, logout } = useAuth();
  const { preference, setPreference } = useTheme();
  const { data: projects } = useProjectsList();
  const { project, role, isArchived } = useProjectWorkspace(hasProject ? projectId : null);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [projectId]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  const themeOptions: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'Auto', icon: Monitor },
  ];

  const navItems = hasProject
    ? [
        { to: `/projects/${projectId}/overview`, label: 'Overview', icon: LayoutDashboard },
        { to: `/projects/${projectId}/board`, label: 'Board', icon: Kanban },
        { to: `/projects/${projectId}/tasks`, label: 'Tasks', icon: ListTodo },
        { to: `/projects/${projectId}/sprints`, label: 'Sprints', icon: CalendarRange },
        { to: `/projects/${projectId}/members`, label: 'Members', icon: Users },
      ]
    : [];

  return (
    <div className="app-shell">
      <div
        className={`drawer-backdrop ${mobileNavOpen ? 'is-open' : ''}`}
        onClick={() => setMobileNavOpen(false)}
        aria-hidden="true"
      />

      <aside
        className={`app-sidebar ${mobileNavOpen ? 'is-open' : ''}`}
        aria-label="Primary navigation"
      >
        <div className="sidebar-brand-row">
          <Link to="/projects" className="sidebar-brand" onClick={() => setMobileNavOpen(false)}>
            <span className="sidebar-brand-icon" aria-hidden="true">
              <Kanban size={15} />
            </span>
            <span>Team Dashboard</span>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            className="sidebar-close-mobile"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </Button>
        </div>

        <div className="sidebar-section">
          <NavLink
            to="/projects"
            end
            className={({ isActive }) => `sidebar-nav-link ${isActive ? 'is-active' : ''}`}
            onClick={() => setMobileNavOpen(false)}
          >
            <FolderKanban size={16} aria-hidden="true" />
            <span>Projects</span>
          </NavLink>
          <NavLink
            to="/profile"
            className={({ isActive }) => `sidebar-nav-link ${isActive ? 'is-active' : ''}`}
            onClick={() => setMobileNavOpen(false)}
          >
            <User size={16} aria-hidden="true" />
            <span>Profile</span>
          </NavLink>
        </div>

        <div className="sidebar-section">
          <label htmlFor="project-switcher-select" className="sidebar-section-label">
            Project workspace
          </label>
          <div className="sidebar-switcher">
            <Select
              id="project-switcher-select"
              value={hasProject ? String(projectId) : ''}
              aria-label="Switch project"
              onChange={(e) => {
                const nextId = e.target.value;
                if (!nextId) {
                  navigate('/projects');
                } else {
                  navigate(`/projects/${nextId}/overview`);
                }
                setMobileNavOpen(false);
              }}
            >
              <option value="">Select a project...</option>
              {(projects ?? []).map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {isProjectArchived(p) ? `${p.name} (Archived)` : p.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {hasProject ? (
          <nav className="sidebar-section" aria-label="Project sections">
            <div
              className="sidebar-section-label"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {project ? project.name : `Project #${projectId}`}
              </span>
              {isArchived ? <span className="ui-pill ui-pill--neutral">Archived</span> : null}
            </div>
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) => `sidebar-nav-link ${isActive ? 'is-active' : ''}`}
                onClick={() => setMobileNavOpen(false)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        ) : null}

        <div className="sidebar-spacer" />

        <div className="sidebar-footer">
          <div>
            <div className="sidebar-section-label" style={{ paddingLeft: 0, marginBottom: 4 }}>
              Appearance
            </div>
            <div className="theme-segmented" role="group" aria-label="Appearance preference">
              {themeOptions.map(({ value, label, icon: Icon }) => {
                const active = preference === value;
                return (
                  <button
                    key={value}
                    type="button"
                    className={`theme-segmented-btn ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setPreference(value)}
                  >
                    <Icon size={12} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sidebar-account">
            <Link
              to="/profile"
              className="sidebar-account-link"
              onClick={() => setMobileNavOpen(false)}
              title="Open profile"
            >
              <div className="sidebar-account-info">
                <div className="sidebar-account-name">
                  {session?.name ?? session?.email ?? 'Signed in'}
                </div>
                {session?.name ? (
                  <div className="sidebar-account-email">{session.email}</div>
                ) : null}
                {role ? (
                  <div style={{ marginTop: 4 }}>
                    <RoleBadge role={role} />
                  </div>
                ) : null}
              </div>
            </Link>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={handleLogout}
              loading={loggingOut}
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={16} />
            </Button>
          </div>
        </div>
      </aside>

      <div className="app-main-wrap">
        <header className="mobile-topbar">
          <div className="mobile-topbar-left">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={18} />
            </Button>
            <span className="mobile-topbar-title">
              {hasProject
                ? (project?.name ?? `Project #${projectId}`)
                : location.pathname === '/profile'
                  ? 'Profile'
                  : 'Projects'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {hasProject && isArchived ? (
              <span className="ui-pill ui-pill--neutral">Archived</span>
            ) : null}
            {role ? <RoleBadge role={role} /> : null}
          </div>
        </header>

        <main className="app-main">
          {hasProject && isArchived ? (
            <div className="page-container" style={{ paddingBottom: 0 }}>
              <ErrorBanner
                tone="warning"
                message="This project is archived. Workspace items are read-only."
              />
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
