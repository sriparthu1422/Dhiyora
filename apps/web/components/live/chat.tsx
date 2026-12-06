'use client';

import type { ClassroomMessagesResponse, ClassroomMessageView } from '@dhiyora/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  ErrorState,
  Label,
  LoadingState,
  Switch,
  Textarea,
  toast,
} from '@dhiyora/ui';
import { CHAT_MESSAGE_MAX_LENGTH, chatMessageBodySchema } from '@dhiyora/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareIcon, SendIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  fetchClassroomMessages,
  liveKeys,
  removeClassroomMessage,
  sendClassroomMessage,
  setStudentChat,
} from '@/lib/api/live';
import { chatClosedReason, mergeMessages } from '@/lib/live-chat';
import { errorText } from '../classes/shared';

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/**
 * The classroom chat (Sprint 15, ADR 0018). Reads the saved history from the API; new messages,
 * removals and the teacher's on/off switch arrive through the room (the classroom page applies
 * them to the same query). Text is always shown as text: links are not clickable (D3).
 */
export function ChatPanel({
  sessionId,
  live,
  onNewMessages,
  className,
}: {
  sessionId: string;
  /** False after the class: the history can be read but not added to. */
  live: boolean;
  /** Called with the number of messages that arrived since the last call (for the unread count). */
  onNewMessages?: (count: number) => void;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const key = liveKeys.chat(sessionId);
  const chat = useQuery({ queryKey: key, queryFn: () => fetchClassroomMessages(sessionId) });
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  const seen = useRef<number | null>(null);
  const inputId = useId();

  const update = (fn: (data: ClassroomMessagesResponse) => ClassroomMessagesResponse) =>
    queryClient.setQueryData<ClassroomMessagesResponse>(key, (data) => (data ? fn(data) : data));

  const send = useMutation({
    mutationFn: (body: string) => sendClassroomMessage(sessionId, body),
    onSuccess: (message) => {
      setDraft('');
      update((data) => ({ ...data, messages: mergeMessages(data.messages, [message]) }));
    },
    onError: (error) => {
      toast.error(errorText(error));
      void chat.refetch(); // e.g. the teacher just turned chat off
    },
  });
  const remove = useMutation({
    mutationFn: (message: ClassroomMessageView) => removeClassroomMessage(sessionId, message.id),
    onSuccess: (_void, message) =>
      update((data) => ({
        ...data,
        messages: data.messages.map((m) =>
          m.id === message.id ? { ...m, body: null, removed: true } : m,
        ),
      })),
    onError: (error) => toast.error(errorText(error)),
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => setStudentChat(sessionId, enabled),
    onSuccess: ({ studentChatEnabled }) => {
      update((data) => ({ ...data, studentChatEnabled }));
      toast.success(
        studentChatEnabled ? 'Students can write in the chat again.' : 'Chat is off for students.',
      );
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const messages = chat.data?.messages;
  const count = messages?.length ?? 0;
  // Keep the newest message in view, unless the reader scrolled up to read older ones.
  useEffect(() => {
    const list = listRef.current;
    if (list && list.scrollHeight - list.scrollTop - list.clientHeight < 120) {
      list.scrollTop = list.scrollHeight;
    }
    if (seen.current !== null && count > seen.current) onNewMessages?.(count - seen.current);
    if (chat.data) seen.current = count;
  }, [count, chat.data, onNewMessages]);

  const submit = () => {
    const parsed = chatMessageBodySchema.safeParse(draft);
    if (!parsed.success || send.isPending) return;
    send.mutate(parsed.data);
  };

  const closed = chat.data ? chatClosedReason(chat.data, live) : null;
  const left = CHAT_MESSAGE_MAX_LENGTH - draft.length;
  return (
    <Card className={cn('flex flex-col', className)} data-testid="chat-panel">
      <CardHeader className="space-y-2">
        <CardTitle>
          <h2 className="inline-flex items-center gap-2">
            <MessageSquareIcon aria-hidden className="size-4" /> Chat
          </h2>
        </CardTitle>
        {chat.data?.canModerate && live && (
          <div className="flex items-center gap-2">
            <Switch
              id={`${inputId}-students`}
              checked={chat.data.studentChatEnabled}
              disabled={toggle.isPending}
              onCheckedChange={(checked) => toggle.mutate(checked)}
              data-testid="chat-students-switch"
            />
            <Label htmlFor={`${inputId}-students`}>Students can write</Label>
          </div>
        )}
        {!live && <CardDescription>The chat from this class, kept for later.</CardDescription>}
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
        {chat.isPending ? (
          <LoadingState label="Loading the chat…" />
        ) : chat.isError ? (
          <ErrorState onRetry={() => void chat.refetch()} />
        ) : (
          <>
            <ol
              ref={listRef}
              className="max-h-[26rem] min-h-32 flex-1 space-y-3 overflow-y-auto pr-1"
              aria-label="Chat messages"
              aria-live="polite"
              data-testid="chat-messages"
            >
              {messages!.length === 0 && (
                <li className="text-sm text-muted-foreground">No messages yet.</li>
              )}
              {messages!.map((m) => (
                <li key={m.id} className="group text-sm" data-testid="chat-message">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium break-words">{m.senderName}</span>
                    {m.senderRole === 'HOST' && <Badge variant="info">Teacher</Badge>}
                    <time className="text-xs text-muted-foreground" dateTime={m.createdAt}>
                      {timeFormat.format(new Date(m.createdAt))}
                    </time>
                    {chat.data.canModerate && !m.removed && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="ml-auto"
                        aria-label={`Remove message from ${m.senderName}`}
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(m)}
                      >
                        <Trash2Icon aria-hidden />
                      </Button>
                    )}
                  </div>
                  {m.removed ? (
                    <p className="text-muted-foreground italic" data-testid="chat-removed">
                      Removed by the teacher
                    </p>
                  ) : (
                    // Plain text only: React escapes it, and links stay text (D3).
                    <p className="break-words whitespace-pre-wrap" data-testid="chat-body">
                      {m.body}
                    </p>
                  )}
                </li>
              ))}
            </ol>
            {closed ? (
              <p className="text-sm text-muted-foreground" data-testid="chat-closed">
                {closed}
              </p>
            ) : (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <Label htmlFor={inputId} className="sr-only">
                  Message
                </Label>
                <Textarea
                  id={inputId}
                  value={draft}
                  rows={2}
                  maxLength={CHAT_MESSAGE_MAX_LENGTH}
                  placeholder="Write a message…"
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter sends; Shift+Enter starts a new line.
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn('text-xs text-muted-foreground', left > 100 && 'invisible')}
                    aria-live="polite"
                  >
                    {left} characters left
                  </span>
                  <Button type="submit" size="sm" disabled={!draft.trim() || send.isPending}>
                    <SendIcon aria-hidden /> Send
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
