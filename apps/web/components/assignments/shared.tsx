'use client';

import type { AssignmentFile, MaterialKind, SubmissionStatus } from '@dhiyora/types';
import { Badge, Button } from '@dhiyora/ui';
import { formatFileSize } from '@dhiyora/validation';
import {
  DownloadIcon,
  ExternalLinkIcon,
  FileTextIcon,
  FileTypeIcon,
  ImageIcon,
  PresentationIcon,
  SheetIcon,
  VideoIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { assignmentFileUrl } from '@/lib/api/assignments';

const KIND_ICON: Record<MaterialKind, ReactNode> = {
  pdf: <FileTextIcon aria-hidden />,
  image: <ImageIcon aria-hidden />,
  document: <FileTypeIcon aria-hidden />,
  presentation: <PresentationIcon aria-hidden />,
  spreadsheet: <SheetIcon aria-hidden />,
  video: <VideoIcon aria-hidden />,
};

/** "12 Dec 2026, 17:00" in the viewer's own time zone. */
export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** An ISO time as a datetime-local input value ("2026-12-12T17:00", local time). */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A datetime-local input value as an ISO time (null when empty). */
export function fromLocalInput(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

export const isPast = (iso: string | null) => iso !== null && new Date(iso).getTime() < Date.now();

/** "8 / 10" — marks shown without trailing zeros. */
export function marksText(marks: number, maxMarks: number): string {
  return `${marks} / ${maxMarks}`;
}

export function DueText({ dueAt }: { dueAt: string | null }) {
  if (!dueAt) return <span>No due date</span>;
  return <span>Due {dateTime(dueAt)}</span>;
}

export function DraftBadge() {
  return <Badge variant="info">Draft</Badge>;
}

const TEACHER_LABEL: Record<SubmissionStatus, string> = {
  SUBMITTED: 'Handed in',
  LATE: 'Handed in late',
  UNDER_REVIEW: 'In review',
  GRADED: 'Graded, not returned',
  RETURNED: 'Returned',
};

const TEACHER_VARIANT = {
  SUBMITTED: 'info',
  LATE: 'warning',
  UNDER_REVIEW: 'highlight',
  GRADED: 'highlight',
  RETURNED: 'success',
} as const;

/** The status of a student's work, as the teacher sees it. */
export function TeacherStatusBadge({ status }: { status: SubmissionStatus | null }) {
  if (!status) {
    return (
      <Badge variant="secondary" data-testid="submission-status">
        Not handed in
      </Badge>
    );
  }
  return (
    <Badge variant={TEACHER_VARIANT[status]} data-testid="submission-status">
      {TEACHER_LABEL[status]}
    </Badge>
  );
}

/**
 * The status of the student's own work. Reviewing and saved grades read "Being reviewed": the
 * marks are hidden until the teacher returns the work (S8-1).
 */
export function StudentStatusBadge({
  status,
  dueAt,
  closed,
}: {
  status: SubmissionStatus | null;
  dueAt: string | null;
  closed: boolean;
}) {
  let label: string;
  let variant: 'secondary' | 'info' | 'warning' | 'highlight' | 'success';
  switch (status) {
    case null:
      if (closed) [label, variant] = ['Closed', 'secondary'];
      else if (isPast(dueAt)) [label, variant] = ['Missing', 'warning'];
      else [label, variant] = ['To do', 'secondary'];
      break;
    case 'SUBMITTED':
      [label, variant] = ['Handed in', 'info'];
      break;
    case 'LATE':
      [label, variant] = ['Handed in late', 'warning'];
      break;
    case 'UNDER_REVIEW':
    case 'GRADED':
      [label, variant] = ['Being reviewed', 'highlight'];
      break;
    case 'RETURNED':
      [label, variant] = ['Returned', 'success'];
      break;
  }
  return (
    <Badge variant={variant} data-testid="my-status">
      {label}
    </Badge>
  );
}

/** Files with Open (PDF, images) and Download buttons; `actions` adds e.g. a remove button. */
export function AssignmentFileList({
  classId,
  assignmentId,
  files,
  actions,
  testId = 'assignment-files',
}: {
  classId: string;
  assignmentId: string;
  files: AssignmentFile[];
  actions?: (file: AssignmentFile) => ReactNode;
  testId?: string;
}) {
  return (
    <ul className="space-y-2" data-testid={testId}>
      {files.map((file) => (
        <li
          key={file.id}
          className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
          data-testid="assignment-file"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-primary [&_svg]:size-4">
              {KIND_ICON[file.kind]}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium break-all text-foreground">{file.fileName}</p>
              <p className="text-xs text-muted-foreground">{formatFileSize(file.sizeBytes)}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {file.viewable && (
              <Button asChild variant="outline" size="sm">
                <a
                  href={assignmentFileUrl(classId, assignmentId, file.id, 'view')}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLinkIcon aria-hidden /> Open
                  <span className="sr-only"> {file.fileName} (opens in a new tab)</span>
                </a>
              </Button>
            )}
            <Button asChild variant="outline" size="sm">
              <a href={assignmentFileUrl(classId, assignmentId, file.id, 'download')}>
                <DownloadIcon aria-hidden /> Download
                <span className="sr-only"> {file.fileName}</span>
              </a>
            </Button>
            {actions?.(file)}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A thin progress bar for uploads. */
export function UploadProgress({ progress, label }: { progress: number; label: string }) {
  return (
    <div className="space-y-1">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width]"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        {progress < 1 ? `Uploading… ${Math.round(progress * 100)}%` : 'Checking the files…'}
      </p>
    </div>
  );
}
