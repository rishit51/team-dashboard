import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, User } from 'lucide-react';
import { authApi } from '../../api/endpoints';
import { ApiError, getErrorMessage } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { ErrorBanner, Skeleton } from '../../components/ui/Feedback';
import { FormField, Input, useFieldIds } from '../../components/ui/FormControls';
import { useToast } from '../../components/ui/Toast';
import type { PasswordChangeRequest, UserRead } from '../../types/api';
import './profile.css';

const MIN_PASSWORD_LENGTH = 8;
const MAX_NAME_LENGTH = 200;

interface PasswordFieldErrors {
  current_password?: string;
  new_password?: string;
  confirm_password?: string;
}

export function ProfilePage() {
  const queryClient = useQueryClient();
  const { enrichIdentity } = useAuth();
  const { showToast } = useToast();

  const meQuery = useQuery({
    queryKey: queryKeys.auth.me,
    queryFn: ({ signal }) => authApi.me(signal),
    staleTime: 0,
  });

  const emailIds = useFieldIds('profile-email');
  const nameIds = useFieldIds('profile-name');
  const currentPasswordIds = useFieldIds('profile-current-password');
  const newPasswordIds = useFieldIds('profile-new-password');
  const confirmPasswordIds = useFieldIds('profile-confirm-password');

  const [name, setName] = useState('');
  const [nameDirty, setNameDirty] = useState(false);
  const [nameError, setNameError] = useState<string | undefined>();
  const [nameSubmitError, setNameSubmitError] = useState<string | null>(null);
  const [nameSuccess, setNameSuccess] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<PasswordFieldErrors>({});
  const [passwordSubmitError, setPasswordSubmitError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  useEffect(() => {
    const profile = meQuery.data;
    if (!profile) return;
    enrichIdentity({
      userId: profile.id,
      name: profile.name,
      email: profile.email,
    });
    if (!nameDirty) {
      setName(profile.name);
    }
  }, [meQuery.data, nameDirty, enrichIdentity]);

  const updateNameMutation = useMutation({
    mutationFn: (nextName: string) => authApi.updateMe({ name: nextName }),
    onSuccess: (updated: UserRead) => {
      queryClient.setQueryData(queryKeys.auth.me, updated);
      enrichIdentity({
        userId: updated.id,
        name: updated.name,
        email: updated.email,
      });
      queryClient.invalidateQueries({
        predicate: (query) =>
          query.queryKey[0] === 'projects' && query.queryKey[2] === 'members',
      });
      setName(updated.name);
      setNameDirty(false);
      setNameError(undefined);
      setNameSubmitError(null);
      setNameSuccess('Profile name updated.');
      showToast('Profile name updated.', 'success');
    },
    onError: (err) => {
      setNameSuccess(null);
      if (err instanceof ApiError && err.fieldErrors.name) {
        setNameError(err.fieldErrors.name);
      }
      setNameSubmitError(getErrorMessage(err, 'Unable to update profile name.'));
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: (payload: PasswordChangeRequest) => authApi.changePassword(payload),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordFieldErrors({});
      setPasswordSubmitError(null);
      setPasswordSuccess('Password updated successfully.');
      showToast('Password updated.', 'success');
    },
    onError: (err) => {
      setPasswordSuccess(null);
      if (err instanceof ApiError) {
        const nextFieldErrors: PasswordFieldErrors = {};
        if (err.fieldErrors.current_password) {
          nextFieldErrors.current_password = err.fieldErrors.current_password;
        }
        if (err.fieldErrors.new_password) {
          nextFieldErrors.new_password = err.fieldErrors.new_password;
        }
        if (Object.keys(nextFieldErrors).length > 0) {
          setPasswordFieldErrors(nextFieldErrors);
        }
      }
      setPasswordSubmitError(getErrorMessage(err, 'Unable to update password.'));
    },
  });

  const handleNameSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (updateNameMutation.isPending || !meQuery.data) return;

    setNameSubmitError(null);
    setNameSuccess(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Name is required.');
      return;
    }
    if (trimmed.length > MAX_NAME_LENGTH) {
      setNameError(`Name must be ${MAX_NAME_LENGTH} characters or fewer.`);
      return;
    }

    setNameError(undefined);
    updateNameMutation.mutate(trimmed);
  };

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (changePasswordMutation.isPending) return;

    setPasswordSubmitError(null);
    setPasswordSuccess(null);

    const nextErrors: PasswordFieldErrors = {};
    if (!currentPassword) {
      nextErrors.current_password = 'Current password is required.';
    }
    if (!newPassword) {
      nextErrors.new_password = 'New password is required.';
    } else if (!newPassword.trim()) {
      nextErrors.new_password = 'New password cannot be blank.';
    } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
      nextErrors.new_password = `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    }
    if (!confirmPassword) {
      nextErrors.confirm_password = 'Please confirm your new password.';
    } else if (confirmPassword !== newPassword) {
      nextErrors.confirm_password = 'Passwords do not match.';
    }

    setPasswordFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    changePasswordMutation.mutate({
      current_password: currentPassword,
      new_password: newPassword,
    });
  };

  const profile = meQuery.data;

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">Profile</h1>
          <p className="page-subtitle">Manage your account details and password.</p>
        </div>
      </div>

      <div className="profile-layout">
        <section className="profile-card" aria-labelledby="profile-details-heading">
          <div className="profile-card-header">
            <div className="profile-card-title-group">
              <h2 id="profile-details-heading" className="section-title">
                Profile details
              </h2>
              <p className="page-subtitle">
                Update the display name shown across projects and comments.
              </p>
            </div>
            <div className="profile-card-icon" aria-hidden="true">
              <User size={18} />
            </div>
          </div>

          {meQuery.isLoading ? (
            <div style={{ display: 'grid', gap: 14 }}>
              <Skeleton height={36} />
              <Skeleton height={36} />
              <Skeleton width="35%" height={36} />
            </div>
          ) : meQuery.isError ? (
            <ErrorBanner
              message={getErrorMessage(meQuery.error, 'Failed to load profile details.')}
              onRetry={() => meQuery.refetch()}
            />
          ) : profile ? (
            <form className="profile-form" onSubmit={handleNameSubmit} noValidate>
              {nameSubmitError ? <ErrorBanner message={nameSubmitError} /> : null}
              {nameSuccess ? <ErrorBanner tone="success" message={nameSuccess} /> : null}

              <FormField
                label="Email"
                htmlFor={emailIds.inputId}
                helpText="Your account email cannot be changed here."
              >
                <Input
                  id={emailIds.inputId}
                  type="email"
                  value={profile.email}
                  readOnly
                  disabled
                />
              </FormField>

              <FormField label="Full name" htmlFor={nameIds.inputId} error={nameError}>
                <Input
                  id={nameIds.inputId}
                  type="text"
                  autoComplete="name"
                  placeholder="Your full name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameDirty(true);
                    if (nameError) setNameError(undefined);
                    if (nameSuccess) setNameSuccess(null);
                  }}
                  hasError={Boolean(nameError)}
                  disabled={updateNameMutation.isPending}
                  maxLength={MAX_NAME_LENGTH}
                />
              </FormField>

              <div className="profile-form-actions">
                <Button
                  type="submit"
                  variant="primary"
                  loading={updateNameMutation.isPending}
                >
                  Save changes
                </Button>
              </div>
            </form>
          ) : null}
        </section>

        <section className="profile-card" aria-labelledby="change-password-heading">
          <div className="profile-card-header">
            <div className="profile-card-title-group">
              <h2 id="change-password-heading" className="section-title">
                Change password
              </h2>
              <p className="page-subtitle">
                Enter your current password and choose a new password of at least 8 characters.
              </p>
            </div>
            <div className="profile-card-icon" aria-hidden="true">
              <KeyRound size={18} />
            </div>
          </div>

          <form className="profile-form" onSubmit={handlePasswordSubmit} noValidate>
            {passwordSubmitError ? <ErrorBanner message={passwordSubmitError} /> : null}
            {passwordSuccess ? <ErrorBanner tone="success" message={passwordSuccess} /> : null}

            <FormField
              label="Current password"
              htmlFor={currentPasswordIds.inputId}
              error={passwordFieldErrors.current_password}
            >
              <Input
                id={currentPasswordIds.inputId}
                type="password"
                autoComplete="current-password"
                placeholder="Enter current password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (passwordFieldErrors.current_password) {
                    setPasswordFieldErrors((prev) => ({
                      ...prev,
                      current_password: undefined,
                    }));
                  }
                  if (passwordSuccess) setPasswordSuccess(null);
                }}
                hasError={Boolean(passwordFieldErrors.current_password)}
                disabled={changePasswordMutation.isPending}
              />
            </FormField>

            <FormField
              label="New password"
              htmlFor={newPasswordIds.inputId}
              error={passwordFieldErrors.new_password}
              helpText={`Must be at least ${MIN_PASSWORD_LENGTH} characters.`}
            >
              <Input
                id={newPasswordIds.inputId}
                type="password"
                autoComplete="new-password"
                placeholder="Enter new password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (passwordFieldErrors.new_password) {
                    setPasswordFieldErrors((prev) => ({
                      ...prev,
                      new_password: undefined,
                    }));
                  }
                  if (passwordSuccess) setPasswordSuccess(null);
                }}
                hasError={Boolean(passwordFieldErrors.new_password)}
                disabled={changePasswordMutation.isPending}
              />
            </FormField>

            <FormField
              label="Confirm new password"
              htmlFor={confirmPasswordIds.inputId}
              error={passwordFieldErrors.confirm_password}
            >
              <Input
                id={confirmPasswordIds.inputId}
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (passwordFieldErrors.confirm_password) {
                    setPasswordFieldErrors((prev) => ({
                      ...prev,
                      confirm_password: undefined,
                    }));
                  }
                  if (passwordSuccess) setPasswordSuccess(null);
                }}
                hasError={Boolean(passwordFieldErrors.confirm_password)}
                disabled={changePasswordMutation.isPending}
              />
            </FormField>

            <div className="profile-form-actions">
              <Button
                type="submit"
                variant="primary"
                loading={changePasswordMutation.isPending}
              >
                Update password
              </Button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
