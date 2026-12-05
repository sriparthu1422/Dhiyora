'use client';

import type { ClassDetail, ClassMaterial, MaterialKind, MaterialSummary } from '@dhiyora/types';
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
import {
  checkMaterialFile,
  formatFileSize,
  MATERIAL_ACCEPT,
  materialDetailsSchema,
  materialTypeForMime,
  materialTypeForName,
} from '@dhiyora/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DownloadIcon,
  ExternalLinkIcon,
  FileTextIcon,
  FileTypeIcon,
  FolderOpenIcon,
  ImageIcon,
  PencilIcon,
  PresentationIcon,
  SheetIcon,
  Trash2Icon,
  UploadIcon,
  VideoIcon,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  deleteMaterial,
  fetchClassMaterials,
  fetchMyMaterials,
  fetchTeachingMaterials,
  materialDownloadUrl,
  materialKeys,
  materialViewUrl,
  updateMaterial,
  uploadMaterial,
} from '@/lib/api/materials';
import { ActionError, errorText, shortDate } from '../classes/shared';

const KIND_ICON: Record<MaterialKind, ReactNode> = {
  pdf: <FileTextIcon aria-hidden />,
  image: <ImageIcon aria-hidden />,
  document: <FileTypeIcon aria-hidden />,
  presentation: <PresentationIcon aria-hidden />,
  spreadsheet: <SheetIcon aria-hidden />,
  video: <VideoIcon aria-hidden />,
};

const KIND_LABEL: Record<MaterialKind, string> = {
  pdf: 'PDF',
  image: 'Image',
  document: 'Word document',
  presentation: 'Presentation',
  spreadsheet: 'Spreadsheet',
  video: 'Video',
};

const OFFICE_DOWNLOAD_NOTE =
  'Word, PowerPoint and Excel files can’t be opened in the browser, so students must be able to download them. To share one view-only, upload it as a PDF.';

function useRefreshMaterials(classId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: materialKeys.forClass(classId) }),
      queryClient.invalidateQueries({ queryKey: materialKeys.teaching }),
    ]);
}

// ── A class's materials (teacher tab and student class page) ─────────

/** The materials card on a class page. `manage` adds upload, edit, publish and delete. */
export function ClassMaterialsCard({ klass, manage }: { klass: ClassDetail; manage: boolean }) {
  const materials = useQuery({
    queryKey: materialKeys.forClass(klass.id),
    queryFn: () => fetchClassMaterials(klass.id),
  });
  const canChange = manage && !klass.archived;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>
            <h2>Study materials</h2>
          </CardTitle>
          <CardDescription>
            {manage
              ? 'Students see published materials once they have joined. Drafts are visible only to you.'
              : 'Materials shared by your teacher.'}
          </CardDescription>
        </div>
        {canChange && <UploadMaterialButton klass={klass} />}
      </CardHeader>
      <CardContent>
        {materials.isPending ? (
          <LoadingState label="Loading materials…" />
        ) : materials.isError ? (
          <ErrorState onRetry={() => void materials.refetch()} />
        ) : materials.data.length === 0 ? (
          <EmptyState
            icon={<FolderOpenIcon aria-hidden />}
            title="No materials yet"
            description={
              manage
                ? 'Upload notes, slides, worksheets or videos for this class.'
                : 'Your teacher hasn’t shared any materials in this class yet.'
            }
          />
        ) : (
          <ul className="space-y-2" data-testid="material-list">
            {materials.data.map((m) => (
              <MaterialItem
                key={m.id}
                material={m}
                manage={manage}
                klass={canChange ? klass : undefined}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function MaterialItem({
  material,
  manage,
  klass,
}: {
  material: MaterialSummary;
  /** Teacher view: drafts and download rules are shown, and download is always offered. */
  manage: boolean;
  /** Present when the material can be changed (the teacher's own, unarchived class). */
  klass?: ClassDetail;
}) {
  const viewable = materialTypeForMime(material.mimeType)?.viewable ?? false;
  const canDownload = manage || material.downloadable;

  return (
    <li
      className="flex flex-col gap-3 rounded-lg border border-border px-4 py-3 sm:flex-row sm:items-start sm:justify-between"
      data-testid="material"
    >
      <div className="flex min-w-0 flex-1 gap-3">
        <span
          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-primary [&_svg]:size-5"
          title={KIND_LABEL[material.kind]}
        >
          {KIND_ICON[material.kind]}
        </span>
        <div className="min-w-0 space-y-1">
          <p className="font-medium break-words text-foreground">{material.title}</p>
          {material.description && (
            <p className="text-sm whitespace-pre-line text-muted-foreground">
              {material.description}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            {material.subject && <Badge variant="secondary">{material.subject.name}</Badge>}
            {manage && !material.published && <Badge variant="info">Draft</Badge>}
            {!material.downloadable && <Badge variant="highlight">View only</Badge>}
            <span className="break-all">{material.fileName}</span>
            <span aria-hidden>·</span>
            <span>{formatFileSize(material.sizeBytes)}</span>
            <span aria-hidden>·</span>
            <span>{shortDate(material.createdAt)}</span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {viewable && (
          <Button asChild variant="outline" size="sm">
            <a
              href={materialViewUrl(material.classId, material.id)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLinkIcon aria-hidden /> Open
              <span className="sr-only"> {material.title} (opens in a new tab)</span>
            </a>
          </Button>
        )}
        {canDownload && (
          <Button asChild variant="outline" size="sm">
            <a href={materialDownloadUrl(material.classId, material.id)}>
              <DownloadIcon aria-hidden /> Download
              <span className="sr-only"> {material.title}</span>
            </a>
          </Button>
        )}
        {klass && <MaterialActions klass={klass} material={material} />}
      </div>
    </li>
  );
}

function MaterialActions({ klass, material }: { klass: ClassDetail; material: MaterialSummary }) {
  const refresh = useRefreshMaterials(klass.id);
  const [confirming, setConfirming] = useState(false);
  const publish = useMutation({
    mutationFn: (published: boolean) => updateMaterial(klass.id, material.id, { published }),
    onSuccess: async (updated) => {
      toast.success(updated.published ? 'Published to students' : 'Hidden from students');
      await refresh();
    },
    onError: (error) => toast.error(errorText(error)),
  });
  const remove = useMutation({
    mutationFn: () => deleteMaterial(klass.id, material.id),
    onSuccess: async () => {
      setConfirming(false);
      toast.success(`“${material.title}” deleted`);
      await refresh();
    },
  });

  return (
    <>
      <div className="flex items-center gap-2 px-2">
        <Switch
          id={`publish-${material.id}`}
          checked={material.published}
          disabled={publish.isPending}
          onCheckedChange={(checked) => publish.mutate(checked)}
        />
        <Label htmlFor={`publish-${material.id}`} className="text-sm font-normal">
          Published
          <span className="sr-only"> {material.title}</span>
        </Label>
      </div>
      <EditMaterialButton klass={klass} material={material} />
      <Modal
        open={confirming}
        onOpenChange={(next) => {
          setConfirming(next);
          if (!next) remove.reset();
        }}
        trigger={
          <Button variant="ghost" size="sm" aria-label={`Delete ${material.title}`}>
            <Trash2Icon aria-hidden />
          </Button>
        }
        title="Delete this material?"
        description={`“${material.title}” will be removed for everyone in the class. This cannot be undone.`}
      >
        <ActionError error={remove.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </Modal>
    </>
  );
}

// ── Upload and edit ───────────────────────────────────────────────────

type Details = { title: string; description: string };

const NO_SUBJECT = 'none';

/** Title, description and subject fields shared by the upload and edit dialogs. */
function DetailsFields({
  form,
  klass,
  subjectId,
  setSubjectId,
  idPrefix,
}: {
  form: ReturnType<typeof useForm<Details>>;
  klass: ClassDetail;
  subjectId: string;
  setSubjectId: (value: string) => void;
  idPrefix: string;
}) {
  const errors = form.formState.errors;
  return (
    <>
      <Field data-invalid={errors.title ? true : undefined}>
        <FieldLabel htmlFor={`${idPrefix}-title`}>Title</FieldLabel>
        <Input
          id={`${idPrefix}-title`}
          maxLength={200}
          aria-invalid={errors.title ? true : undefined}
          {...form.register('title')}
        />
        {errors.title && <FieldError>{errors.title.message}</FieldError>}
      </Field>
      <Field data-invalid={errors.description ? true : undefined}>
        <FieldLabel htmlFor={`${idPrefix}-description`}>Description (optional)</FieldLabel>
        <Textarea
          id={`${idPrefix}-description`}
          rows={2}
          maxLength={1000}
          {...form.register('description')}
        />
        {errors.description && <FieldError>{errors.description.message}</FieldError>}
      </Field>
      {klass.subjects.length > 0 && (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-subject`}>Subject (optional)</FieldLabel>
          <Select value={subjectId} onValueChange={setSubjectId}>
            <SelectTrigger id={`${idPrefix}-subject`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_SUBJECT}>No subject</SelectItem>
              {klass.subjects.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
    </>
  );
}

function SwitchField({
  id,
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Field orientation="horizontal">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      <FieldContent>
        <Label htmlFor={id}>{label}</Label>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
    </Field>
  );
}

function UploadMaterialButton({ klass }: { klass: ClassDetail }) {
  const refresh = useRefreshMaterials(klass.id);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState(NO_SUBJECT);
  const [published, setPublished] = useState(true);
  const [downloadable, setDownloadable] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const abortRef = useRef<(() => void) | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const form = useForm<Details>({
    resolver: zodResolver(materialDetailsSchema),
    defaultValues: { title: '', description: '' },
  });

  const officeFile = file ? !materialTypeForName(file.name)?.viewable : false;
  const uploading = progress !== null;

  function reset() {
    form.reset();
    setFile(null);
    setFileError(null);
    setSubjectId(NO_SUBJECT);
    setPublished(true);
    setDownloadable(true);
    setProgress(null);
    setUploadError(null);
  }

  function chooseFile(chosen: File | undefined) {
    setUploadError(null);
    if (!chosen) {
      setFile(null);
      return;
    }
    const problem = checkMaterialFile(chosen);
    setFileError(problem);
    setFile(problem ? null : chosen);
    if (!problem && !form.getValues('title')) {
      form.setValue('title', chosen.name.replace(/\.[^.]+$/, ''), { shouldValidate: true });
    }
  }

  async function submit(values: Details) {
    if (!file) {
      setFileError('Choose a file to upload.');
      return;
    }
    setUploadError(null);
    setProgress(0);
    const handle = uploadMaterial(
      klass.id,
      file,
      {
        title: values.title,
        description: values.description || null,
        subjectId: subjectId === NO_SUBJECT ? null : subjectId,
        published,
        downloadable: officeFile ? true : downloadable,
      },
      setProgress,
    );
    abortRef.current = handle.abort;
    try {
      const material = await handle.promise;
      toast.success(
        material.published
          ? `“${material.title}” shared with the class`
          : `“${material.title}” saved as a draft`,
      );
      setOpen(false);
      reset();
      await refresh();
    } catch (error) {
      setProgress(null);
      if (!(error instanceof DOMException && error.name === 'AbortError')) setUploadError(error);
    } finally {
      abortRef.current = null;
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          abortRef.current?.();
          reset();
        }
        setOpen(next);
      }}
      trigger={
        <Button>
          <UploadIcon aria-hidden /> Upload material
        </Button>
      }
      title="Upload a study material"
      description="PDF, images, Word, PowerPoint and Excel files up to 25 MB; MP4 and WEBM videos up to 200 MB."
    >
      <form
        onSubmit={(e) => void form.handleSubmit(submit)(e)}
        noValidate
        data-testid="upload-material-form"
      >
        <FieldGroup>
          <Field data-invalid={fileError ? true : undefined}>
            <FieldLabel htmlFor="material-file">File</FieldLabel>
            <Input
              ref={fileInput}
              id="material-file"
              type="file"
              accept={MATERIAL_ACCEPT}
              disabled={uploading}
              aria-invalid={fileError ? true : undefined}
              onChange={(e) => chooseFile(e.target.files?.[0])}
            />
            {file && !fileError && (
              <FieldDescription>
                {file.name} · {formatFileSize(file.size)}
              </FieldDescription>
            )}
            {fileError && <FieldError>{fileError}</FieldError>}
          </Field>
          <DetailsFields
            form={form}
            klass={klass}
            subjectId={subjectId}
            setSubjectId={setSubjectId}
            idPrefix="material"
          />
          <SwitchField
            id="material-published"
            label="Publish now"
            description="Students in the class can see it straight away. Turn off to save a draft."
            checked={published}
            onChange={setPublished}
          />
          <SwitchField
            id="material-downloadable"
            label="Allow download"
            description={
              officeFile
                ? OFFICE_DOWNLOAD_NOTE
                : 'When off, students can open it in the browser but get no download button. Anyone who can view a file can still save it.'
            }
            checked={officeFile ? true : downloadable}
            disabled={officeFile}
            onChange={setDownloadable}
          />
          {uploading && (
            <div className="space-y-1">
              <div
                role="progressbar"
                aria-label="Upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
                className="h-2 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
              <p className="text-sm text-muted-foreground">
                {progress < 1 ? `Uploading… ${Math.round(progress * 100)}%` : 'Checking the file…'}
              </p>
            </div>
          )}
          <ActionError error={uploadError} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={uploading}>
              {uploading ? 'Uploading…' : 'Upload'}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </Modal>
  );
}

function EditMaterialButton({
  klass,
  material,
}: {
  klass: ClassDetail;
  material: MaterialSummary;
}) {
  const refresh = useRefreshMaterials(klass.id);
  const [open, setOpen] = useState(false);
  const [subjectId, setSubjectId] = useState(material.subject?.id ?? NO_SUBJECT);
  const [downloadable, setDownloadable] = useState(material.downloadable);
  const viewable = materialTypeForMime(material.mimeType)?.viewable ?? false;
  const form = useForm<Details>({
    resolver: zodResolver(materialDetailsSchema),
    defaultValues: { title: material.title, description: material.description ?? '' },
  });
  const save = useMutation({
    mutationFn: (values: Details) =>
      updateMaterial(klass.id, material.id, {
        title: values.title,
        description: values.description || null,
        subjectId: subjectId === NO_SUBJECT ? null : subjectId,
        downloadable,
      }),
    onSuccess: async () => {
      toast.success('Material updated');
      setOpen(false);
      await refresh();
    },
  });
  const onSubmit = form.handleSubmit((values) => save.mutate(values));

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          form.reset({ title: material.title, description: material.description ?? '' });
          setSubjectId(material.subject?.id ?? NO_SUBJECT);
          setDownloadable(material.downloadable);
          save.reset();
        }
      }}
      trigger={
        <Button variant="ghost" size="sm" aria-label={`Edit ${material.title}`}>
          <PencilIcon aria-hidden />
        </Button>
      }
      title="Edit material"
      description={material.fileName}
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate>
        <FieldGroup>
          <DetailsFields
            form={form}
            klass={klass}
            subjectId={subjectId}
            setSubjectId={setSubjectId}
            idPrefix={`edit-${material.id}`}
          />
          <SwitchField
            id={`edit-${material.id}-downloadable`}
            label="Allow download"
            description={
              viewable
                ? 'When off, students can open it in the browser but get no download button.'
                : OFFICE_DOWNLOAD_NOTE
            }
            checked={viewable ? downloadable : true}
            disabled={!viewable}
            onChange={setDownloadable}
          />
          <ActionError error={save.error} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </Modal>
  );
}

// ── Study materials pages (all classes) ───────────────────────────────

function MaterialsByClass({
  materials,
  manage,
  classHref,
}: {
  materials: ClassMaterial[];
  manage: boolean;
  classHref: (classId: string) => string;
}) {
  const groups = new Map<string, { name: string; items: ClassMaterial[] }>();
  for (const m of materials) {
    const group = groups.get(m.class.id) ?? { name: m.class.name, items: [] };
    group.items.push(m);
    groups.set(m.class.id, group);
  }
  return (
    <div className="space-y-4" data-testid="materials-by-class">
      {[...groups.entries()].map(([classId, group]) => (
        <Card key={classId}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>
              <h2>{group.name}</h2>
            </CardTitle>
            <Button asChild variant="ghost" size="sm">
              <Link href={classHref(classId)}>{manage ? 'Manage in class' : 'Open class'}</Link>
            </Button>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {group.items.map((m) => (
                <MaterialItem key={m.id} material={m} manage={manage} />
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** Teacher dashboard → Study materials: every class's materials; uploads happen in the class. */
export function TeacherMaterialsPage() {
  const materials = useQuery({ queryKey: materialKeys.teaching, queryFn: fetchTeachingMaterials });
  return (
    <>
      <PageHeader
        title="Study materials"
        description="Materials in all your classes. To upload, open a class and choose the Materials tab."
      />
      {materials.isPending ? (
        <LoadingState label="Loading materials…" />
      ) : materials.isError ? (
        <ErrorState onRetry={() => void materials.refetch()} />
      ) : materials.data.length === 0 ? (
        <EmptyState
          icon={<FolderOpenIcon aria-hidden />}
          title="No materials yet"
          description="Open one of your classes to upload notes, slides, worksheets or videos."
          action={
            <Button asChild>
              <Link href="/teacher/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <MaterialsByClass
          materials={materials.data}
          manage
          classHref={(id) => `/teacher/classes/${id}?tab=materials`}
        />
      )}
    </>
  );
}

/** Student dashboard → Study materials: published materials of every class they have joined. */
export function StudentMaterialsPage() {
  const materials = useQuery({ queryKey: materialKeys.mine, queryFn: fetchMyMaterials });
  return (
    <>
      <PageHeader title="Study materials" description="Materials shared by your teachers." />
      {materials.isPending ? (
        <LoadingState label="Loading materials…" />
      ) : materials.isError ? (
        <ErrorState onRetry={() => void materials.refetch()} />
      ) : materials.data.length === 0 ? (
        <EmptyState
          icon={<FolderOpenIcon aria-hidden />}
          title="No materials yet"
          description="When your teachers share notes, slides or videos, they appear here."
          action={
            <Button asChild variant="outline">
              <Link href="/student/classes">Go to my classes</Link>
            </Button>
          }
        />
      ) : (
        <MaterialsByClass
          materials={materials.data}
          manage={false}
          classHref={(id) => `/student/classes/${id}`}
        />
      )}
    </>
  );
}
