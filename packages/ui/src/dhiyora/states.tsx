import { CircleAlertIcon, InboxIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../components/button.js';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../components/empty.js';
import { Spinner } from '../components/spinner.js';
import { cn } from '../lib/utils.js';

/** Shown when a list or section has nothing to display yet. */
export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
}: {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Empty data-testid="empty-state" className={cn('border border-border bg-muted', className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon" className="bg-secondary text-secondary-foreground">
          {icon ?? <InboxIcon aria-hidden />}
        </EmptyMedia>
        <EmptyTitle>
          <h2>{title}</h2>
        </EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

/** Shown when something failed to load. Uses the error colour (red) — errors only. */
export function ErrorState({
  title = 'Something went wrong',
  description = 'Please try again. If the problem continues, contact your administrator.',
  onRetry,
  action,
  className,
}: {
  title?: string;
  description?: ReactNode;
  onRetry?: () => void;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Empty
      role="alert"
      data-testid="error-state"
      className={cn('border border-destructive-muted bg-destructive-muted/40', className)}
    >
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className="bg-destructive-muted text-destructive-muted-foreground"
        >
          <CircleAlertIcon aria-hidden />
        </EmptyMedia>
        <EmptyTitle>
          <h2>{title}</h2>
        </EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {(onRetry || action) && (
        <EmptyContent>
          {onRetry && (
            <Button variant="outline" onClick={onRetry}>
              Try again
            </Button>
          )}
          {action}
        </EmptyContent>
      )}
    </Empty>
  );
}

/** Loading indicator with a visible text label (announced to screen readers). */
export function LoadingState({
  label = 'Loading…',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="loading-state"
      className={cn(
        'flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground',
        className,
      )}
    >
      <Spinner aria-hidden role="presentation" className="text-primary" />
      <span>{label}</span>
    </div>
  );
}
