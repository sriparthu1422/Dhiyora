'use client';

import type { ClassResultsResponse, MyResult, ResultItem } from '@dhiyora/types';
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
  FieldLabel,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dhiyora/ui';
import { useQuery } from '@tanstack/react-query';
import { BarChart3Icon, DownloadIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { classKeys, fetchTeachingClasses } from '@/lib/api/classes';
import { classResultsExportUrl } from '@/lib/api/admin';
import { fetchClassResults, fetchMyResults, resultKeys } from '@/lib/api/results';
import { dateTime, marksText } from '../assignments/shared';

const KIND_LABEL = { assignment: 'Assignment', quiz: 'Quiz' } as const;

function KindBadge({ kind }: { kind: ResultItem['kind'] }) {
  return <Badge variant={kind === 'quiz' ? 'highlight' : 'info'}>{KIND_LABEL[kind]}</Badge>;
}

// ── Student ────────────────────────────────────────────────────────────

/** Student dashboard → Results: returned assignment marks and best quiz scores (S9-6). */
export function StudentResultsPage() {
  const results = useQuery({ queryKey: resultKeys.mine, queryFn: fetchMyResults });
  return (
    <>
      <PageHeader
        title="Results"
        description="Marks for returned assignments and your best quiz scores."
      />
      {results.isPending ? (
        <LoadingState label="Loading results…" />
      ) : results.isError ? (
        <ErrorState onRetry={() => void results.refetch()} />
      ) : results.data.classes.every((c) => c.results.length === 0) ? (
        <EmptyState
          icon={<BarChart3Icon aria-hidden />}
          title="No results yet"
          description="Your marks appear here when teachers return your work or you finish a quiz."
          action={
            <Button asChild variant="outline">
              <Link href="/student/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-4" data-testid="my-results">
          {results.data.classes
            .filter((c) => c.results.length > 0)
            .map((c) => (
              <Card key={c.class.id} data-testid="class-results">
                <CardHeader>
                  <CardTitle>
                    <h2>{c.class.name}</h2>
                  </CardTitle>
                  <CardDescription>{summary(c.results)}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Work</TableHead>
                        <TableHead>Marked</TableHead>
                        <TableHead className="text-right">Marks</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {c.results.map((r) => (
                        <TableRow key={r.id} data-testid="result">
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-2">
                              <KindBadge kind={r.kind} />
                              <span className="font-medium text-foreground">{r.title}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {r.publishedAt ? dateTime(r.publishedAt) : '—'}
                          </TableCell>
                          <TableCell className="text-right font-medium" data-testid="result-marks">
                            {marksText(r.marks, r.maxMarks)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            ))}
        </div>
      )}
    </>
  );
}

/** "3 results · 85% overall" */
function summary(results: MyResult[]): string {
  const marks = results.reduce((sum, r) => sum + r.marks, 0);
  const max = results.reduce((sum, r) => sum + r.maxMarks, 0);
  const percent = max > 0 ? Math.round((marks / max) * 100) : 0;
  return `${results.length} result${results.length === 1 ? '' : 's'} · ${percent}% overall`;
}

// ── Teacher ────────────────────────────────────────────────────────────

/** Teacher dashboard → Results: one class at a time, students against assignments and quizzes. */
export function TeacherResultsPage() {
  const classes = useQuery({ queryKey: classKeys.teaching, queryFn: fetchTeachingClasses });
  const [chosen, setChosen] = useState<string | null>(null);
  const classId = chosen ?? classes.data?.[0]?.id ?? null;
  return (
    <>
      <PageHeader
        title="Results"
        description="Returned assignment marks and best quiz scores, by class."
      />
      {classes.isPending ? (
        <LoadingState label="Loading your classes…" />
      ) : classes.isError ? (
        <ErrorState onRetry={() => void classes.refetch()} />
      ) : classes.data.length === 0 || !classId ? (
        <EmptyState
          icon={<BarChart3Icon aria-hidden />}
          title="No classes yet"
          description="Create a class to see your students’ results here."
          action={
            <Button asChild variant="outline">
              <Link href="/teacher/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <>
          <Field className="max-w-sm">
            <FieldLabel htmlFor="results-class">Class</FieldLabel>
            <Select value={classId} onValueChange={setChosen}>
              <SelectTrigger id="results-class" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {classes.data.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                    {c.archived ? ' (archived)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <ClassResultsTable classId={classId} />
        </>
      )}
    </>
  );
}

export function ClassResultsTable({ classId }: { classId: string }) {
  const results = useQuery({
    queryKey: resultKeys.forClass(classId),
    queryFn: () => fetchClassResults(classId),
  });
  if (results.isPending) return <LoadingState label="Loading results…" />;
  if (results.isError) return <ErrorState onRetry={() => void results.refetch()} />;
  const data: ClassResultsResponse = results.data;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>{data.class.name}</h2>
          </CardTitle>
          <CardDescription>
            {data.items.length} published assignment{data.items.length === 1 ? '' : 's'} and quiz
            {data.items.length === 1 ? '' : 'zes'} · “—” means no result yet. Assignments count once
            returned; for quizzes the best attempt counts.
          </CardDescription>
        </div>
        {data.items.length > 0 && data.rows.length > 0 && (
          <Button asChild variant="outline">
            <a href={classResultsExportUrl(classId)} download>
              <DownloadIcon aria-hidden /> Download CSV
            </a>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {data.items.length === 0 || data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {data.rows.length === 0
              ? 'No students in this class yet.'
              : 'Publish an assignment or a quiz to see results here.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="class-results-table">
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-40">Student</TableHead>
                  {data.items.map((item) => (
                    <TableHead key={item.id} className="min-w-32 text-right align-bottom">
                      <div className="flex flex-col items-end gap-1 py-1 whitespace-normal">
                        <KindBadge kind={item.kind} />
                        <span className="font-medium text-foreground">{item.title}</span>
                        <span className="text-xs font-normal">out of {item.maxMarks}</span>
                      </div>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => (
                  <TableRow key={row.student.id} data-testid="results-row">
                    <TableCell>
                      <div className="font-medium text-foreground">{row.student.name}</div>
                      {!row.student.enrolled && (
                        <Badge variant="secondary" className="mt-1">
                          Left the class
                        </Badge>
                      )}
                    </TableCell>
                    {data.items.map((item) => (
                      <TableCell key={item.id} className="text-right">
                        {row.marks[item.id] ?? '—'}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
