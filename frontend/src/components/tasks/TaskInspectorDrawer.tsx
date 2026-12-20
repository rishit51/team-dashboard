import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '../ui/Dialog';
import { TaskDetailsPanel } from './TaskDetailsPanel';
import './tasks.css';

export interface TaskInspectorDrawerProps {
  projectId: number;
  taskId: number | null;
  onClose: () => void;
}

export function TaskInspectorDrawer({ projectId, taskId, onClose }: TaskInspectorDrawerProps) {
  const [isDirty, setIsDirty] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const attemptClose = useCallback(() => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  }, [isDirty, onClose]);

  const attemptCloseRef = useRef(attemptClose);
  attemptCloseRef.current = attemptClose;

  const confirmDiscardOpenRef = useRef(confirmDiscardOpen);
  confirmDiscardOpenRef.current = confirmDiscardOpen;

  useEffect(() => {
    if (taskId === null) {
      setIsDirty(false);
      setConfirmDiscardOpen(false);
      return;
    }
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    drawerRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmDiscardOpenRef.current) {
        e.stopPropagation();
        attemptCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [taskId]);

  if (taskId === null) return null;

  return (
    <>
      <div
        className="task-panel-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            attemptClose();
          }
        }}
      >
        <div
          ref={drawerRef}
          className="task-inspector-drawer"
          role="dialog"
          aria-modal="true"
          aria-label={`Task #${taskId} details`}
          tabIndex={-1}
        >
          <TaskDetailsPanel
            projectId={projectId}
            taskId={taskId}
            mode="drawer"
            onClose={attemptClose}
            onDeleted={onClose}
            onDirtyChange={setIsDirty}
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirmDiscardOpen}
        onClose={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          setIsDirty(false);
          onClose();
        }}
        title="Discard unsaved changes?"
        description="You have unsaved changes on this task. Closing the inspector will discard them."
        confirmLabel="Discard changes"
      />
    </>
  );
}
