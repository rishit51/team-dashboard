import { useState } from 'react';
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ApiError } from './api/errors';
import { AppShell } from './components/layout/AppShell';
import { EmptyState, ErrorBanner } from './components/ui/Feedback';
import { ToastProvider } from './components/ui/Toast';
import { LoginPage, RegisterPage } from './features/auth/AuthPages';
import { BoardPage } from './features/board/BoardPage';
import { MembersPage } from './features/members/MembersPage';
import { OverviewPage } from './features/overview/OverviewPage';
import { ProfilePage } from './features/profile/ProfilePage';
import { ProjectsPage } from './features/projects/ProjectsPage';
import { SprintsPage } from './features/sprints/SprintsPage';
import { TaskDetailPage } from './features/tasks/TaskDetailPage';
import { TasksPage } from './features/tasks/TasksPage';
import { ThemeProvider } from './hooks/useTheme';
import { AlertCircle } from 'lucide-react';

function createAppQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) => {
          if (error instanceof ApiError && [400, 401, 403, 404, 409, 422].includes(error.status)) {
            return false;
          }
          return failureCount < 1;
        },
        refetchOnWindowFocus: false,
        staleTime: 15_000,
      },
    },
  });
}

function RequireAuth() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

function ValidateProjectParam() {
  const { projectId } = useParams<{ projectId: string }>();
  const num = Number(projectId);
  if (!projectId || !Number.isInteger(num) || num <= 0) {
    return (
      <div className="page-container">
        <ErrorBanner message="Invalid project ID in URL." />
        <div>
          <Link to="/projects" className="ui-btn ui-btn--secondary">
            Return to projects
          </Link>
        </div>
      </div>
    );
  }
  return <Outlet />;
}

function ValidateTaskParam() {
  const { projectId, taskId } = useParams<{ projectId: string; taskId: string }>();
  const num = Number(taskId);
  if (!taskId || !Number.isInteger(num) || num <= 0) {
    return (
      <div className="page-container">
        <ErrorBanner message="Invalid task ID in URL." />
        <div>
          <Link to={`/projects/${projectId}/tasks`} className="ui-btn ui-btn--secondary">
            Return to tasks
          </Link>
        </div>
      </div>
    );
  }
  return <Outlet />;
}

function ProjectIndexRedirect() {
  const { projectId } = useParams<{ projectId: string }>();
  return <Navigate to={`/projects/${projectId}/overview`} replace />;
}

function NotFoundPage() {
  return (
    <div className="page-container">
      <EmptyState
        icon={<AlertCircle size={20} />}
        title="Page not found"
        description="The requested route does not exist."
        action={
          <Link to="/projects" className="ui-btn ui-btn--primary" style={{ textDecoration: 'none' }}>
            Go to projects
          </Link>
        }
      />
    </div>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      <Route element={<RequireAuth />}>
        <Route path="/" element={<Navigate to="/projects" replace />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/profile" element={<ProfilePage />} />

        <Route path="/projects/:projectId" element={<ValidateProjectParam />}>
          <Route index element={<ProjectIndexRedirect />} />
          <Route path="overview" element={<OverviewPage />} />
          <Route path="board" element={<BoardPage />} />
          <Route path="tasks" element={<TasksPage />} />
          <Route path="tasks/:taskId" element={<ValidateTaskParam />}>
            <Route index element={<TaskDetailPage />} />
          </Route>
          <Route path="sprints" element={<SprintsPage />} />
          <Route path="members" element={<MembersPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export function App() {
  const [queryClient] = useState(createAppQueryClient);
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ToastProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
