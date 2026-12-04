'use client';

import type { SchoolSummary } from '@dhiyora/types';
import {
  Field,
  FieldLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@dhiyora/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchAdminSchools } from '@/lib/api/classes';

const STORAGE_KEY = 'dhiyora.admin.school';

export const adminSchoolsKey = ['schools', 'admin'] as const;

/**
 * The schools the user administers, and the one being managed (remembered for this browser tab).
 * The API checks the user's role in the chosen school on every request.
 */
export function useAdminSchool() {
  const schools = useQuery({ queryKey: adminSchoolsKey, queryFn: fetchAdminSchools });
  // These pages render only in the browser: the dashboard shell waits for the signed-in user.
  const [chosen, setChosen] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : window.sessionStorage.getItem(STORAGE_KEY),
  );

  const list = schools.data ?? [];
  const school: SchoolSummary | undefined = list.find((s) => s.id === chosen) ?? list[0];

  function choose(schoolId: string) {
    window.sessionStorage.setItem(STORAGE_KEY, schoolId);
    setChosen(schoolId);
  }

  return { schools, list, school, choose };
}

/** Shown only when the user administers more than one school. */
export function SchoolPicker({
  list,
  school,
  choose,
}: {
  list: SchoolSummary[];
  school: SchoolSummary | undefined;
  choose: (schoolId: string) => void;
}) {
  if (list.length < 2 || !school) return null;
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor="admin-school">School</FieldLabel>
      <Select value={school.id} onValueChange={choose}>
        <SelectTrigger id="admin-school" className="w-full" data-testid="school-picker">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {list.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
