'use client';

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  toast,
} from '@dhiyora/ui';
import { joinClassSchema } from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { classKeys, joinClass } from '@/lib/api/classes';
import { ActionError } from './shared';

/** CLS-03: a student enters the class code their teacher shared. */
export function JoinClassCard({ headingLevel = 2 }: { headingLevel?: 2 | 3 }) {
  const queryClient = useQueryClient();
  const form = useForm({
    resolver: zodResolver(joinClassSchema),
    defaultValues: { code: '' },
  });

  const join = useMutation({
    mutationFn: (code: string) => joinClass(code),
    onSuccess: async (enrollment) => {
      form.reset();
      toast.success(
        enrollment.status === 'ACTIVE'
          ? `You joined ${enrollment.class.name}`
          : `Request sent to ${enrollment.class.teacher.name}`,
      );
      await queryClient.invalidateQueries({ queryKey: classKeys.mine });
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
  });

  const onSubmit = form.handleSubmit((values) => join.mutate(values.code));
  const codeError = form.formState.errors.code?.message;
  const Heading = headingLevel === 2 ? 'h2' : 'h3';

  return (
    <Card data-testid="join-class">
      <CardHeader>
        <CardTitle>
          <Heading>Join a class</Heading>
        </CardTitle>
        <CardDescription>Enter the class code your teacher shared with you.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void onSubmit(e)} noValidate>
          <FieldGroup>
            <Field data-invalid={codeError ? true : undefined}>
              <FieldLabel htmlFor="class-code-input">Class code</FieldLabel>
              <Input
                id="class-code-input"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="ABCD-EFGH"
                className="max-w-xs font-mono tracking-widest uppercase"
                aria-invalid={codeError ? true : undefined}
                {...form.register('code')}
              />
              {codeError ? (
                <FieldError>{codeError}</FieldError>
              ) : (
                <FieldDescription>
                  8 letters and digits. Hyphens and spaces are fine.
                </FieldDescription>
              )}
            </Field>
            <div>
              <Button type="submit" disabled={join.isPending}>
                {join.isPending ? 'Joining…' : 'Join class'}
              </Button>
            </div>
            <ActionError error={join.error} />
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
