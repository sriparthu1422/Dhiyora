'use client';

import type { AssignmentDetail, AssignmentFile, StudentAssignment } from '@dhiyora/types';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
  toast,
} from '@dhiyora/ui';
import {
  ASSIGNMENT_ACCEPT,
  ASSIGNMENT_FILE_TYPES_TEXT,
  ASSIGNMENT_MAX_FILES,
  checkAssignmentFile,
  formatFileSize,
} from '@dhiyora/validation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, ClipboardListIcon, XIcon } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  assignmentKeys,
  fetchAssignment,
  fetchClassAssignments,
  fetchMyAssignments,
  handInAssignment,
} from '@/lib/api/assignments';
import { ApiError } from '@/lib/api/client';
import { ActionError } from '../classes/shared';
import {
  AssignmentFileList,
  dateTime,
  DueText,
  isPast,
  marksText,
  StudentStatusBadge,
  UploadProgress,
} from './shared';

const studentAssignmentHref = (classId: string, assignmentId: string) =>
  `/student/classes/${classId}/assignments/${assignmentId}`;

function StudentAssignmentItem({
  assignment,
  showClass,
}: {
  assignment: StudentAssignment;
  showClass: boolean;
}) {
  const s = assignment.submission;
  return (
    <li
      className="flex flex-col gap-2 rounded-lg border border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="assignment"
    >
      <div className="min-w-0 space-y-1">
        <Link
          href={studentAssignmentHref(assignment.classId, assignment.id)}
          className="font-medium break-words text-foreground underline-offset-4 hover:underline"
        >
          {assignment.title}
        </Link>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <StudentStatusBadge
            status={s?.status ?? null}
            dueAt={assignment.dueAt}
            closed={assignment.closed}
          />
          {showClass && <span>{assignment.class.name}</span>}
          {assignment.subject && <Badge variant="secondary">{assignment.subject.name}</Badge>}
          <DueText dueAt={assignment.dueAt} />
          {s?.marks !== null && s?.marks !== undefined && (
            <span className="font-medium text-foreground" data-testid="my-marks">
              {marksText(s.marks, assignment.maxMarks)}
            </span>
          )}
        </div>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link href={studentAssignmentHref(assignment.classId, assignment.id)}>
          Open<span className="sr-only"> {assignment.title}</span>
        </Link>
      </Button>
    </li>
  );
}

/** Student class page → Assignments. */
export function StudentClassAssignmentsCard({ classId }: { classId: string }) {
  const assignments = useQuery({
    queryKey: assignmentKeys.forClass(classId),
    queryFn: () => fetchClassAssignments(classId),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Assignments</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {assignments.isPending ? (
          <LoadingState label="Loading assignments…" />
        ) : assignments.isError ? (
          <ErrorState onRetry={() => void assignments.refetch()} />
        ) : assignments.data.assignments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Your teacher hasn’t set any assignments in this class yet.
          </p>
        ) : (
          <ul className="space-y-2" data-testid="assignment-list">
            {(assignments.data.assignments as StudentAssignment[]).map((a) => (
              <StudentAssignmentItem key={a.id} assignment={a} showClass={false} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Student dashboard → Assignments: published assignments of every class they have joined. */
export function StudentAssignmentsPage() {
  const assignments = useQuery({ queryKey: assignmentKeys.mine, queryFn: fetchMyAssignments });
  return (
    <>
      <PageHeader title="Assignments" description="Work set by your teachers, soonest due first." />
      {assignments.isPending ? (
        <LoadingState label="Loading assignments…" />
      ) : assignments.isError ? (
        <ErrorState onRetry={() => void assignments.refetch()} />
      ) : assignments.data.length === 0 ? (
        <EmptyState
          icon={<ClipboardListIcon aria-hidden />}
          title="No assignments yet"
          description="When your teachers set work, it appears here."
          action={
            <Button asChild variant="outline">
              <Link href="/student/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2" data-testid="my-assignments">
          {assignments.data.map((a) => (
            <StudentAssignmentItem key={a.id} assignment={a} showClass />
          ))}
        </ul>
      )}
    </>
  );
}

// ── Assignment page (student) ─────────────────────────────────────────

export function StudentAssignmentPage({
  classId,
  assignmentId,
}: {
  classId: string;
  assignmentId: string;
}) {
  const assignment = useQuery({
    queryKey: assignmentKeys.detail(classId, assignmentId),
    queryFn: () => fetchAssignment(classId, assignmentId),
  });
  const back = (
    <Button asChild variant="ghost" size="sm" className="w-fit">
      <Link href={`/student/classes/${classId}`}>
        <ArrowLeftIcon aria-hidden /> Back to the class
      </Link>
    </Button>
  );
  if (assignment.isPending) return <LoadingState label="Loading the assignment…" />;
  if (assignment.isError) {
    return (
      <>
        {back}
        {assignment.error instanceof ApiError && assignment.error.status === 404 ? (
          <ErrorState
            title="Assignment not found"
            description="It may have been withdrawn, or you are no longer in this class."
          />
        ) : (
          <ErrorState onRetry={() => void assignment.refetch()} />
        )}
      </>
    );
  }
  const a = assignment.data;
  return (
    <>
      {back}
      <PageHeader
        title={a.title}
        description={
          <>
            {a.class.name} · <DueText dueAt={a.dueAt} /> · {a.maxMarks} marks
          </>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Instructions</h2>
          </CardTitle>
          {a.subject && (
            <CardDescription>
              <Badge variant="secondary">{a.subject.name}</Badge>
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="whitespace-pre-line text-foreground" data-testid="instructions">
            {a.instructions || 'Your teacher did not add written instructions.'}
          </p>
          {a.attachments.length > 0 && (
            <AssignmentFileList classId={a.classId} assignmentId={a.id} files={a.attachments} />
          )}
        </CardContent>
      </Card>
      <MyWorkCard assignment={a} />
    </>
  );
}

function MyWorkCard({ assignment }: { assignment: AssignmentDetail }) {
  const mine = assignment.mySubmission;
  const [editing, setEditing] = useState(false);
  const canHandIn =
    !assignment.class.archived &&
    !assignment.closed &&
    (mine === null || mine.status === 'SUBMITTED' || mine.status === 'LATE');

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your work</h2>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <StudentStatusBadge
            status={mine?.status ?? null}
            dueAt={assignment.dueAt}
            closed={assignment.closed}
          />
          {mine && <span>Handed in {dateTime(mine.submittedAt)}</span>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {mine?.status === 'RETURNED' && mine.marks !== null && (
          <div className="rounded-lg border border-border bg-muted/40 p-4" data-testid="my-grade">
            <p className="text-sm text-muted-foreground">Marks</p>
            <p className="font-heading text-2xl font-semibold text-foreground">
              {marksText(mine.marks, assignment.maxMarks)}
            </p>
            {mine.feedback && (
              <>
                <p className="mt-3 text-sm text-muted-foreground">Feedback from your teacher</p>
                <p className="whitespace-pre-line text-foreground">{mine.feedback}</p>
              </>
            )}
          </div>
        )}
        {(mine?.status === 'UNDER_REVIEW' || mine?.status === 'GRADED') && (
          <Alert>
            <AlertDescription>
              Your teacher is reviewing this work. You will see your marks when it is returned.
            </AlertDescription>
          </Alert>
        )}
        {mine && !editing && (
          <>
            {mine.textAnswer && (
              <p
                className="rounded-lg border border-border p-3 whitespace-pre-line text-foreground"
                data-testid="my-answer"
              >
                {mine.textAnswer}
              </p>
            )}
            {mine.files.length > 0 && (
              <AssignmentFileList
                classId={assignment.classId}
                assignmentId={assignment.id}
                files={mine.files}
                testId="my-files"
              />
            )}
            {canHandIn && (
              <div className="flex justify-end">
                <Button variant="outline" onClick={() => setEditing(true)}>
                  Change and hand in again
                </Button>
              </div>
            )}
          </>
        )}
        {!mine && !canHandIn && (
          <p className="text-sm text-muted-foreground">
            {assignment.class.archived
              ? 'This class is archived, so work can no longer be handed in.'
              : 'The due date has passed and your teacher is not accepting late work.'}
          </p>
        )}
        {canHandIn && (!mine || editing) && (
          <HandInForm
            assignment={assignment}
            onDone={() => setEditing(false)}
            onCancel={mine ? () => setEditing(false) : undefined}
          />
        )}
      </CardContent>
    </Card>
  );
}

function HandInForm({
  assignment,
  onDone,
  onCancel,
}: {
  assignment: AssignmentDetail;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const queryClient = useQueryClient();
  const mine = assignment.mySubmission;
  const [textAnswer, setTextAnswer] = useState(mine?.textAnswer ?? '');
  const [kept, setKept] = useState<AssignmentFile[]>(mine?.files ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const total = kept.length + files.length;
  const late = isPast(assignment.dueAt);

  function addFiles(list: FileList | null) {
    // Copy first: the FileList is live, and clearing the input empties it.
    const chosen = list ? [...list] : [];
    if (fileInput.current) fileInput.current.value = '';
    if (chosen.length === 0) return;
    for (const file of chosen) {
      const problem = checkAssignmentFile(file);
      if (problem) {
        setFileError(`${file.name}: ${problem}`);
        return;
      }
    }
    if (total + chosen.length > ASSIGNMENT_MAX_FILES) {
      setFileError(`You can hand in at most ${ASSIGNMENT_MAX_FILES} files.`);
      return;
    }
    setFileError(null);
    setFiles((current) => [...current, ...chosen]);
  }

  async function submit() {
    if (!textAnswer.trim() && total === 0) {
      setError(new ApiError(400, 'Write an answer or attach at least one file.'));
      return;
    }
    setError(null);
    setProgress(0);
    try {
      await handInAssignment(
        assignment.classId,
        assignment.id,
        { textAnswer, keepFileIds: kept.map((f) => f.id), files },
        setProgress,
      ).promise;
      toast.success(late ? 'Handed in (late)' : 'Handed in');
      await queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
      onDone();
    } catch (e) {
      setError(e);
    } finally {
      setProgress(null);
    }
  }

  const busy = progress !== null;
  return (
    <form
      noValidate
      data-testid="hand-in-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <FieldGroup>
        {late && (
          <Alert>
            <AlertDescription>
              The due date has passed. Your work will be marked as late.
            </AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor="hand-in-answer">
            Your answer (optional if you attach files)
          </FieldLabel>
          <Textarea
            id="hand-in-answer"
            rows={6}
            maxLength={20_000}
            value={textAnswer}
            disabled={busy}
            onChange={(e) => setTextAnswer(e.target.value)}
          />
        </Field>
        <Field data-invalid={fileError ? true : undefined}>
          <FieldLabel htmlFor="hand-in-files">Files</FieldLabel>
          <Input
            ref={fileInput}
            id="hand-in-files"
            type="file"
            multiple
            accept={ASSIGNMENT_ACCEPT}
            disabled={busy || total >= ASSIGNMENT_MAX_FILES}
            onChange={(e) => addFiles(e.target.files)}
          />
          <FieldDescription>
            Up to {ASSIGNMENT_MAX_FILES} files: {ASSIGNMENT_FILE_TYPES_TEXT}, 25 MB each.
          </FieldDescription>
          {fileError && <FieldError>{fileError}</FieldError>}
        </Field>
        {total > 0 && (
          <ul className="space-y-1" data-testid="hand-in-file-list">
            {kept.map((f) => (
              <ChosenFile
                key={f.id}
                name={f.fileName}
                size={f.sizeBytes}
                disabled={busy}
                onRemove={() => setKept((current) => current.filter((k) => k.id !== f.id))}
              />
            ))}
            {files.map((f, index) => (
              <ChosenFile
                key={`${f.name}-${index}`}
                name={f.name}
                size={f.size}
                disabled={busy}
                onRemove={() => setFiles((current) => current.filter((_, i) => i !== index))}
              />
            ))}
          </ul>
        )}
        {busy && <UploadProgress progress={progress} label="Hand-in progress" />}
        <ActionError error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? 'Handing in…' : mine ? 'Hand in again' : 'Hand in'}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

function ChosenFile({
  name,
  size,
  disabled,
  onRemove,
}: {
  name: string;
  size: number;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5 text-sm">
      <span className="min-w-0 break-all text-foreground">
        {name} <span className="text-muted-foreground">· {formatFileSize(size)}</span>
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        aria-label={`Remove ${name}`}
        onClick={onRemove}
      >
        <XIcon aria-hidden />
      </Button>
    </li>
  );
}
