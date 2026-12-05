'use client';

import type { QuestionInput, QuestionType, QuizDetail, TeacherQuestion } from '@dhiyora/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from '@dhiyora/ui';
import {
  QUESTION_MAX_OPTIONS,
  QUESTION_MIN_OPTIONS,
  QUESTION_OPTION_MAX_LENGTH,
  QUESTION_PROMPT_MAX_LENGTH,
  questionInputSchema,
  QUIZ_MAX_QUESTIONS,
  SHORT_ANSWER_MAX_ACCEPTED,
  SHORT_ANSWER_MAX_LENGTH,
} from '@dhiyora/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import {
  addQuestion,
  moveQuestion,
  quizKeys,
  removeQuestion,
  updateQuestion,
} from '@/lib/api/quizzes';
import { ActionError, errorText } from '../classes/shared';
import { QUESTION_TYPE_LABEL } from './shared';

type FormValues = {
  type: QuestionType;
  prompt: string;
  marks: string;
  options: { text: string }[];
  /** Index of the correct option, as text (radio value). */
  correctOption: string;
  correctAnswer: '' | 'true' | 'false';
  acceptedAnswers: { text: string }[];
};

function initialValues(question?: TeacherQuestion): FormValues {
  const blank: FormValues = {
    type: 'MULTIPLE_CHOICE',
    prompt: '',
    marks: '1',
    options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }],
    correctOption: '',
    correctAnswer: '',
    acceptedAnswers: [{ text: '' }],
  };
  if (!question) return blank;
  const common = {
    ...blank,
    type: question.type,
    prompt: question.prompt,
    marks: String(question.marks),
  };
  switch (question.type) {
    case 'MULTIPLE_CHOICE':
      return {
        ...common,
        options: question.options.map((o) => ({ text: o.text })),
        correctOption: String(question.options.findIndex((o) => o.id === question.correctOptionId)),
      };
    case 'TRUE_FALSE':
      return { ...common, correctAnswer: question.correctAnswer ? 'true' : 'false' };
    case 'SHORT_ANSWER':
      return { ...common, acceptedAnswers: question.acceptedAnswers.map((text) => ({ text })) };
  }
}

/** The form values as the API's question input (checked with the same schema as the API). */
function toInput(values: FormValues): unknown {
  const marks = values.marks.trim() === '' ? Number.NaN : Number(values.marks);
  const base = { type: values.type, prompt: values.prompt, marks };
  switch (values.type) {
    case 'MULTIPLE_CHOICE':
      return {
        ...base,
        options: values.options.map((o) => o.text),
        correctOption: values.correctOption === '' ? undefined : Number(values.correctOption),
      };
    case 'TRUE_FALSE':
      return {
        ...base,
        correctAnswer: values.correctAnswer === '' ? undefined : values.correctAnswer === 'true',
      };
    case 'SHORT_ANSWER':
      return { ...base, acceptedAnswers: values.acceptedAnswers.map((a) => a.text) };
  }
}

/** Add or edit one question. */
function QuestionForm({
  quiz,
  question,
  onDone,
}: {
  quiz: QuizDetail;
  question?: TeacherQuestion;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const formId = useId();
  const form = useForm<FormValues>({ defaultValues: initialValues(question) });
  const options = useFieldArray({ control: form.control, name: 'options' });
  const accepted = useFieldArray({ control: form.control, name: 'acceptedAnswers' });
  const type = useWatch({ control: form.control, name: 'type' });
  const errors = form.formState.errors;

  const save = useMutation({
    mutationFn: (input: QuestionInput) =>
      question
        ? updateQuestion(quiz.classId, quiz.id, question.id, input)
        : addQuestion(quiz.classId, quiz.id, input),
    onSuccess: async () => {
      toast.success(question ? 'Question saved' : 'Question added');
      await queryClient.invalidateQueries({ queryKey: quizKeys.all });
      onDone();
    },
  });

  function submit(values: FormValues) {
    const parsed = questionInputSchema.safeParse(toInput(values));
    if (!parsed.success) {
      // Show the first problem of each field (e.g. ['options', 2] is shown under the choices).
      for (const issue of parsed.error.issues) {
        const name = String(issue.path[0] ?? 'prompt') as keyof FormValues;
        if (!form.getFieldState(name).error) form.setError(name, { message: issue.message });
      }
      return;
    }
    save.mutate(parsed.data);
  }

  const idFor = (name: string) => `${formId}-${name}`;
  return (
    <form
      className="space-y-4 rounded-lg border border-border bg-muted/30 p-4"
      onSubmit={(e) => {
        form.clearErrors();
        void form.handleSubmit(submit)(e);
      }}
      noValidate
      data-testid="question-form"
    >
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <Field>
            <FieldLabel htmlFor={idFor('type')}>Question type</FieldLabel>
            <Select
              value={type}
              onValueChange={(value) => {
                form.setValue('type', value as QuestionType);
                form.clearErrors();
              }}
            >
              <SelectTrigger id={idFor('type')} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(QUESTION_TYPE_LABEL) as QuestionType[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {QUESTION_TYPE_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field data-invalid={errors.marks ? true : undefined}>
            <FieldLabel htmlFor={idFor('marks')}>Marks</FieldLabel>
            <Input
              id={idFor('marks')}
              inputMode="decimal"
              aria-invalid={errors.marks ? true : undefined}
              {...form.register('marks')}
            />
            {errors.marks && <FieldError>{errors.marks.message}</FieldError>}
          </Field>
        </div>
        <Field data-invalid={errors.prompt ? true : undefined}>
          <FieldLabel htmlFor={idFor('prompt')}>Question</FieldLabel>
          <Textarea
            id={idFor('prompt')}
            rows={3}
            maxLength={QUESTION_PROMPT_MAX_LENGTH}
            aria-invalid={errors.prompt ? true : undefined}
            {...form.register('prompt')}
          />
          {errors.prompt && <FieldError>{errors.prompt.message}</FieldError>}
        </Field>

        {type === 'MULTIPLE_CHOICE' && (
          <FieldSet data-invalid={errors.options || errors.correctOption ? true : undefined}>
            <FieldLegend variant="label">Answer choices — select the correct one</FieldLegend>
            <div className="space-y-2">
              {options.fields.map((field, index) => (
                <div key={field.id} className="flex items-center gap-2">
                  <input
                    type="radio"
                    value={String(index)}
                    className="size-4 accent-primary"
                    aria-label={`Choice ${index + 1} is correct`}
                    {...form.register('correctOption')}
                  />
                  <Input
                    aria-label={`Choice ${index + 1}`}
                    maxLength={QUESTION_OPTION_MAX_LENGTH}
                    {...form.register(`options.${index}.text`)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove choice ${index + 1}`}
                    disabled={options.fields.length <= QUESTION_MIN_OPTIONS}
                    onClick={() => {
                      options.remove(index);
                      form.setValue('correctOption', '');
                    }}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </div>
              ))}
            </div>
            {options.fields.length < QUESTION_MAX_OPTIONS && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={() => options.append({ text: '' })}
              >
                <PlusIcon aria-hidden /> Add a choice
              </Button>
            )}
            {errors.options && <FieldError>{errors.options.message}</FieldError>}
            {errors.correctOption && <FieldError>{errors.correctOption.message}</FieldError>}
          </FieldSet>
        )}

        {type === 'TRUE_FALSE' && (
          <FieldSet data-invalid={errors.correctAnswer ? true : undefined}>
            <FieldLegend variant="label">Correct answer</FieldLegend>
            <div className="flex gap-6">
              {(['true', 'false'] as const).map((value) => (
                <label key={value} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    value={value}
                    className="size-4 accent-primary"
                    {...form.register('correctAnswer')}
                  />
                  {value === 'true' ? 'True' : 'False'}
                </label>
              ))}
            </div>
            {errors.correctAnswer && <FieldError>{errors.correctAnswer.message}</FieldError>}
          </FieldSet>
        )}

        {type === 'SHORT_ANSWER' && (
          <FieldSet data-invalid={errors.acceptedAnswers ? true : undefined}>
            <FieldLegend variant="label">Accepted answers</FieldLegend>
            <p className="text-sm text-muted-foreground">
              Answers are marked automatically. Capital letters and extra spaces are ignored. You
              can change the marks after students submit.
            </p>
            <div className="space-y-2">
              {accepted.fields.map((field, index) => (
                <div key={field.id} className="flex items-center gap-2">
                  <Input
                    aria-label={`Accepted answer ${index + 1}`}
                    maxLength={SHORT_ANSWER_MAX_LENGTH}
                    {...form.register(`acceptedAnswers.${index}.text`)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove accepted answer ${index + 1}`}
                    disabled={accepted.fields.length <= 1}
                    onClick={() => accepted.remove(index)}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </div>
              ))}
            </div>
            {accepted.fields.length < SHORT_ANSWER_MAX_ACCEPTED && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={() => accepted.append({ text: '' })}
              >
                <PlusIcon aria-hidden /> Add another accepted answer
              </Button>
            )}
            {errors.acceptedAnswers && <FieldError>{errors.acceptedAnswers.message}</FieldError>}
          </FieldSet>
        )}

        <ActionError error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : question ? 'Save question' : 'Add question'}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

/** The correct answer of a question, for the teacher. */
function CorrectAnswer({ question }: { question: TeacherQuestion }) {
  let text: string;
  switch (question.type) {
    case 'MULTIPLE_CHOICE':
      text = question.options.find((o) => o.id === question.correctOptionId)?.text ?? '';
      break;
    case 'TRUE_FALSE':
      text = question.correctAnswer ? 'True' : 'False';
      break;
    case 'SHORT_ANSWER':
      text = question.acceptedAnswers.join(' / ');
      break;
  }
  return (
    <p className="text-sm text-muted-foreground">
      Correct answer: <span className="font-medium text-foreground">{text}</span>
    </p>
  );
}

function QuestionItem({
  quiz,
  question,
  index,
  editable,
}: {
  quiz: QuizDetail;
  question: TeacherQuestion;
  index: number;
  editable: boolean;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: quizKeys.all });
  const move = useMutation({
    mutationFn: (direction: 'up' | 'down') =>
      moveQuestion(quiz.classId, quiz.id, question.id, direction),
    onSuccess: refresh,
    onError: (e) => toast.error(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: () => removeQuestion(quiz.classId, quiz.id, question.id),
    onSuccess: async () => {
      toast.success('Question removed');
      await refresh();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const count = quiz.questions?.length ?? 0;

  if (editing) {
    return (
      <li>
        <QuestionForm quiz={quiz} question={question} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="space-y-2 rounded-lg border border-border px-4 py-3" data-testid="question">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-sm text-muted-foreground">
            Question {index + 1} · {QUESTION_TYPE_LABEL[question.type]} · {question.marks} mark
            {question.marks === 1 ? '' : 's'}
          </p>
          <p className="font-medium break-words whitespace-pre-line text-foreground">
            {question.prompt}
          </p>
        </div>
        {editable && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Move question ${index + 1} up`}
              disabled={index === 0 || move.isPending}
              onClick={() => move.mutate('up')}
            >
              <ArrowUpIcon aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Move question ${index + 1} down`}
              disabled={index === count - 1 || move.isPending}
              onClick={() => move.mutate('down')}
            >
              <ArrowDownIcon aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Edit question ${index + 1}`}
              onClick={() => setEditing(true)}
            >
              <PencilIcon aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove question ${index + 1}`}
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              <Trash2Icon aria-hidden />
            </Button>
          </div>
        )}
      </div>
      {question.type === 'MULTIPLE_CHOICE' && (
        <ul className="ml-4 list-disc text-sm text-foreground">
          {question.options.map((o) => (
            <li key={o.id}>
              {o.text}
              {o.id === question.correctOptionId && (
                <Badge variant="success" className="ml-2">
                  Correct
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {question.type !== 'MULTIPLE_CHOICE' && <CorrectAnswer question={question} />}
    </li>
  );
}

/** The quiz's questions: editable while it is a draft (S9-5), read-only after. */
export function QuestionsCard({ quiz, canChange }: { quiz: QuizDetail; canChange: boolean }) {
  const [adding, setAdding] = useState(false);
  const questions = quiz.questions ?? [];
  const editable = canChange && quiz.status === 'DRAFT';
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>Questions</h2>
          </CardTitle>
          <CardDescription data-testid="question-summary">
            {questions.length} question{questions.length === 1 ? '' : 's'} · {quiz.totalMarks} marks
            in all
            {canChange &&
              quiz.status === 'PUBLISHED' &&
              ' · Questions cannot change once published'}
          </CardDescription>
        </div>
        {editable && !adding && questions.length < QUIZ_MAX_QUESTIONS && (
          <Button onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden /> Add a question
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {questions.length === 0 && !adding && (
          <p className="text-sm text-muted-foreground">
            No questions yet. Add multiple-choice, true-or-false and short-answer questions.
          </p>
        )}
        {questions.length > 0 && (
          <ol className="space-y-2" data-testid="question-list">
            {questions.map((q, index) => (
              <QuestionItem key={q.id} quiz={quiz} question={q} index={index} editable={editable} />
            ))}
          </ol>
        )}
        {adding && <QuestionForm quiz={quiz} onDone={() => setAdding(false)} />}
      </CardContent>
    </Card>
  );
}
