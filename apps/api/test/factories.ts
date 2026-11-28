import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../src/generated/prisma/client.js';

/** Minimal builders for integration tests. Each call creates unique, valid records. */

const unique = (): string => randomUUID().slice(0, 8);

export function createSchool(prisma: PrismaClient, name = 'Test School') {
  return prisma.school.create({ data: { name, code: `school-${unique()}` } });
}

export function createUser(prisma: PrismaClient, name = 'Test User') {
  return prisma.user.create({ data: { name, email: `user-${unique()}@example.test` } });
}

export async function createTeacher(prisma: PrismaClient, schoolId: string) {
  const user = await createUser(prisma, 'Teacher');
  return prisma.teacherProfile.create({ data: { userId: user.id, schoolId } });
}

export async function createStudent(prisma: PrismaClient, schoolId: string) {
  const user = await createUser(prisma, 'Student');
  return prisma.studentProfile.create({ data: { userId: user.id, schoolId } });
}

export function createClass(prisma: PrismaClient, schoolId: string, teacherId: string) {
  return prisma.class.create({
    data: { schoolId, teacherId, name: 'Mathematics 10A', classCode: `CODE-${unique()}` },
  });
}

/** A school with one teacher, one student and one class taught by that teacher. */
export async function createSchoolWithClass(prisma: PrismaClient, name = 'Test School') {
  const school = await createSchool(prisma, name);
  const teacher = await createTeacher(prisma, school.id);
  const student = await createStudent(prisma, school.id);
  const klass = await createClass(prisma, school.id, teacher.id);
  return { school, teacher, student, klass };
}
