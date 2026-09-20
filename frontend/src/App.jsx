import React, { useState, useEffect, useCallback } from 'react';
import './App.css';
import { api, tokenStorage } from './api';
import { ToastContainer } from './components/Toast';
import { Navbar } from './components/Navbar';
import { AuthView } from './components/AuthView';
import { ProjectsHubView } from './components/ProjectsHubView';
import { KanbanBoardView } from './components/KanbanBoardView';
import { TaskListView } from './components/TaskListView';
import { TeamMembersView } from './components/TeamMembersView';
import { CreateProjectModal } from './components/CreateProjectModal';
import { CreateTaskModal } from './components/CreateTaskModal';
import { TaskDrawer } from './components/TaskDrawer';
import { TaskDetailPage } from './components/TaskDetailPage';
import { SprintsView } from './components/SprintsView';

export default function App() {
  // Authentication state
  const [token, setToken] = useState(tokenStorage.get());
  const [user, setUser] = useState(tokenStorage.getUser());

  // App data state
  const [projects, setProjects] = useState([]);
  const [currentProject, setCurrentProject] = useState(null);
  const [currentRole, setCurrentRole] = useState(null);
  const [activeTab, setActiveTab] = useState('sprints'); // 'sprints' | 'board' | 'tasks' | 'members'
  const [tasks, setTasks] = useState([]);
  const [members, setMembers] = useState([]);
  const [sprints, setSprints] = useState([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [loadingProjectData, setLoadingProjectData] = useState(false);

  // Modals & Drawers state
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const [isCreateTaskOpen, setIsCreateTaskOpen] = useState(false);
  const [createTaskInitialStatus, setCreateTaskInitialStatus] = useState('TODO');
  const [selectedTask, setSelectedTask] = useState(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [viewingTaskId, setViewingTaskId] = useState(null);

  // Toasts
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Listen for 401 unauthorized
  useEffect(() => {
    const handleUnauthorized = () => {
      setToken(null);
      setUser(null);
      setCurrentProject(null);
      showToast('Session expired. Please sign in again.', 'error');
    };
    window.addEventListener('teamflow_unauthorized', handleUnauthorized);
    return () => window.removeEventListener('teamflow_unauthorized', handleUnauthorized);
  }, [showToast]);

  // Load Projects
  const fetchProjects = useCallback(async () => {
    if (!token) return;
    setLoadingProjects(true);
    try {
      const projs = await api.projects.list();
      setProjects(projs);
    } catch (err) {
      showToast(err.message || 'Failed to load projects', 'error');
    } finally {
      setLoadingProjects(false);
    }
  }, [token, showToast]);

  useEffect(() => {
    if (token) {
      fetchProjects();
    }
  }, [token, fetchProjects]);

  // Load Project Details (Tasks, Members & Sprints)
  const fetchProjectData = useCallback(
    async (projectId) => {
      setLoadingProjectData(true);
      try {
        const [taskList, memberList, sprintListRes] = await Promise.all([
          api.tasks.list(projectId),
          api.members.list(projectId),
          api.sprints.list(projectId),
        ]);
        setTasks(taskList);
        setMembers(memberList);
        setSprints(sprintListRes?.items || []);

        // Compute current user role
        if (user && user.email) {
          const myMembership = memberList.find(
            (m) => m.email.toLowerCase() === user.email.toLowerCase()
          );
          if (myMembership) {
            setCurrentRole(myMembership.role);
          } else {
            setCurrentRole(null);
          }
        }
      } catch (err) {
        showToast(err.message || 'Failed to load project details', 'error');
      } finally {
        setLoadingProjectData(false);
      }
    },
    [user, showToast]
  );

  useEffect(() => {
    if (currentProject) {
      fetchProjectData(currentProject.id);
    } else {
      setTasks([]);
      setMembers([]);
      setSprints([]);
      setCurrentRole(null);
    }
  }, [currentProject, fetchProjectData]);

  // Hash sync for deep linking
  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash;
      if (!hash) {
        setViewingTaskId(null);
        return;
      }
      const matchTask = hash.match(/task[=-](\d+)/i);
      if (matchTask) {
        setViewingTaskId(Number(matchTask[1]));
      } else {
        setViewingTaskId(null);
      }

      const matchProject = hash.match(/project=(\d+)/i);
      if (matchProject && projects.length > 0) {
        const found = projects.find((p) => p.id === Number(matchProject[1]));
        if (found && (!currentProject || currentProject.id !== found.id)) {
          setCurrentProject(found);
        }
      }
    };

    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [projects, currentProject]);

  const handleOpenTaskPage = (taskId) => {
    setViewingTaskId(taskId);
    if (currentProject) {
      window.location.hash = `#project=${currentProject.id}&task=${taskId}`;
    } else {
      window.location.hash = `#task-${taskId}`;
    }
    setIsDrawerOpen(false);
  };

  const handleCloseTaskPage = () => {
    setViewingTaskId(null);
    if (window.location.hash.includes('task')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  };

  const handleGoToProjects = () => {
    setCurrentProject(null);
    setViewingTaskId(null);
    window.history.replaceState(null, '', window.location.pathname);
  };

  // Auth Handlers
  const handleAuthSuccess = () => {
    setToken(tokenStorage.get());
    setUser(tokenStorage.getUser());
  };

  const handleLogout = async () => {
    await api.auth.logout();
    setToken(null);
    setUser(null);
    setCurrentProject(null);
    setViewingTaskId(null);
    window.history.replaceState(null, '', window.location.pathname);
    showToast('Signed out successfully.', 'info');
  };

  // Task Handlers
  const handleTaskCreated = (newTask) => {
    setTasks((prev) => [newTask, ...prev]);
  };

  const handleTaskUpdated = (updatedTask) => {
    setTasks((prev) => prev.map((t) => (t.id === updatedTask.id ? updatedTask : t)));
    if (selectedTask && selectedTask.id === updatedTask.id) {
      setSelectedTask(updatedTask);
    }
  };

  const handleTaskDeleted = (deletedTaskId) => {
    setTasks((prev) => prev.filter((t) => t.id !== deletedTaskId));
    if (selectedTask && selectedTask.id === deletedTaskId) {
      setIsDrawerOpen(false);
      setSelectedTask(null);
    }
  };

  const handleSelectTask = (task) => {
    setSelectedTask(task);
    setIsDrawerOpen(true);
  };

  const handleOpenCreateTask = (initialStatus = 'TODO') => {
    setCreateTaskInitialStatus(initialStatus);
    setIsCreateTaskOpen(true);
  };

  const handleDeleteTaskQuick = async (taskId) => {
    if (!currentProject) return;
    if (currentRole !== 'manager') {
      showToast('Only managers can delete tasks.', 'error');
      return;
    }

    if (!window.confirm(`Are you sure you want to delete task #${taskId}?`)) {
      return;
    }

    try {
      await api.tasks.delete(currentProject.id, taskId);
      handleTaskDeleted(taskId);
      showToast(`Task #${taskId} deleted.`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to delete task', 'error');
    }
  };

  // Sprint Handlers
  const handleSprintCreated = (newSprint) => {
    setSprints((prev) => [newSprint, ...prev]);
  };

  const handleSprintUpdated = (updatedSprint) => {
    setSprints((prev) => prev.map((s) => (s.id === updatedSprint.id ? updatedSprint : s)));
  };

  const handleSprintDeleted = (deletedSprintId) => {
    setSprints((prev) => prev.filter((s) => s.id !== deletedSprintId));
    // Update tasks that belonged to this sprint to have sprint_id = null
    setTasks((prev) =>
      prev.map((t) => (t.sprint_id === deletedSprintId ? { ...t, sprint_id: null } : t))
    );
  };

  // If not authenticated, render AuthView
  if (!token) {
    return (
      <div className="app-container">
        <AuthView onAuthSuccess={handleAuthSuccess} showToast={showToast} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  return (
    <div className="app-container">
      <Navbar
        user={user}
        projects={projects}
        currentProject={currentProject}
        currentRole={currentRole}
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          handleCloseTaskPage();
        }}
        onSelectProject={(proj) => {
          setCurrentProject(proj);
          setViewingTaskId(null);
        }}
        onGoToProjects={handleGoToProjects}
        onLogout={handleLogout}
      />

      <main className="main-content">
        {!currentProject ? (
          <ProjectsHubView
            projects={projects}
            loading={loadingProjects}
            onSelectProject={(proj) => {
              setCurrentProject(proj);
              setViewingTaskId(null);
            }}
            onOpenCreateModal={() => setIsCreateProjectOpen(true)}
          />
        ) : loadingProjectData ? (
          <div className="empty-state">
            <div className="brand-icon" style={{ animation: 'pulseGlow 1.5s infinite' }}>⚡</div>
            <p>Loading project workspace...</p>
          </div>
        ) : viewingTaskId ? (
          <TaskDetailPage
            projectId={currentProject.id}
            taskId={viewingTaskId}
            currentRole={currentRole}
            members={members}
            sprints={sprints}
            currentProject={currentProject}
            onBack={handleCloseTaskPage}
            onTaskUpdated={handleTaskUpdated}
            onTaskDeleted={(id) => {
              handleTaskDeleted(id);
              handleCloseTaskPage();
            }}
            showToast={showToast}
          />
        ) : (
          <>
            {activeTab === 'sprints' && (
              <SprintsView
                projectId={currentProject.id}
                sprints={sprints}
                tasks={tasks}
                members={members}
                currentRole={currentRole}
                onSelectTask={handleSelectTask}
                onOpenTaskPage={handleOpenTaskPage}
                onOpenCreateTask={handleOpenCreateTask}
                onSprintCreated={handleSprintCreated}
                onSprintUpdated={handleSprintUpdated}
                onSprintDeleted={handleSprintDeleted}
                onTaskUpdated={handleTaskUpdated}
                showToast={showToast}
              />
            )}

            {activeTab === 'board' && (
              <KanbanBoardView
                tasks={tasks}
                members={members}
                sprints={sprints}
                currentRole={currentRole}
                projectId={currentProject.id}
                onSelectTask={handleSelectTask}
                onOpenTaskPage={handleOpenTaskPage}
                onOpenCreateTask={handleOpenCreateTask}
                onTaskUpdated={handleTaskUpdated}
                showToast={showToast}
              />
            )}

            {activeTab === 'tasks' && (
              <TaskListView
                tasks={tasks}
                members={members}
                sprints={sprints}
                currentRole={currentRole}
                onSelectTask={handleSelectTask}
                onOpenTaskPage={handleOpenTaskPage}
                onOpenCreateTask={handleOpenCreateTask}
                onDeleteTask={handleDeleteTaskQuick}
              />
            )}

            {activeTab === 'members' && (
              <TeamMembersView
                projectId={currentProject.id}
                members={members}
                currentRole={currentRole}
                onMemberAdded={() => fetchProjectData(currentProject.id)}
                showToast={showToast}
              />
            )}
          </>
        )}
      </main>

      {/* Modals & Slide-Over */}
      <CreateProjectModal
        isOpen={isCreateProjectOpen}
        onClose={() => setIsCreateProjectOpen(false)}
        onProjectCreated={(newProj) => {
          setProjects((prev) => [newProj, ...prev]);
          setCurrentProject(newProj);
        }}
        showToast={showToast}
      />

      {currentProject && (
        <>
          <CreateTaskModal
            isOpen={isCreateTaskOpen}
            onClose={() => setIsCreateTaskOpen(false)}
            projectId={currentProject.id}
            initialStatus={createTaskInitialStatus}
            sprints={sprints}
            onTaskCreated={handleTaskCreated}
            showToast={showToast}
          />

          <TaskDrawer
            isOpen={isDrawerOpen}
            onClose={() => {
              setIsDrawerOpen(false);
              setSelectedTask(null);
            }}
            task={selectedTask}
            projectId={currentProject.id}
            currentRole={currentRole}
            members={members}
            sprints={sprints}
            onOpenTaskPage={handleOpenTaskPage}
            onTaskUpdated={handleTaskUpdated}
            onTaskDeleted={handleTaskDeleted}
            showToast={showToast}
          />
        </>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
