import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Kanban, Monitor, Moon, Sun } from 'lucide-react';
import { getErrorMessage } from '../../api/errors';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { ErrorBanner } from '../../components/ui/Feedback';
import { FormField, Input, useFieldIds } from '../../components/ui/FormControls';
import { useTheme, type ThemePreference } from '../../hooks/useTheme';
import './auth.css';

function AppearanceToggle() {
  const { preference, setPreference } = useTheme();
  const options: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ];

  return (
    <div
      role="group"
      aria-label="Appearance"
      style={{
        display: 'inline-flex',
        backgroundColor: 'var(--bg-recessed)',
        padding: 3,
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-color)',
        gap: 2,
      }}
    >
      {options.map(({ value, label, icon: Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setPreference(value)}
            aria-pressed={active}
            title={`${label} theme`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '4px 8px',
              borderRadius: 6,
              border: 'none',
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
              backgroundColor: active ? 'var(--bg-card)' : 'transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              boxShadow: active ? 'var(--shadow-xs)' : 'none',
            }}
          >
            <Icon size={13} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function getRedirectTarget(location: ReturnType<typeof useLocation>): string {
  const params = new URLSearchParams(location.search);
  const next = params.get('next');
  if (next && next.startsWith('/') && !next.startsWith('//')) {
    return next;
  }
  const stateFrom = (location.state as { from?: string } | null)?.from;
  if (stateFrom && stateFrom.startsWith('/') && !stateFrom.startsWith('//')) {
    return stateFrom;
  }
  return '/projects';
}

export function LoginPage() {
  const { isAuthenticated, login, sessionExpired, clearSessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const target = getRedirectTarget(location);

  const emailIds = useFieldIds('login-email');
  const passwordIds = useFieldIds('login-password');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated) {
    return <Navigate to={target} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);
    clearSessionExpired();

    const trimmedEmail = email.trim();
    let hasErr = false;
    if (!trimmedEmail) {
      setEmailError('Email is required.');
      hasErr = true;
    } else {
      setEmailError(undefined);
    }
    if (!password) {
      setPasswordError('Password is required.');
      hasErr = true;
    } else {
      setPasswordError(undefined);
    }
    if (hasErr) return;

    setSubmitting(true);
    try {
      await login(trimmedEmail, password);
      navigate(target, { replace: true });
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Unable to sign in.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <header className="auth-topbar">
        <div className="auth-brand">
          <span className="auth-brand-mark" aria-hidden="true">
            <Kanban size={16} />
          </span>
          <span>Team Dashboard</span>
        </div>
        <AppearanceToggle />
      </header>

      <main className="auth-center">
        <section className="auth-card" aria-labelledby="login-heading">
          <div className="auth-header">
            <h1 id="login-heading" className="auth-title">
              Sign in
            </h1>
            <p className="auth-subtitle">Enter your account credentials to continue.</p>
          </div>

          {sessionExpired ? (
            <ErrorBanner
              tone="warning"
              message="Your session has expired or was signed out. Please sign in again to continue."
            />
          ) : null}

          {submitError ? <ErrorBanner message={submitError} /> : null}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <FormField label="Email" htmlFor={emailIds.inputId} error={emailError}>
              <Input
                id={emailIds.inputId}
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                hasError={Boolean(emailError)}
                disabled={submitting}
              />
            </FormField>

            <FormField label="Password" htmlFor={passwordIds.inputId} error={passwordError}>
              <Input
                id={passwordIds.inputId}
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                hasError={Boolean(passwordError)}
                disabled={submitting}
              />
            </FormField>

            <Button type="submit" variant="primary" loading={submitting} style={{ width: '100%' }}>
              Sign in
            </Button>
          </form>

          <div className="auth-footer">
            Need an account? <Link to={`/register${location.search}`}>Create an account</Link>
          </div>
        </section>
      </main>
    </div>
  );
}

export function RegisterPage() {
  const { isAuthenticated, registerAndLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const target = getRedirectTarget(location);

  const nameIds = useFieldIds('reg-name');
  const emailIds = useFieldIds('reg-email');
  const passwordIds = useFieldIds('reg-password');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated) {
    return <Navigate to={target} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);

    const nextErrors: { name?: string; email?: string; password?: string } = {};
    if (!name.trim()) nextErrors.name = 'Name is required.';
    if (!email.trim()) nextErrors.email = 'Email is required.';
    else if (!email.includes('@')) nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Password is required.';
    else if (password.length < 3) nextErrors.password = 'Password is too short.';

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const result = await registerAndLogin({
        name: name.trim(),
        email: email.trim(),
        password,
      });
      if (result.autoLoggedIn) {
        navigate(target, { replace: true });
      } else {
        navigate(`/login${location.search}`, { replace: true });
      }
    } catch (err) {
      setSubmitError(getErrorMessage(err, 'Unable to create account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <header className="auth-topbar">
        <div className="auth-brand">
          <span className="auth-brand-mark" aria-hidden="true">
            <Kanban size={16} />
          </span>
          <span>Team Dashboard</span>
        </div>
        <AppearanceToggle />
      </header>

      <main className="auth-center">
        <section className="auth-card" aria-labelledby="register-heading">
          <div className="auth-header">
            <h1 id="register-heading" className="auth-title">
              Create account
            </h1>
            <p className="auth-subtitle">Register to create or join team projects.</p>
          </div>

          {submitError ? <ErrorBanner message={submitError} /> : null}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <FormField label="Full name" htmlFor={nameIds.inputId} error={fieldErrors.name}>
              <Input
                id={nameIds.inputId}
                type="text"
                autoComplete="name"
                placeholder="Alex Morgan"
                value={name}
                onChange={(e) => setName(e.target.value)}
                hasError={Boolean(fieldErrors.name)}
                disabled={submitting}
                maxLength={200}
              />
            </FormField>

            <FormField label="Email" htmlFor={emailIds.inputId} error={fieldErrors.email}>
              <Input
                id={emailIds.inputId}
                type="email"
                autoComplete="email"
                placeholder="alex@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                hasError={Boolean(fieldErrors.email)}
                disabled={submitting}
              />
            </FormField>

            <FormField label="Password" htmlFor={passwordIds.inputId} error={fieldErrors.password}>
              <Input
                id={passwordIds.inputId}
                type="password"
                autoComplete="new-password"
                placeholder="Choose a password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                hasError={Boolean(fieldErrors.password)}
                disabled={submitting}
              />
            </FormField>

            <Button type="submit" variant="primary" loading={submitting} style={{ width: '100%' }}>
              Create account
            </Button>
          </form>

          <div className="auth-footer">
            Already have an account? <Link to={`/login${location.search}`}>Sign in</Link>
          </div>
        </section>
      </main>
    </div>
  );
}
