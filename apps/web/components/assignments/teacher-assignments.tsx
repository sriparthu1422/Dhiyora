'use client';

import type {
  AssignmentDetail,
  ClassDetail,
  SubmissionRow,
  TeacherAssignment,
} from '@dhiyora/types';
import {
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
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Label,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  toast,
} from '@dhiyora/ui';
import {
  ASSIGNMENT_ACCEPT,
  ASSIGNMENT_FILE_TYPES_TEXT,
  ASSIGNMENT_MAX_FILES,
  assignmentFormSchema,
  checkAssignmentFile,
} from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftIcon,
  ClipboardListIcon,
  PaperclipIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  assignmentKeys,
  createAssignment,
  deleteAssignment,
  fetchAssignment,
  fetchClassAssignments,
  fetchSubmissions,
  fetchTeachingAssignments,
  removeAssignmentAttachment,
  setAssignmentPublished,
  updateAssignment,
  uploadAssignmentAttachment,
} from '@/lib/api/assignments';
import { classKeys, fetchClass } from '@/lib/api/classes';
import { ApiError } from '@/lib/api/client';
import { ActionError, errorText } from '../classes/shared';
import {
  AssignmentFileList,
  dateTime,
  DraftBadge,
  DueText,
  fromLocalInput,
  marksText,
  TeacherStatusBadge,
  toLocalInput,
  UploadProgress,
} from './shared';

export const teacherAssignmentHref = (classId: string, assignmentId: string) =>
  `/teacher/classes/${classId}/assignments/${assignmentId}`;

function useRefreshAssignments() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
}

/** "3 of 20 handed in · 2 to return" */
function CountsText({ assignment }: { assignment: TeacherAssignment }) {
  if (assignment.status === 'DRAFT') return <span>Not published yet</span>;
  const { students, submitted, toReturn } = assignment.counts;
  return (
    <span data-testid="assignment-counts">
      {submitted} of {students} handed in
      {toReturn > 0 && ` · ${toReturn} to return`}
    </span>
  );
}

function AssignmentListItem({ assignment }: { assignment: TeacherAssignment }) {
  return (
    <li
      className="flex flex-col gap-2 rounded-lg border border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="assignment"
    >
      <div className="min-w-0 space-y-1">
        <Link
          href={teacherAssignmentHref(assignment.classId, assignment.id)}
          className="font-medium break-words text-foreground underline-offset-4 hover:underline"
        >
          {assignment.title}
        </Link>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          {assignment.status === 'DRAFT' && <DraftBadge />}
          {assignment.subject && <Badge variant="secondary">{assignment.subject.name}</Badge>}
          <DueText dueAt={assignment.dueAt} />
          <span aria-hidden>·</span>
          <span>{assignment.maxMarks} marks</span>
          <span aria-hidden>·</span>
          <CountsText assignment={assignment} />
        </div>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link href={teacherAssignmentHref(assignment.classId, assignment.id)}>
          Open<span className="sr-only"> {assignment.title}</span>
        </Link>
      </Button>
    </li>
  );
}

// ── Class page: Assignments tab ───────────────────────────────────────

export function ClassAssignmentsTab({ klass }: { klass: ClassDetail }) {
  const assignments = useQuery({
    queryKey: assignmentKeys.forClass(klass.id),
    queryFn: () => fetchClassAssignments(klass.id),
  });
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>Assignments</h2>
          </CardTitle>
          <CardDescription>
            New assignments start as drafts. Students see them once you publish.
          </CardDescription>
        </div>
        {!klass.archived && <NewAssignmentButton klass={klass} />}
      </CardHeader>
      <CardContent>
        {assignments.isPending ? (
          <LoadingState label="Loading assignments…" />
        ) : assignments.isError ? (
          <ErrorState onRetry={() => void assignments.refetch()} />
        ) : assignments.data.assignments.length === 0 ? (
          <EmptyState
            icon={<ClipboardListIcon aria-hidden />}
            title="No assignments yet"
            description="Create an assignment, add instructions and files, then publish it to the class."
          />
        ) : (
          <ul className="space-y-2" data-testid="assignment-list">
            {(assignments.data.assignments as TeacherAssignment[]).map((a) => (
              <AssignmentListItem key={a.id} assignment={a} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

type NewAssignmentValues = { title: string; maxMarks: string };

function NewAssignmentButton({ klass }: { klass: ClassDetail }) {
  const router = useRouter();
  const refresh = useRefreshAssignments();
  const [open, setOpen] = useState(false);
  const form = useForm<NewAssignmentValues>({
    resolver: zodResolver(assignmentFormSchema.pick({ title: true, maxMarks: true })),
    defaultValues: { title: '', maxMarks: '10' },
  });
  const create = useMutation({
    mutationFn: (values: NewAssignmentValues) =>
      createAssignment(klass.id, { title: values.title, maxMarks: Number(values.maxMarks) }),
    onSuccess: async (assignment) => {
      toast.success('Draft created. Add instructions and a due date, then publish.');
      await refresh();
      router.push(teacherAssignmentHref(klass.id, assignment.id));
    },
  });
  const errors = form.formState.errors;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          form.reset();
          create.reset();
        }
      }}
      trigger={
        <Button>
          <PlusIcon aria-hidden /> New assignment
        </Button>
      }
      title="New assignment"
      description="It is saved as a draft. You add instructions, a due date and files next."
    >
      <form
        onSubmit={(e) => void form.handleSubmit((values) => create.mutate(values))(e)}
        noValidate
      >
        <FieldGroup>
          <Field data-invalid={errors.title ? true : undefined}>
            <FieldLabel htmlFor="new-assignment-title">Title</FieldLabel>
            <Input
              id="new-assignment-title"
              maxLength={200}
              aria-invalid={errors.title ? true : undefined}
              {...form.register('title')}
            />
            {errors.title && <FieldError>{errors.title.message}</FieldError>}
          </Field>
          <Field data-invalid={errors.maxMarks ? true : undefined}>
            <FieldLabel htmlFor="new-assignment-marks">Maximum marks</FieldLabel>
            <Input
              id="new-assignment-marks"
              inputMode="decimal"
              aria-invalid={errors.maxMarks ? true : undefined}
              {...form.register('maxMarks')}
            />
            {errors.maxMarks && <FieldError>{errors.maxMarks.message}</FieldError>}
          </Field>
          <ActionError error={create.error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create draft'}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </Modal>
  );
}

// ── Assignment page (teacher) ─────────────────────────────────────────

export function TeacherAssignmentPage({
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
      <Link href={`/teacher/classes/${classId}?tab=assignments`}>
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
            description="It may have been deleted, or it belongs to another class."
          />
        ) : (
          <ErrorState onRetry={() => void assignment.refetch()} />
        )}
      </>
    );
  }
  const data = assignment.data;
  const canChange = data.viewerRole === 'teach' && !data.class.archived;
  return (
    <>
      {back}
      <PageHeader
        title={data.title}
        description={
          <>
            {data.class.name}
            {data.status === 'DRAFT' && (
              <span className="ml-2">
                <DraftBadge />
              </span>
            )}
            {data.class.archived && (
              <Badge variant="secondary" className="ml-2">
                Archived class
              </Badge>
            )}
          </>
        }
        actions={canChange ? <PublishActions assignment={data} /> : undefined}
      />
      {canChange ? (
        <AssignmentDetailsForm assignment={data} />
      ) : (
        <ReadOnlyDetails assignment={data} />
      )}
      <AttachmentsCard assignment={data} canChange={canChange} />
      <SubmissionsCard assignment={data} />
    </>
  );
}

function PublishActions({ assignment }: { assignment: AssignmentDetail }) {
  const router = useRouter();
  const refresh = useRefreshAssignments();
  const [confirming, setConfirming] = useState(false);
  const publish = useMutation({
    mutationFn: (published: boolean) =>
      setAssignmentPublished(assignment.classId, assignment.id, published),
    onSuccess: async (updated) => {
      toast.success(
        updated.status === 'PUBLISHED' ? 'Published to the class' : 'Moved back to draft',
      );
      await refresh();
    },
    onError: (error) => toast.error(errorText(error)),
  });
  const remove = useMutation({
    mutationFn: () => deleteAssignment(assignment.classId, assignment.id),
    onSuccess: async () => {
      toast.success(`“${assignment.title}” deleted`);
      router.push(`/teacher/classes/${assignment.classId}?tab=assignments`);
      await refresh();
    },
  });
  const handedIn = (assignment.counts?.submitted ?? 0) > 0;

  if (assignment.status === 'PUBLISHED') {
    return handedIn ? null : (
      <Button variant="outline" disabled={publish.isPending} onClick={() => publish.mutate(false)}>
        Move back to draft
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Modal
        open={confirming}
        onOpenChange={(next) => {
          setConfirming(next);
          if (!next) remove.reset();
        }}
        trigger={
          <Button variant="outline">
            <Trash2Icon aria-hidden /> Delete draft
          </Button>
        }
        title="Delete this draft?"
        description={`“${assignment.title}” and its files will be deleted. This cannot be undone.`}
      >
        <ActionError error={remove.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </Modal>
      <Button disabled={publish.isPending} onClick={() => publish.mutate(true)}>
        {publish.isPending ? 'Publishing…' : 'Publish'}
      </Button>
    </div>
  );
}

type DetailsValues = { title: string; instructions: string; maxMarks: string; dueAt: string };

const NO_SUBJECT = 'none';

function AssignmentDetailsForm({ assignment }: { assignment: AssignmentDetail }) {
  const refresh = useRefreshAssignments();
  const klass = useQuery({
    queryKey: classKeys.detail(assignment.classId),
    queryFn: () => fetchClass(assignment.classId),
  });
  const initial = (): DetailsValues => ({
    title: assignment.title,
    instructions: assignment.instructions,
    maxMarks: String(assignment.maxMarks),
    dueAt: toLocalInput(assignment.dueAt),
  });
  const form = useForm<DetailsValues>({
    resolver: zodResolver(assignmentFormSchema),
    defaultValues: initial(),
  });
  const [subjectId, setSubjectId] = useState(assignment.subject?.id ?? NO_SUBJECT);
  const [acceptLate, setAcceptLate] = useState(assignment.acceptLateSubmissions);
  const save = useMutation({
    mutationFn: (values: DetailsValues) =>
      updateAssignment(assignment.classId, assignment.id, {
        title: values.title,
        instructions: values.instructions,
        maxMarks: Number(values.maxMarks),
        // Sent only when changed: an unchanged due date that has passed must not be re-checked.
        dueAt: form.formState.dirtyFields.dueAt ? fromLocalInput(values.dueAt) : undefined,
        subjectId: subjectId === NO_SUBJECT ? null : subjectId,
        acceptLateSubmissions: acceptLate,
      }),
    onSuccess: async (updated) => {
      toast.success('Assignment saved');
      form.reset({
        title: updated.title,
        instructions: updated.instructions,
        maxMarks: String(updated.maxMarks),
        dueAt: toLocalInput(updated.dueAt),
      });
      await refresh();
    },
  });
  const errors = form.formState.errors;
  const subjects = klass.data?.subjects ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Details</h2>
        </CardTitle>
        <CardDescription>
          {assignment.status === 'DRAFT'
            ? 'Students see these once you publish.'
            : 'Changes are shown to students straight away.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(e) => void form.handleSubmit((values) => save.mutate(values))(e)}
          noValidate
          data-testid="assignment-details-form"
        >
          <FieldGroup>
            <Field data-invalid={errors.title ? true : undefined}>
              <FieldLabel htmlFor="assignment-title">Title</FieldLabel>
              <Input
                id="assignment-title"
                maxLength={200}
                aria-invalid={errors.title ? true : undefined}
                {...form.register('title')}
              />
              {errors.title && <FieldError>{errors.title.message}</FieldError>}
            </Field>
            <Field data-invalid={errors.instructions ? true : undefined}>
              <FieldLabel htmlFor="assignment-instructions">Instructions</FieldLabel>
              <Textarea
                id="assignment-instructions"
                rows={6}
                maxLength={10_000}
                {...form.register('instructions')}
              />
              {errors.instructions && <FieldError>{errors.instructions.message}</FieldError>}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={errors.dueAt ? true : undefined}>
                <FieldLabel htmlFor="assignment-due">Due date and time (optional)</FieldLabel>
                <Input id="assignment-due" type="datetime-local" {...form.register('dueAt')} />
                <FieldDescription>Shown in each person’s own time zone.</FieldDescription>
              </Field>
              <Field data-invalid={errors.maxMarks ? true : undefined}>
                <FieldLabel htmlFor="assignment-marks">Maximum marks</FieldLabel>
                <Input
                  id="assignment-marks"
                  inputMode="decimal"
                  aria-invalid={errors.maxMarks ? true : undefined}
                  {...form.register('maxMarks')}
                />
                {errors.maxMarks && <FieldError>{errors.maxMarks.message}</FieldError>}
              </Field>
            </div>
            {subjects.length > 0 && (
              <Field>
                <FieldLabel htmlFor="assignment-subject">Subject (optional)</FieldLabel>
                <Select value={subjectId} onValueChange={setSubjectId}>
                  <SelectTrigger id="assignment-subject" className="w-full sm:w-72">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_SUBJECT}>No subject</SelectItem>
                    {subjects.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Field orientation="horizontal">
              <Switch id="assignment-late" checked={acceptLate} onCheckedChange={setAcceptLate} />
              <FieldContent>
                <Label htmlFor="assignment-late">Accept late work</Label>
                <FieldDescription>
                  Work handed in after the due date is marked late. When off, students cannot hand
                  in after the due date.
                </FieldDescription>
              </FieldContent>
            </Field>
            <ActionError error={save.error} />
            <div className="flex justify-end">
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save details'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

function ReadOnlyDetails({ assignment }: { assignment: AssignmentDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Details</h2>
        </CardTitle>
        <CardDescription>
          <DueText dueAt={assignment.dueAt} /> · {assignment.maxMarks} marks
          {assignment.subject && ` · ${assignment.subject.name}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="whitespace-pre-line text-foreground">
          {assignment.instructions || 'No instructions.'}
        </p>
      </CardContent>
    </Card>
  );
}

function AttachmentsCard({
  assignment,
  canChange,
}: {
  assignment: AssignmentDetail;
  canChange: boolean;
}) {
  const refresh = useRefreshAssignments();
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const remove = useMutation({
    mutationFn: (fileId: string) =>
      removeAssignmentAttachment(assignment.classId, assignment.id, fileId),
    onSuccess: async () => {
      toast.success('File removed');
      await refresh();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const full = assignment.attachments.length >= ASSIGNMENT_MAX_FILES;

  async function upload(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    const problem = checkAssignmentFile(file);
    if (problem) {
      setError(new ApiError(400, problem));
      return;
    }
    setError(null);
    setProgress(0);
    try {
      await uploadAssignmentAttachment(assignment.classId, assignment.id, file, setProgress)
        .promise;
      toast.success(`“${file.name}” attached`);
      await refresh();
    } catch (e) {
      setError(e);
    } finally {
      setProgress(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>Files</h2>
          </CardTitle>
          <CardDescription>
            Up to {ASSIGNMENT_MAX_FILES} files: {ASSIGNMENT_FILE_TYPES_TEXT}, 25 MB each.
          </CardDescription>
        </div>
        {canChange && (
          <>
            <input
              ref={fileInput}
              id="assignment-attachment"
              type="file"
              className="sr-only"
              accept={ASSIGNMENT_ACCEPT}
              disabled={progress !== null || full}
              onChange={(e) => void upload(e.target.files?.[0])}
              aria-label="Attach a file"
            />
            <Button
              variant="outline"
              disabled={progress !== null || full}
              onClick={() => fileInput.current?.click()}
            >
              <PaperclipIcon aria-hidden /> Attach a file
            </Button>
          </>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {progress !== null && <UploadProgress progress={progress} label="Upload progress" />}
        <ActionError error={error} />
        {assignment.attachments.length === 0 ? (
          <p className="text-sm text-muted-foreground">No files attached.</p>
        ) : (
          <AssignmentFileList
            classId={assignment.classId}
            assignmentId={assignment.id}
            files={assignment.attachments}
            actions={
              canChange
                ? (file) => (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${file.fileName}`}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(file.id)}
                    >
                      <XIcon aria-hidden />
                    </Button>
                  )
                : undefined
            }
          />
        )}
      </CardContent>
    </Card>
  );
}

function SubmissionsCard({ assignment }: { assignment: AssignmentDetail }) {
  const submissions = useQuery({
    queryKey: assignmentKeys.submissions(assignment.classId, assignment.id),
    queryFn: () => fetchSubmissions(assignment.classId, assignment.id),
    enabled: assignment.status === 'PUBLISHED',
  });
  const counts = assignment.counts;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Students’ work</h2>
        </CardTitle>
        {counts && assignment.status === 'PUBLISHED' && (
          <CardDescription data-testid="submission-counts">
            {counts.submitted} of {counts.students} handed in · {counts.toReturn} to return ·{' '}
            {counts.returned} returned
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {assignment.status === 'DRAFT' ? (
          <p className="text-sm text-muted-foreground">
            Publish the assignment to let students hand in work.
          </p>
        ) : submissions.isPending ? (
          <LoadingState label="Loading students’ work…" />
        ) : submissions.isError ? (
          <ErrorState onRetry={() => void submissions.refetch()} />
        ) : submissions.data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No students in this class yet.</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="submission-list">
            {submissions.data.rows.map((row) => (
              <SubmissionListItem key={row.student.id} row={row} assignment={assignment} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function SubmissionListItem({
  row,
  assignment,
}: {
  row: SubmissionRow;
  assignment: AssignmentDetail;
}) {
  const s = row.submission;
  return (
    <li
      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="submission-row"
    >
      <div className="min-w-0 space-y-1">
        <p className="font-medium text-foreground">
          {row.student.name}
          {!row.student.enrolled && (
            <Badge variant="secondary" className="ml-2">
              Left the class
            </Badge>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <TeacherStatusBadge status={s?.status ?? null} />
          {s?.late && s.status !== 'LATE' && <Badge variant="warning">Late</Badge>}
          {s && <span>{dateTime(s.submittedAt)}</span>}
          {s?.marks !== null && s?.marks !== undefined && (
            <span className="font-medium text-foreground">
              {marksText(s.marks, assignment.maxMarks)}
            </span>
          )}
        </div>
      </div>
      {s && (
        <Button asChild variant="outline" size="sm">
          <Link
            href={`${teacherAssignmentHref(assignment.classId, assignment.id)}/submissions/${s.id}`}
          >
            {s.status === 'RETURNED' ? 'View' : 'Review'}
            <span className="sr-only"> work by {row.student.name}</span>
          </Link>
        </Button>
      )}
    </li>
  );
}

// ── Teacher dashboard → Assignments (all classes) ─────────────────────

export function TeacherAssignmentsPage() {
  const assignments = useQuery({
    queryKey: assignmentKeys.teaching,
    queryFn: fetchTeachingAssignments,
  });
  return (
    <>
      <PageHeader
        title="Assignments"
        description="Assignments in all your classes. To create one, open a class and choose the Assignments tab."
      />
      {assignments.isPending ? (
        <LoadingState label="Loading assignments…" />
      ) : assignments.isError ? (
        <ErrorState onRetry={() => void assignments.refetch()} />
      ) : assignments.data.length === 0 ? (
        <EmptyState
          icon={<ClipboardListIcon aria-hidden />}
          title="No assignments yet"
          description="Open one of your classes to create an assignment."
          action={
            <Button asChild>
              <Link href="/teacher/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <AssignmentsByClass assignments={assignments.data} />
      )}
    </>
  );
}

function AssignmentsByClass({ assignments }: { assignments: TeacherAssignment[] }) {
  const groups = new Map<string, { name: string; items: TeacherAssignment[] }>();
  for (const a of assignments) {
    const group = groups.get(a.class.id) ?? { name: a.class.name, items: [] };
    group.items.push(a);
    groups.set(a.class.id, group);
  }
  return (
    <div className="space-y-4" data-testid="assignments-by-class">
      {[...groups.entries()].map(([classId, group]) => (
        <Card key={classId}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>
              <h2>{group.name}</h2>
            </CardTitle>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/teacher/classes/${classId}?tab=assignments`}>Manage in class</Link>
            </Button>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {group.items.map((a) => (
                <AssignmentListItem key={a.id} assignment={a} />
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
