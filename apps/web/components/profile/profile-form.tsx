'use client';

import type { Profile } from '@dhiyora/types';
import {
  Alert,
  AlertDescription,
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
  FieldLegend,
  FieldSet,
  Input,
  LoadingState,
  Textarea,
  toast,
} from '@dhiyora/ui';
import { profileFormSchema } from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { useCurrentUser } from '@/hooks/use-current-user';
import { fetchProfile, updateProfile } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';

/** USER-01: edit the display name, and a teacher's title and bio. */
export function ProfileForm() {
  const { signedOut } = useCurrentUser();
  const profile = useQuery({ queryKey: ['me', 'profile'], queryFn: fetchProfile });

  if (signedOut || profile.isPending) return <LoadingState label="Loading your profile…" />;
  if (profile.isError) return <ErrorState onRetry={() => void profile.refetch()} />;
  return <ProfileEditor profile={profile.data} />;
}

function ProfileEditor({ profile }: { profile: Profile }) {
  const queryClient = useQueryClient();
  const form = useForm({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      name: profile.name,
      teacherProfiles: profile.teacherProfiles.map((t) => ({
        schoolId: t.schoolId,
        schoolName: t.schoolName,
        title: t.title ?? '',
        bio: t.bio ?? '',
      })),
    },
  });

  const save = useMutation({
    mutationFn: async (values: ReturnType<typeof profileFormSchema.parse>) => {
      // The name goes in the first request; each teacher profile is updated separately.
      await updateProfile({ name: values.name });
      for (const t of values.teacherProfiles) {
        await updateProfile({
          teacherProfile: { schoolId: t.schoolId, title: t.title || null, bio: t.bio || null },
        });
      }
    },
    onSuccess: async () => {
      toast.success('Profile saved');
      await queryClient.invalidateQueries({ queryKey: ['me', 'profile'] });
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
  });

  const onSubmit = form.handleSubmit((values) => save.mutate(values));
  const errors = form.formState.errors;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your details</h2>
        </CardTitle>
        <CardDescription>Signed in as {profile.email}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void onSubmit(e)} noValidate>
          <FieldGroup>
            <Field data-invalid={errors.name ? true : undefined}>
              <FieldLabel htmlFor="display-name">Display name</FieldLabel>
              <Input
                id="display-name"
                maxLength={200}
                aria-invalid={errors.name ? true : undefined}
                {...form.register('name')}
              />
              {errors.name && <FieldError>{errors.name.message}</FieldError>}
            </Field>

            {profile.teacherProfiles.map((t, index) => (
              <FieldSet key={t.schoolId} className="rounded-xl border border-border p-4">
                <FieldLegend>Teacher profile — {t.schoolName}</FieldLegend>
                <Field data-invalid={errors.teacherProfiles?.[index]?.title ? true : undefined}>
                  <FieldLabel htmlFor={`title-${t.schoolId}`}>Title</FieldLabel>
                  <Input
                    id={`title-${t.schoolId}`}
                    maxLength={100}
                    {...form.register(`teacherProfiles.${index}.title`)}
                  />
                  <FieldDescription>For example, “Head of Science”.</FieldDescription>
                  {errors.teacherProfiles?.[index]?.title && (
                    <FieldError>{errors.teacherProfiles[index]?.title?.message}</FieldError>
                  )}
                </Field>
                <Field data-invalid={errors.teacherProfiles?.[index]?.bio ? true : undefined}>
                  <FieldLabel htmlFor={`bio-${t.schoolId}`}>Bio</FieldLabel>
                  <Textarea
                    id={`bio-${t.schoolId}`}
                    rows={3}
                    maxLength={1000}
                    {...form.register(`teacherProfiles.${index}.bio`)}
                  />
                  {errors.teacherProfiles?.[index]?.bio && (
                    <FieldError>{errors.teacherProfiles[index]?.bio?.message}</FieldError>
                  )}
                </Field>
              </FieldSet>
            ))}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save profile'}
              </Button>
              <Button variant="ghost" asChild>
                <Link href="/">Back to dashboard</Link>
              </Button>
            </div>
            {save.isError && (
              <Alert variant="destructive">
                <AlertDescription>
                  {save.error instanceof ApiError
                    ? save.error.message
                    : 'Could not save your profile.'}
                </AlertDescription>
              </Alert>
            )}
            {save.isSuccess && (
              <p role="status" className="text-sm text-success">
                Profile saved.
              </p>
            )}
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
