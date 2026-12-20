import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { UserPlus, Users } from 'lucide-react';
import { membersApi } from '../../api/endpoints';
import { ApiError, getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { EmptyState, ErrorBanner, Skeleton } from '../../components/ui/Feedback';
import { FormField, Input, Select, useFieldIds } from '../../components/ui/FormControls';
import { RoleBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { useProjectWorkspace } from '../../hooks/useProjectContext';
import type { UserRole } from '../../types/api';
import './members.css';

export function MembersPage() {
  const { projectId: projectIdParam } = useParams<{ projectId: string }>();
  const projectId = Number(projectIdParam);
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { session } = useAuth();
  const { membersQuery, members, canManage } = useProjectWorkspace(projectId);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('team_member');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const emailIds = useFieldIds('member-email');
  const roleIds = useFieldIds('member-role');

  const addMemberMutation = useMutation({
    mutationFn: (payload: { email: string; role: UserRole }) =>
      membersApi.add(projectId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.members.list(projectId) });
      setEmail('');
      setRole('team_member');
      setEmailError(undefined);
      setSubmitError(null);
      showToast('Member added to project.', 'success');
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        if (err.status === 404) {
          setSubmitError(
            err.detail || 'No registered user found with that email address.',
          );
          return;
        }
        if (err.status === 409) {
          setSubmitError(err.detail || 'That user is already a member of this project.');
          return;
        }
      }
      setSubmitError(getErrorMessage(err, 'Unable to add member.'));
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (addMemberMutation.isPending || !canManage) return;
    setSubmitError(null);

    const trimmed = email.trim();
    if (!trimmed) {
      setEmailError('Email is required.');
      return;
    }
    if (!trimmed.includes('@')) {
      setEmailError('Enter a valid email address.');
      return;
    }
    setEmailError(undefined);
    addMemberMutation.mutate({ email: trimmed, role });
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Members</h1>
          <p className="page-subtitle">
            People with access to this project and their assigned roles.
          </p>
        </div>
      </div>

      <div className={`members-layout ${canManage ? 'has-form' : ''}`}>
        <div>
          {membersQuery.isLoading ? (
            <div className="members-table-wrap" style={{ padding: 16, display: 'grid', gap: 12 }}>
              <Skeleton height={22} />
              <Skeleton height={22} />
              <Skeleton height={22} />
            </div>
          ) : membersQuery.isError ? (
            <ErrorBanner
              message={getErrorMessage(membersQuery.error, 'Failed to load members.')}
              onRetry={() => membersQuery.refetch()}
            />
          ) : members.length === 0 ? (
            <EmptyState
              icon={<Users size={18} />}
              title="No members found"
              description="Project members will appear here."
            />
          ) : (
            <div className="members-table-wrap">
              <table className="members-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => {
                    const isSelf =
                      (session?.userId !== undefined && member.user_id === session.userId) ||
                      (session?.email && member.email.toLowerCase() === session.email.toLowerCase());

                    return (
                      <tr key={member.id}>
                        <td style={{ fontWeight: 500 }}>
                          {member.name}{' '}
                          {isSelf ? (
                            <span
                              className="ui-pill ui-pill--neutral"
                              style={{ marginLeft: 6 }}
                            >
                              You
                            </span>
                          ) : null}
                        </td>
                        <td style={{ color: 'var(--text-secondary)' }}>{member.email}</td>
                        <td>
                          <RoleBadge role={member.role} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {canManage ? (
          <section className="member-add-card" aria-labelledby="add-member-heading">
            <div>
              <h2 id="add-member-heading" className="section-title">
                Add member
              </h2>
              <p className="page-subtitle" style={{ marginTop: 4 }}>
                Add an existing registered user by their account email.
              </p>
            </div>

            {submitError ? <ErrorBanner message={submitError} /> : null}

            <form onSubmit={handleSubmit} className="auth-form" noValidate>
              <FormField label="User email" htmlFor={emailIds.inputId} error={emailError}>
                <Input
                  id={emailIds.inputId}
                  type="email"
                  placeholder="colleague@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  hasError={Boolean(emailError)}
                  disabled={addMemberMutation.isPending}
                />
              </FormField>

              <FormField label="Role" htmlFor={roleIds.inputId}>
                <Select
                  id={roleIds.inputId}
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  disabled={addMemberMutation.isPending}
                >
                  <option value="team_member">Team Member</option>
                  <option value="manager">Manager</option>
                </Select>
              </FormField>

              <Button
                type="submit"
                variant="primary"
                leftIcon={<UserPlus size={15} />}
                loading={addMemberMutation.isPending}
              >
                Add to project
              </Button>
            </form>
          </section>
        ) : null}
      </div>
    </div>
  );
}
