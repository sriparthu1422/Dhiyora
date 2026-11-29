'use client';

import type { Profile } from '@dhiyora/types';
import { updateProfileSchema } from '@dhiyora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { useCurrentUser } from '@/hooks/use-current-user';
import { fetchProfile, updateProfile } from '@/lib/api/access';
import { ApiError } from '@/lib/api/client';

const input =
  'w-full rounded-lg border border-slate-300 px-3 py-2 focus-visible:outline-2 focus-visible:outline-brand-sky';
const primary =
  'rounded-full bg-brand-indigo px-5 py-2 text-sm font-semibold text-white hover:bg-brand-violet focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-sky disabled:opacity-60';

/** USER-01: edit the display name, and a teacher's title and bio. */
export function ProfileForm() {
  const { signedOut } = useCurrentUser();
  const profile = useQuery({ queryKey: ['me', 'profile'], queryFn: fetchProfile });

  if (signedOut || profile.isPending)
    return <p className="text-slate-600">Loading your profile…</p>;
  if (profile.isError) {
    return (
      <p role="alert" className="rounded-lg bg-brand-lavender px-4 py-3 text-brand-indigo">
        Could not load your profile. Please try again.
      </p>
    );
  }
  return <ProfileEditor profile={profile.data} />;
}

function ProfileEditor({ profile }: { profile: Profile }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(profile.name);
  const [teacher, setTeacher] = useState(
    profile.teacherProfiles.map((t) => ({ ...t, title: t.title ?? '', bio: t.bio ?? '' })),
  );
  const [error, setError] = useState('');

  const save = useMutation({
    mutationFn: async () => {
      // One request per changed teacher profile; the name goes with the first.
      const requests = [
        { name },
        ...teacher.map((t) => ({
          teacherProfile: { schoolId: t.schoolId, title: t.title, bio: t.bio },
        })),
      ];
      for (const body of requests) {
        const parsed = updateProfileSchema.safeParse(body);
        if (!parsed.success)
          throw new Error(parsed.error.issues[0]?.message ?? 'Check your details');
        await updateProfile(parsed.data);
      }
    },
    onSuccess: async () => {
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['me', 'profile'] });
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
    onError: (e) =>
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Could not save'),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <div className="space-y-1">
        <label htmlFor="display-name" className="block text-sm font-medium text-slate-800">
          Display name
        </label>
        <input
          id="display-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          className={input}
        />
        <p className="text-sm text-slate-600">Email: {profile.email}</p>
      </div>

      {teacher.map((t, index) => (
        <fieldset
          key={t.schoolId}
          className="space-y-3 rounded-xl border border-brand-lavender p-4"
        >
          <legend className="px-1 text-sm font-semibold text-brand-indigo">
            Teacher profile — {t.schoolName}
          </legend>
          <div className="space-y-1">
            <label
              htmlFor={`title-${t.schoolId}`}
              className="block text-sm font-medium text-slate-800"
            >
              Title
            </label>
            <input
              id={`title-${t.schoolId}`}
              value={t.title}
              maxLength={100}
              onChange={(e) =>
                setTeacher((all) =>
                  all.map((x, i) => (i === index ? { ...x, title: e.target.value } : x)),
                )
              }
              className={input}
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`bio-${t.schoolId}`}
              className="block text-sm font-medium text-slate-800"
            >
              Bio
            </label>
            <textarea
              id={`bio-${t.schoolId}`}
              value={t.bio}
              maxLength={1000}
              rows={3}
              onChange={(e) =>
                setTeacher((all) =>
                  all.map((x, i) => (i === index ? { ...x, bio: e.target.value } : x)),
                )
              }
              className={input}
            />
          </div>
        </fieldset>
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primary} disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save profile'}
        </button>
        <Link href="/" className="text-sm font-medium text-brand-indigo underline">
          Back
        </Link>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-brand-lavender px-4 py-2 text-sm text-brand-indigo"
        >
          {error}
        </p>
      )}
      {save.isSuccess && !error && (
        <p role="status" className="text-sm text-brand-violet">
          Profile saved.
        </p>
      )}
    </form>
  );
}
