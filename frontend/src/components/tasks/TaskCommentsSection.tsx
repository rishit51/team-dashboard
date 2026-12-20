import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, MessageSquare, Pencil, Reply, Trash2 } from 'lucide-react';
import { commentsApi } from '../../api/endpoints';
import { getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../auth/AuthContext';
import { useProjectWorkspace } from '../../hooks/useProjectContext';
import type { CommentRead } from '../../types/api';
import { formatDateTime, formatRelativeTime } from '../../utils/dates';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/Dialog';
import { EmptyState, ErrorBanner, Skeleton } from '../ui/Feedback';
import { CommentBody, MentionTextarea } from './CommentMentions';
import { useToast } from '../ui/Toast';
import './tasks.css';

const PAGE_SIZE = 10;

interface CommentThreadProps {
  projectId: number;
  taskId: number;
  comment: CommentRead;
  currentUserId?: number;
  canWrite: boolean;
  onRootChanged: () => void;
}

function CommentItemRow({
  projectId,
  taskId,
  comment,
  isReply,
  currentUserId,
  canWrite,
  onMutated,
}: {
  projectId: number;
  taskId: number;
  comment: CommentRead;
  isReply: boolean;
  currentUserId?: number;
  canWrite: boolean;
  onMutated: () => void;
}) {
  const { showToast } = useToast();
  const isDeleted = comment.deleted_at !== null;
  const isAuthor = currentUserId !== undefined && comment.author_id === currentUserId;
  const canEdit = canWrite && !isDeleted && isAuthor;
  const canDelete = canWrite && !isDeleted;
  const wasEdited =
    !isDeleted && comment.updated_at && comment.updated_at !== comment.created_at;

  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState(comment.body);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const editMutation = useMutation({
    mutationFn: (body: string) =>
      commentsApi.update(projectId, taskId, comment.id, { body }),
    onSuccess: () => {
      setEditing(false);
      setEditError(null);
      showToast('Comment updated.', 'success');
      onMutated();
    },
    onError: (err) => {
      setEditError(getErrorMessage(err, 'Unable to update comment.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => commentsApi.delete(projectId, taskId, comment.id),
    onSuccess: () => {
      setConfirmDelete(false);
      showToast('Comment deleted.', 'success');
      onMutated();
    },
    onError: (err) => {
      setConfirmDelete(false);
      showToast(getErrorMessage(err, 'Unable to delete comment.'), 'error');
    },
  });

  const handleSaveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (editMutation.isPending) return;
    const trimmed = editBody.trim();
    if (!trimmed) {
      setEditError('Comment cannot be empty.');
      return;
    }
    setEditError(null);
    editMutation.mutate(trimmed);
  };

  return (
    <>
      <div className="comment-head">
        <div className="comment-author-meta">
          <span className="comment-author">{comment.author_name}</span>
          <span className="comment-time" title={formatDateTime(comment.created_at)}>
            {formatRelativeTime(comment.created_at)}
          </span>
          {wasEdited ? <span className="comment-time">(edited)</span> : null}
        </div>
        {canEdit || canDelete ? (
          <div className="comment-actions">
            {canEdit ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditBody(comment.body);
                  setEditError(null);
                  setEditing((v) => !v);
                }}
                aria-label={isReply ? 'Edit reply' : 'Edit comment'}
              >
                <Pencil size={13} aria-hidden="true" />
                <span>Edit</span>
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                variant="danger-ghost"
                size="sm"
                onClick={() => setConfirmDelete(true)}
                aria-label={isReply ? 'Delete reply' : 'Delete comment'}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>Delete</span>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {editing && canEdit ? (
        <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {editError ? <ErrorBanner message={editError} /> : null}
          <MentionTextarea
            projectId={projectId}
            value={editBody}
            onValueChange={setEditBody}
            rows={2}
            disabled={editMutation.isPending}
            aria-label="Edit comment text"
          />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditing(false)}
              disabled={editMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={editMutation.isPending}>
              Save
            </Button>
          </div>
        </form>
      ) : (
        <div className={`comment-body ${isDeleted ? 'comment-body--deleted' : ''}`}>
          {isDeleted ? 'Comment deleted' : <CommentBody body={comment.body} />}
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
        title={isReply ? 'Delete reply' : 'Delete comment'}
        description={
          isReply
            ? 'This reply will be replaced with a deleted placeholder.'
            : 'This comment will be replaced with a deleted placeholder while preserving any replies.'
        }
        confirmLabel="Delete"
      />
    </>
  );
}

function CommentThread({
  projectId,
  taskId,
  comment,
  currentUserId,
  canWrite,
  onRootChanged,
}: CommentThreadProps) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyOffset, setReplyOffset] = useState(0);

  const repliesQuery = useQuery({
    queryKey: queryKeys.tasks.replies(projectId, taskId, comment.id, replyOffset, PAGE_SIZE),
    queryFn: () =>
      commentsApi.list(projectId, taskId, {
        parent_id: comment.id,
        limit: PAGE_SIZE,
        offset: replyOffset,
      }),
    enabled: expanded,
  });

  const invalidateRepliesAndRoot = () => {
    queryClient.invalidateQueries({
      queryKey: ['projects', projectId, 'tasks', taskId, 'comments', comment.id, 'replies'],
    });
    onRootChanged();
  };

  const replyMutation = useMutation({
    mutationFn: (body: string) =>
      commentsApi.create(projectId, taskId, { body, parent_id: comment.id }),
    onSuccess: () => {
      setReplyBody('');
      setReplyError(null);
      setExpanded(true);
      setReplyOpen(false);
      showToast('Reply added.', 'success');
      invalidateRepliesAndRoot();
    },
    onError: (err) => {
      setReplyError(getErrorMessage(err, 'Unable to post reply.'));
    },
  });

  const handleReplySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (replyMutation.isPending) return;
    const trimmed = replyBody.trim();
    if (!trimmed) {
      setReplyError('Reply cannot be empty.');
      return;
    }
    setReplyError(null);
    replyMutation.mutate(trimmed);
  };

  const totalReplies = repliesQuery.data?.total ?? comment.reply_count;

  return (
    <article className="comment-card">
      <CommentItemRow
        projectId={projectId}
        taskId={taskId}
        comment={comment}
        isReply={false}
        currentUserId={currentUserId}
        canWrite={canWrite}
        onMutated={onRootChanged}
      />

      <div className="comment-actions">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          <span className="tabular-nums">
            {totalReplies === 0
              ? 'No replies'
              : totalReplies === 1
                ? '1 reply'
                : `${totalReplies} replies`}
          </span>
        </Button>

        {canWrite ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setReplyOpen((v) => !v);
              setExpanded(true);
            }}
          >
            <Reply size={14} aria-hidden="true" />
            <span>Reply</span>
          </Button>
        ) : null}
      </div>

      {expanded ? (
        <div className="replies-thread">
          {repliesQuery.isLoading ? (
            <Skeleton height={44} />
          ) : repliesQuery.isError ? (
            <ErrorBanner
              message={getErrorMessage(repliesQuery.error, 'Failed to load replies.')}
              onRetry={() => repliesQuery.refetch()}
            />
          ) : (
            <>
              {(repliesQuery.data?.items ?? []).map((reply) => (
                <div key={reply.id} className="reply-card">
                  <CommentItemRow
                    projectId={projectId}
                    taskId={taskId}
                    comment={reply}
                    isReply={true}
                    currentUserId={currentUserId}
                    canWrite={canWrite}
                    onMutated={invalidateRepliesAndRoot}
                  />
                </div>
              ))}

              {repliesQuery.data && repliesQuery.data.total > PAGE_SIZE ? (
                <div className="pagination-row">
                  <span>
                    Replies {replyOffset + 1}–
                    {Math.min(replyOffset + PAGE_SIZE, repliesQuery.data.total)} of{' '}
                    {repliesQuery.data.total}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={replyOffset === 0}
                      onClick={() => setReplyOffset((o) => Math.max(0, o - PAGE_SIZE))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={replyOffset + PAGE_SIZE >= repliesQuery.data.total}
                      onClick={() => setReplyOffset((o) => o + PAGE_SIZE)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}

          {canWrite && replyOpen ? (
            <form
              onSubmit={handleReplySubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}
            >
              {replyError ? <ErrorBanner message={replyError} /> : null}
              <MentionTextarea
            projectId={projectId}
                placeholder="Write a reply..."
                value={replyBody}
                onValueChange={setReplyBody}
                rows={2}
                disabled={replyMutation.isPending}
                aria-label="Reply text"
              />
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setReplyOpen(false);
                    setReplyError(null);
                  }}
                  disabled={replyMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" loading={replyMutation.isPending}>
                  Post reply
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function TaskCommentsSection({
  projectId,
  taskId,
  isManager: _isManager,
  canManage: canManageProp,
  isArchived: isArchivedProp,
}: {
  projectId: number;
  taskId: number;
  isManager?: boolean;
  canManage?: boolean;
  isArchived?: boolean;
}) {
  const { session } = useAuth();
  const { canManage: workspaceCanManage, isArchived: workspaceArchived } =
    useProjectWorkspace(projectId);
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const isArchived = isArchivedProp ?? workspaceArchived;
  const canWrite =
    canManageProp !== undefined ? canManageProp && !isArchived : workspaceCanManage;

  const [offset, setOffset] = useState(0);
  const [body, setBody] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const commentsQuery = useQuery({
    queryKey: queryKeys.tasks.comments(projectId, taskId, offset, PAGE_SIZE),
    queryFn: () =>
      commentsApi.list(projectId, taskId, {
        limit: PAGE_SIZE,
        offset,
      }),
  });

  const invalidateComments = () => {
    queryClient.invalidateQueries({
      queryKey: ['projects', projectId, 'tasks', taskId, 'comments'],
    });
  };

  const createMutation = useMutation({
    mutationFn: (text: string) => commentsApi.create(projectId, taskId, { body: text }),
    onSuccess: () => {
      setBody('');
      setFormError(null);
      showToast('Comment posted.', 'success');
      invalidateComments();
    },
    onError: (err) => {
      setFormError(getErrorMessage(err, 'Unable to post comment.'));
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (createMutation.isPending) return;
    const trimmed = body.trim();
    if (!trimmed) {
      setFormError('Comment cannot be empty.');
      return;
    }
    setFormError(null);
    createMutation.mutate(trimmed);
  };

  const total = commentsQuery.data?.total ?? 0;

  return (
    <section className="task-section" aria-label="Comments">
      {canWrite ? (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {formError ? <ErrorBanner message={formError} /> : null}
          <MentionTextarea
            projectId={projectId}
            placeholder="Add a comment..."
            value={body}
            onValueChange={setBody}
            rows={2}
            disabled={createMutation.isPending}
            aria-label="New comment"
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="submit" variant="primary" size="sm" loading={createMutation.isPending}>
              Post comment
            </Button>
          </div>
        </form>
      ) : isArchived ? (
        <p className="page-subtitle">This project is archived. Comments are read-only.</p>
      ) : null}

      {commentsQuery.isLoading ? (
        <div className="comment-list">
          <Skeleton height={72} />
          <Skeleton height={72} />
        </div>
      ) : commentsQuery.isError ? (
        <ErrorBanner
          message={getErrorMessage(commentsQuery.error, 'Unable to load comments.')}
          onRetry={() => commentsQuery.refetch()}
        />
      ) : (commentsQuery.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<MessageSquare size={18} />}
          title="No comments yet"
          description="Start a thread to discuss requirements, progress, or blockers."
        />
      ) : (
        <div className="comment-list">
          {commentsQuery.data!.items.map((comment) => (
            <CommentThread
              key={comment.id}
              projectId={projectId}
              taskId={taskId}
              comment={comment}
              currentUserId={session?.userId}
              canWrite={canWrite}
              onRootChanged={invalidateComments}
            />
          ))}

          {total > PAGE_SIZE ? (
            <div className="pagination-row">
              <span>
                Threads {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={offset + PAGE_SIZE >= total}
                  onClick={() => setOffset((o) => o + PAGE_SIZE)}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
