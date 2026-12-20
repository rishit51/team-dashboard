import type { ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { Button } from './Button';
import './ui.css';

export function ErrorBanner({
  message,
  tone = 'error',
  onRetry,
  action,
}: {
  message: string;
  tone?: 'error' | 'warning' | 'info' | 'success';
  onRetry?: () => void;
  action?: ReactNode;
}) {
  const Icon =
    tone === 'error'
      ? AlertCircle
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'success'
          ? CheckCircle2
          : Info;
  return (
    <div className={`ui-banner ui-banner--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
      <div className="ui-banner-content">{message}</div>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
      {action}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="ui-empty">
      <div className="ui-empty-icon" aria-hidden="true">
        {icon}
      </div>
      <div className="ui-empty-title">{title}</div>
      <div className="ui-empty-desc">{description}</div>
      {action ? <div className="ui-empty-action">{action}</div> : null}
    </div>
  );
}

export function Skeleton({
  width = '100%',
  height = 16,
  radius,
}: {
  width?: string | number;
  height?: number;
  radius?: number;
}) {
  return (
    <div
      className="skeleton-box"
      style={{
        width,
        height,
        borderRadius: radius !== undefined ? `${radius}px` : undefined,
      }}
      aria-hidden="true"
    />
  );
}
