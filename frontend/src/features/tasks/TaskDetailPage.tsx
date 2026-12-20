import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { TaskDetailsPanel } from '../../components/tasks/TaskDetailsPanel';
import './taskList.css';

export function TaskDetailPage() {
  const { projectId: projectIdParam, taskId: taskIdParam } = useParams<{
    projectId: string;
    taskId: string;
  }>();
  const projectId = Number(projectIdParam);
  const taskId = Number(taskIdParam);
  const navigate = useNavigate();

  return (
    <div className="page-container" style={{ maxWidth: 960 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Link
          to={`/projects/${projectId}/tasks`}
          className="ui-btn ui-btn--secondary ui-btn--sm"
          style={{ textDecoration: 'none' }}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to tasks</span>
        </Link>
      </div>

      <div className="task-fullpage-card">
        <TaskDetailsPanel
          projectId={projectId}
          taskId={taskId}
          mode="page"
          onDeleted={() => navigate(`/projects/${projectId}/tasks`, { replace: true })}
        />
      </div>
    </div>
  );
}
