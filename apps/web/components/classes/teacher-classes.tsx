'use client';

import type { ClassSummary } from '@dhiyora/types';
import {
  Badge,
  Button,
  Card,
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
import { createClassSchema } from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenIcon, PlusIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useCurrentUser } from '@/hooks/use-current-user';
import { fetchMyAccess } from '@/lib/api/access';
import { classKeys, createClass, fetchTeachingClasses } from '@/lib/api/classes';
import { ActionError } from './shared';

/** Teacher dashboard → My classes (CLS-01). */
export function TeacherClassesPage() {
  const classes = useQuery({ queryKey: classKeys.teaching, queryFn: fetchTeachingClasses });
  const active = classes.data?.filter((c) => !c.archived) ?? [];
  const archived = classes.data?.filter((c) => c.archived) ?? [];

  return (
    <>
      <PageHeader
        title="My classes"
        description="Create classes, share their codes and manage your students."
        actions={<CreateClassButton />}
      />
      {classes.isPending ? (
        <LoadingState label="Loading your classes…" />
      ) : classes.isError ? (
        <ErrorState onRetry={() => void classes.refetch()} />
      ) : active.length === 0 && archived.length === 0 ? (
        <EmptyState
          icon={<BookOpenIcon aria-hidden />}
          title="No classes yet"
          description="Create your first class to get a class code for your students."
          action={<CreateClassButton />}
        />
      ) : (
        <>
          <ClassGrid classes={active} />
          {archived.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Archived</h2>
              <ClassGrid classes={archived} />
            </section>
          )}
        </>
      )}
    </>
  );
}

function ClassGrid({ classes }: { classes: ClassSummary[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="class-list">
      {classes.map((c) => (
        <li key={c.id}>
          <Link
            href={`/teacher/classes/${c.id}`}
            className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Card className="h-full transition-colors hover:bg-muted">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle>
                    <h3>{c.name}</h3>
                  </CardTitle>
                  {c.archived ? (
                    <Badge variant="secondary">Archived</Badge>
                  ) : c.counts.pendingRequests > 0 ? (
                    <Badge variant="info">
                      {c.counts.pendingRequests} request{c.counts.pendingRequests === 1 ? '' : 's'}
                    </Badge>
                  ) : null}
                </div>
                <CardDescription>
                  {c.counts.students} student{c.counts.students === 1 ? '' : 's'} ·{' '}
                  {c.counts.subjects} subject{c.counts.subjects === 1 ? '' : 's'} · {c.school.name}
                </CardDescription>
              </CardHeader>
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Opens the "Create class" dialog. The school is chosen only when the teacher has several. */
function CreateClassButton() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: user } = useCurrentUser();
  const access = useQuery({ queryKey: ['me', 'access'], queryFn: fetchMyAccess });
  const [open, setOpen] = useState(false);

  const schools = (access.data ?? [])
    .filter((m) => m.schoolId && m.roles.includes('TEACHER'))
    .map((m) => ({ id: m.schoolId as string, name: m.schoolName ?? 'School' }));
  const fallbackSchool =
    user?.roles.find((r) => r.role === 'TEACHER' && r.schoolId)?.schoolId ?? '';

  const form = useForm({
    resolver: zodResolver(createClassSchema),
    defaultValues: { name: '', description: '', joinRequiresApproval: true },
  });
  const [schoolId, setSchoolId] = useState('');
  const selectedSchool = schoolId || schools[0]?.id || fallbackSchool;
  /** S11-5: the school's default for "approve students before they join". */
  const approvalDefault = (id: string) =>
    access.data?.find((m) => m.schoolId === id)?.defaultJoinRequiresApproval ?? true;

  const create = useMutation({
    mutationFn: (values: {
      name: string;
      description?: string | null;
      joinRequiresApproval?: boolean;
    }) => createClass(selectedSchool, values),
    onSuccess: async (klass) => {
      toast.success(`Class “${klass.name}” created`);
      setOpen(false);
      form.reset();
      await queryClient.invalidateQueries({ queryKey: classKeys.teaching });
      router.push(`/teacher/classes/${klass.id}`);
    },
  });

  const onSubmit = form.handleSubmit((values) => create.mutate(values));
  const errors = form.formState.errors;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          form.reset({
            name: '',
            description: '',
            joinRequiresApproval: approvalDefault(selectedSchool),
          });
        }
        if (!next) create.reset();
      }}
      trigger={
        <Button>
          <PlusIcon aria-hidden /> Create class
        </Button>
      }
      title="Create a class"
      description="Students join with the class code you’ll get after creating it."
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate id="create-class-form">
        <FieldGroup>
          {schools.length > 1 && (
            <Field>
              <FieldLabel htmlFor="class-school">School</FieldLabel>
              <Select
                value={selectedSchool}
                onValueChange={(id) => {
                  setSchoolId(id);
                  form.setValue('joinRequiresApproval', approvalDefault(id));
                }}
              >
                <SelectTrigger id="class-school" className="w-full">
                  <SelectValue placeholder="Choose a school" />
                </SelectTrigger>
                <SelectContent>
                  {schools.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field data-invalid={errors.name ? true : undefined}>
            <FieldLabel htmlFor="class-name">Class name</FieldLabel>
            <Input
              id="class-name"
              placeholder="e.g. Mathematics 10A"
              aria-invalid={errors.name ? true : undefined}
              {...form.register('name')}
            />
            {errors.name && <FieldError>{errors.name.message}</FieldError>}
          </Field>
          <Field data-invalid={errors.description ? true : undefined}>
            <FieldLabel htmlFor="class-description">Description (optional)</FieldLabel>
            <Textarea
              id="class-description"
              rows={3}
              maxLength={1000}
              {...form.register('description')}
            />
            {errors.description && <FieldError>{errors.description.message}</FieldError>}
          </Field>
          <Controller
            control={form.control}
            name="joinRequiresApproval"
            render={({ field }) => (
              <Field orientation="horizontal">
                <Switch
                  id="class-approval"
                  checked={field.value ?? true}
                  onCheckedChange={field.onChange}
                />
                <FieldContent>
                  <Label htmlFor="class-approval">Approve students before they join</Label>
                  <FieldDescription>
                    Recommended. Students new to your school always need approval.
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          />
          <ActionError error={create.error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending || !selectedSchool}>
              {create.isPending ? 'Creating…' : 'Create class'}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </Modal>
  );
}
