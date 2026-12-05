'use client';

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dhiyora/ui';
import { useQueries, useQuery } from '@tanstack/react-query';
import { UsersIcon } from 'lucide-react';
import Link from 'next/link';
import { classKeys, fetchClassEnrollments, fetchTeachingClasses } from '@/lib/api/classes';
import { shortDate } from './shared';

/** Teacher dashboard → Students: everyone in the teacher's classes, and who is waiting. */
export function TeacherStudentsPage() {
  const classes = useQuery({ queryKey: classKeys.teaching, queryFn: fetchTeachingClasses });
  const active = classes.data?.filter((c) => !c.archived) ?? [];
  const rosters = useQueries({
    queries: active.map((c) => ({
      queryKey: classKeys.enrollments(c.id),
      queryFn: () => fetchClassEnrollments(c.id),
    })),
  });

  const loading = classes.isPending || rosters.some((r) => r.isPending);
  const failed = classes.isError || rosters.some((r) => r.isError);
  const rows = active.flatMap((c, i) =>
    (rosters[i]?.data ?? []).map((e) => ({ enrollment: e, klass: c })),
  );
  const students = rows.filter((r) => r.enrollment.status === 'ACTIVE');
  const waiting = active.filter((c) => c.counts.pendingRequests > 0);

  return (
    <>
      <PageHeader title="Students" description="Students in your classes and requests to join." />
      {loading ? (
        <LoadingState label="Loading students…" />
      ) : failed ? (
        <ErrorState onRetry={() => void classes.refetch()} />
      ) : (
        <>
          {waiting.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Waiting for your approval</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {waiting.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-2"
                    >
                      <span>
                        {c.name}{' '}
                        <Badge variant="info" className="ml-1">
                          {c.counts.pendingRequests} request
                          {c.counts.pendingRequests === 1 ? '' : 's'}
                        </Badge>
                      </span>
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/teacher/classes/${c.id}`}>Review</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
          {students.length === 0 ? (
            <EmptyState
              icon={<UsersIcon aria-hidden />}
              title="No students yet"
              description={
                active.length === 0
                  ? 'Create a class first, then share its code with your students.'
                  : 'Share your class codes with your students. They appear here once they’ve joined.'
              }
              action={
                <Button asChild variant="outline">
                  <Link href="/teacher/classes">Go to my classes</Link>
                </Button>
              }
            />
          ) : (
            <Card>
              <CardContent>
                <Table data-testid="all-students">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Joined</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students.map(({ enrollment, klass }) => (
                      <TableRow key={enrollment.id}>
                        <TableCell className="font-medium">{enrollment.student.name}</TableCell>
                        <TableCell>{enrollment.student.email}</TableCell>
                        <TableCell>
                          <Link
                            href={`/teacher/classes/${klass.id}`}
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            {klass.name}
                          </Link>
                        </TableCell>
                        <TableCell>
                          {enrollment.decidedAt ? shortDate(enrollment.decidedAt) : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </>
  );
}
