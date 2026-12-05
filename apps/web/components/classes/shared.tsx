'use client';

import type { EnrollmentStatus } from '@dhiyora/types';
import { Alert, AlertDescription, Badge, Button, toast } from '@dhiyora/ui';
import { formatClassCode } from '@dhiyora/validation';
import { CopyIcon } from 'lucide-react';
import { ApiError } from '@/lib/api/client';

/** The API's message for a failed request, or a generic one. */
export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
}

/** Inline error for a failed action (red is used for errors only). */
export function ActionError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{errorText(error)}</AlertDescription>
    </Alert>
  );
}

const ENROLLMENT_LABEL: Record<EnrollmentStatus, string> = {
  PENDING: 'Waiting for approval',
  ACTIVE: 'Joined',
  REJECTED: 'Not approved',
  REMOVED: 'Removed',
  EXPIRED: 'Request expired',
};

const ENROLLMENT_VARIANT = {
  PENDING: 'info',
  ACTIVE: 'success',
  REJECTED: 'error',
  REMOVED: 'secondary',
  EXPIRED: 'warning',
} as const;

export function EnrollmentBadge({ status }: { status: EnrollmentStatus }) {
  return (
    <Badge variant={ENROLLMENT_VARIANT[status]} data-testid="enrollment-status">
      {ENROLLMENT_LABEL[status]}
    </Badge>
  );
}

/** The class code in large, readable groups, with a copy button. */
export function ClassCode({ code }: { code: string }) {
  const shown = formatClassCode(code);
  async function copy() {
    try {
      await navigator.clipboard.writeText(shown);
      toast.success('Class code copied');
    } catch {
      toast.error('Could not copy. Select the code and copy it instead.');
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        data-testid="class-code"
        className="rounded-lg border border-border bg-muted px-4 py-2 font-mono text-2xl font-semibold tracking-[0.2em] text-foreground select-all"
      >
        {shown}
      </span>
      <Button variant="outline" size="sm" onClick={() => void copy()}>
        <CopyIcon aria-hidden /> Copy
      </Button>
    </div>
  );
}

/** Short date for lists, e.g. "4 Dec 2026". */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
