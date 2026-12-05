'use client';

import type { SubmissionDetail } from '@dhiyora/types';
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
import { gradeFormSchema } from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import {
  assignmentKeys,
  fetchAssignment,
  fetchSubmission,
  gradeSubmission,
} from '@/lib/api/assignments';
import { ApiError } from '@/lib/api/client';
import { ActionError } from '../classes/shared';
import { AssignmentFileList, dateTime, marksText, TeacherStatusBadge } from './shared';
import { teacherAssignmentHref } from './teacher-assignments';

type GradeValues = { marks: string; feedback: string };

/** Teacher → an assignment → one student's work: read it, give marks and feedback, return it. */
export function TeacherSubmissionPage({
  classId,
  assignmentId,
  submissionId,
}: {
  classId: string;
  assignmentId: string;
  submissionId: string;
}) {
  const assignment = useQuery({
    queryKey: assignmentKeys.detail(classId, assignmentId),
    queryFn: () => fetchAssignment(classId, assignmentId),
  });
  const submission = useQuery({
    queryKey: assignmentKeys.submission(classId, assignmentId, submissionId),
    queryFn: () => fetchSubmission(classId, assignmentId, submissionId),
  });
  const back = (
    <Button asChild variant="ghost" size="sm" className="w-fit">
      <Link href={teacherAssignmentHref(classId, assignmentId)}>
        <ArrowLeftIcon aria-hidden /> Back to the assignment
      </Link>
    </Button>
  );
  if (assignment.isPending || submission.isPending) {
    return <LoadingState label="Loading the work…" />;
  }
  if (assignment.isError || submission.isError) {
    const error = assignment.error ?? submission.error;
    return (
      <>
        {back}
        {error instanceof ApiError && error.status === 404 ? (
          <ErrorState title="Work not found" />
        ) : (
          <ErrorState
            onRetry={() => {
              void assignment.refetch();
              void submission.refetch();
            }}
          />
        )}
      </>
    );
  }
  const work = submission.data;
  const a = assignment.data;
  const canGrade = a.viewerRole === 'teach' && !a.class.archived;
  return (
    <>
      {back}
      <PageHeader
        title={work.student.name}
        description={
          <>
            {a.title} · {a.class.name}
          </>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Handed-in work</h2>
          </CardTitle>
          <CardDescription className="flex flex-wrap items-center gap-2">
            <TeacherStatusBadge status={work.status} />
            {work.late && work.status !== 'LATE' && <Badge variant="warning">Late</Badge>}
            <span>Handed in {dateTime(work.submittedAt)}</span>
            {!work.student.enrolled && <Badge variant="secondary">Left the class</Badge>}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {work.textAnswer ? (
            <p
              className="rounded-lg border border-border bg-muted/40 p-3 whitespace-pre-line text-foreground"
              data-testid="text-answer"
            >
              {work.textAnswer}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">No written answer.</p>
          )}
          {work.files.length > 0 && (
            <AssignmentFileList
              classId={classId}
              assignmentId={assignmentId}
              files={work.files}
              testId="submission-files"
            />
          )}
        </CardContent>
      </Card>
      {canGrade ? (
        <GradeForm
          key={work.id + work.status}
          classId={classId}
          assignmentId={assignmentId}
          maxMarks={a.maxMarks}
          work={work}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Grade</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-foreground">
              {work.marks === null ? 'Not graded yet.' : marksText(work.marks, a.maxMarks)}
            </p>
            {work.feedback && (
              <p className="mt-2 whitespace-pre-line text-muted-foreground">{work.feedback}</p>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}

function GradeForm({
  classId,
  assignmentId,
  maxMarks,
  work,
}: {
  classId: string;
  assignmentId: string;
  maxMarks: number;
  work: SubmissionDetail;
}) {
  const queryClient = useQueryClient();
  const returned = work.status === 'RETURNED';
  const form = useForm<GradeValues>({
    resolver: zodResolver(gradeFormSchema),
    defaultValues: {
      marks: work.marks === null ? '' : String(work.marks),
      feedback: work.feedback ?? '',
    },
  });
  const save = useMutation({
    mutationFn: ({ values, returnToStudent }: { values: GradeValues; returnToStudent: boolean }) =>
      gradeSubmission(classId, assignmentId, work.id, {
        marks: values.marks === '' ? null : Number(values.marks),
        feedback: values.feedback.trim() || null,
        returnToStudent,
      }),
    onSuccess: async (updated) => {
      toast.success(
        updated.status === 'RETURNED'
          ? `Returned to ${updated.student.name}`
          : 'Saved. The student does not see it until you return the work.',
      );
      queryClient.setQueryData(assignmentKeys.submission(classId, assignmentId, work.id), updated);
      await queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
    },
  });

  function submit(returnToStudent: boolean) {
    return form.handleSubmit((values) => {
      if (values.marks !== '' && Number(values.marks) > maxMarks) {
        form.setError('marks', { message: `Marks can be at most ${maxMarks}` });
        return;
      }
      if (returnToStudent && values.marks === '') {
        form.setError('marks', { message: 'Enter marks before returning the work' });
        return;
      }
      if (!returnToStudent && values.marks === '' && !values.feedback.trim()) {
        form.setError('marks', { message: 'Enter marks or feedback' });
        return;
      }
      save.mutate({ values, returnToStudent });
    });
  }

  const errors = form.formState.errors;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Grade</h2>
        </CardTitle>
        <CardDescription>
          {returned
            ? 'This work has been returned. Changes are shown to the student when you return it again.'
            : 'Saved marks and feedback stay private until you return the work.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={(e) => void submit(true)(e)} data-testid="grade-form">
          <FieldGroup>
            <Field data-invalid={errors.marks ? true : undefined}>
              <FieldLabel htmlFor="grade-marks">Marks (out of {maxMarks})</FieldLabel>
              <Input
                id="grade-marks"
                inputMode="decimal"
                className="w-32"
                aria-invalid={errors.marks ? true : undefined}
                {...form.register('marks')}
              />
              {errors.marks ? (
                <FieldError>{errors.marks.message}</FieldError>
              ) : (
                <FieldDescription>Up to 2 decimal places.</FieldDescription>
              )}
            </Field>
            <Field data-invalid={errors.feedback ? true : undefined}>
              <FieldLabel htmlFor="grade-feedback">Feedback (optional)</FieldLabel>
              <Textarea
                id="grade-feedback"
                rows={5}
                maxLength={5000}
                {...form.register('feedback')}
              />
              {errors.feedback && <FieldError>{errors.feedback.message}</FieldError>}
            </Field>
            {returned && work.returnedAt && (
              <Alert>
                <AlertDescription>Returned {dateTime(work.returnedAt)}.</AlertDescription>
              </Alert>
            )}
            <ActionError error={save.error} />
            <div className="flex flex-wrap justify-end gap-2">
              {!returned && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={save.isPending}
                  onClick={() => void submit(false)()}
                >
                  Save
                </Button>
              )}
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : returned ? 'Update and return' : 'Save and return'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
