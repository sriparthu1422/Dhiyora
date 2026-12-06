import type {
  MuteParticipantRequest,
  RaiseHandRequest,
  ScheduleLiveSessionRequest,
  SendClassroomMessageRequest,
  UpdateClassroomChatRequest,
  UpdateLiveSessionRequest,
  UpdateStudentAccessRequest,
  UpdateWhiteboardRequest,
} from '@dhiyora/types';
import { z } from 'zod';
import { assignmentTitleSchema } from './assignments.js';

/** Live class limits approved with the Sprint 13 plan (S13-D3). */
export const LIVE_MIN_DURATION_MINUTES = 5;
export const LIVE_MAX_DURATION_MINUTES = 240;
export const LIVE_DESCRIPTION_MAX_LENGTH = 2000;

export const liveTitleSchema = assignmentTitleSchema;

const descriptionSchema = z
  .string()
  .trim()
  .max(LIVE_DESCRIPTION_MAX_LENGTH, `Use at most ${LIVE_DESCRIPTION_MAX_LENGTH} characters`)
  .nullable()
  .optional();

const startSchema = z.iso.datetime({ offset: true, message: 'Enter a valid date and time' });

const durationSchema = z
  .number({ message: 'Enter the length in minutes' })
  .int('Use whole minutes')
  .min(LIVE_MIN_DURATION_MINUTES, `Use at least ${LIVE_MIN_DURATION_MINUTES} minutes`)
  .max(LIVE_MAX_DURATION_MINUTES, `A live class can last at most 4 hours`);

/** POST /api/classes/:classId/live-sessions. "Not in the past" is checked by the server. */
export const scheduleLiveSessionSchema = z.object({
  title: liveTitleSchema,
  description: descriptionSchema,
  scheduledStartAt: startSchema,
  durationMinutes: durationSchema,
}) satisfies z.ZodType<ScheduleLiveSessionRequest, unknown>;

/** PATCH /api/live-sessions/:id */
export const updateLiveSessionSchema = z
  .object({
    title: liveTitleSchema.optional(),
    description: descriptionSchema,
    scheduledStartAt: startSchema.optional(),
    durationMinutes: durationSchema.optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'Nothing to update',
  }) satisfies z.ZodType<UpdateLiveSessionRequest, unknown>;

/** The schedule form in the web app. `startsAt` is a datetime-local value; length is typed text. */
export const liveFormSchema = z.object({
  title: liveTitleSchema,
  description: z
    .string()
    .trim()
    .max(LIVE_DESCRIPTION_MAX_LENGTH, `Use at most ${LIVE_DESCRIPTION_MAX_LENGTH} characters`),
  startsAt: z.string().min(1, 'Choose the date and time'),
  durationMinutes: z
    .string()
    .trim()
    .refine(
      (v) =>
        Number.isInteger(Number(v)) &&
        v !== '' &&
        Number(v) >= LIVE_MIN_DURATION_MINUTES &&
        Number(v) <= LIVE_MAX_DURATION_MINUTES,
      `Enter a length from ${LIVE_MIN_DURATION_MINUTES} to ${LIVE_MAX_DURATION_MINUTES} minutes`,
    ),
});

export type LiveFormValues = z.infer<typeof liveFormSchema>;

// ── Classroom chat (Sprint 15, ADR 0018, D3) ────────────────────────────

export const CHAT_MESSAGE_MAX_LENGTH = 1000;

/** Plain text, 1–1,000 characters after trimming. Control characters other than new lines are removed. */
export const chatMessageBodySchema = z
  .string({ message: 'Write a message' })
  // eslint-disable-next-line no-control-regex
  .transform((value) => value.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim())
  .pipe(
    z
      .string()
      .min(1, 'Write a message')
      .max(CHAT_MESSAGE_MAX_LENGTH, `Use at most ${CHAT_MESSAGE_MAX_LENGTH} characters`),
  );

/** POST /api/live-sessions/:id/messages */
export const sendClassroomMessageSchema = z.object({
  body: chatMessageBodySchema,
}) satisfies z.ZodType<SendClassroomMessageRequest, unknown>;

/** PATCH /api/live-sessions/:id/chat */
export const updateClassroomChatSchema = z
  .object({ studentChatEnabled: z.boolean({ message: 'Choose on or off' }) })
  .strict() satisfies z.ZodType<UpdateClassroomChatRequest, unknown>;

// ── Classroom controls (Sprint 16, ADR 0019) ────────────────────────────

const onOff = z.boolean({ message: 'Choose on or off' });

/** PUT /api/live-sessions/:id/hand */
export const raiseHandSchema = z.object({ raised: onOff }).strict() satisfies z.ZodType<
  RaiseHandRequest,
  unknown
>;

/** POST /api/live-sessions/:id/participants/:userId/mute */
export const muteParticipantSchema = z
  .object({ source: z.enum(['microphone', 'camera'], { message: 'Choose microphone or camera' }) })
  .strict() satisfies z.ZodType<MuteParticipantRequest, unknown>;

/** PATCH /api/live-sessions/:id/participants/:userId — at least one setting. */
export const updateStudentAccessSchema = z
  .object({
    microphoneAllowed: onOff.optional(),
    cameraAllowed: onOff.optional(),
    screenShareAllowed: onOff.optional(),
    chatAllowed: onOff.optional(),
    whiteboardAllowed: onOff.optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'Nothing to update',
  }) satisfies z.ZodType<UpdateStudentAccessRequest, unknown>;

// ── Whiteboard (Sprint 17, ADR 0020) ────────────────────────────────────

/** PATCH /api/live-sessions/:id/whiteboard */
export const updateWhiteboardSchema = z
  .object({ studentsCanDraw: onOff })
  .strict() satisfies z.ZodType<UpdateWhiteboardRequest, unknown>;

/** One change sent to the API: at most 256 KB (S17 plan). */
export const WHITEBOARD_MAX_UPDATE_BYTES = 256 * 1024;
/** A whole board (saved state plus changes not yet folded in): at most 10 MB. */
export const WHITEBOARD_MAX_BOARD_BYTES = 10 * 1024 * 1024;
/** Images on the board (D7): PNG, JPEG or WebP, up to 5 MB. */
export const WHITEBOARD_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const WHITEBOARD_IMAGE_TYPES = [
  { extensions: ['png'], mimeType: 'image/png' },
  { extensions: ['jpg', 'jpeg'], mimeType: 'image/jpeg' },
  { extensions: ['webp'], mimeType: 'image/webp' },
] as const;
export const WHITEBOARD_IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp';
export const WHITEBOARD_IMAGE_NOT_ALLOWED = 'Use a PNG, JPEG or WebP image.';
export const WHITEBOARD_IMAGE_TOO_LARGE = 'An image for the whiteboard can be at most 5 MB.';

/** Checks an image before it is uploaded (the server checks again, including its content). */
export function checkWhiteboardImage(file: { name: string; size: number }): string | null {
  const dot = file.name.lastIndexOf('.');
  const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : '';
  if (!WHITEBOARD_IMAGE_TYPES.some((t) => (t.extensions as readonly string[]).includes(ext))) {
    return WHITEBOARD_IMAGE_NOT_ALLOWED;
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > WHITEBOARD_IMAGE_MAX_BYTES) return WHITEBOARD_IMAGE_TOO_LARGE;
  return null;
}
