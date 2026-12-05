# 0009 — Study materials and file storage

- **Status:** Accepted (Sprint 7 plan and decisions S7-1 to S7-6 approved by the owner on 2026-12-05)
- **Date:** 2026-12-05
- **Source:** Plan Phase 1.7 (study materials), acceptance tests MAT-01 and MAT-02.

## Decision

### Storage (S7-1, S7-2)

- One interface, `FileStorage` (`apps/api/src/storage/`), with two drivers chosen by `STORAGE_DRIVER`:
  - `local`: a folder on the machine, for development and automated tests (no Google account
    needed; tests never depend on an outside service).
  - `gcs`: Google Cloud Storage through `@google-cloud/storage` (the only package added).
- The API refuses to start in production unless `STORAGE_DRIVER=gcs` and `GCS_BUCKET` are set.
- Every object is private. Users reach a file only through a **5-minute signed link** issued after an
  access check: V4 signed URLs on Google Cloud Storage; an HMAC-signed token served by
  `GET /api/files/local/:token` for the local driver. Links fix the content type and the
  `Content-Disposition` (inline or attachment, with a safe UTF-8 file name); files are served with
  `nosniff`.
- Storage names are random (`schools/<school>/classes/<class>/materials/<uuid>`) and never contain
  the uploaded file name.

### Upload flow

Teacher → web (`/api` rewrite) → API: the upload is written to a temporary folder (largest allowed
size enforced while receiving), checked, copied to storage, recorded in PostgreSQL with an audit entry
in one transaction, and the temporary file is removed. If recording fails, the stored object is
deleted again.

### File checks (S7-3)

- Allowed: PDF, PNG, JPEG, WEBP, GIF, DOCX, PPTX, XLSX up to 25 MB; MP4 and WEBM up to 200 MB.
  SVG (can carry scripts) and the old binary Office formats are refused.
- Three checks must agree: the extension, the browser's declared type (when it declares one: browsers
  without Office installed send `application/octet-stream` for `.docx`, which is accepted) and the
  file's **content signature**, checked by our own code (S7-2). Office files are recognised from the
  ZIP's central directory; macro-enabled files (with a VBA project) are refused.

### Access

- Uses the class rules of ADR 0008: the class's teacher manages its materials (`material.manage`);
  school administrators can see them, read-only; students need the STUDENT role, `material.view` and an
  active enrollment, and see published materials only. Anyone else gets `404`.
- **S7-4:** "Publish now" is on by default; a teacher can unpublish (the material becomes a draft).
- **S7-5:** "Allow download" per material, on by default. When off, students can open the file but
  get no download link and `…/download` returns `403`. This is not copy protection. Word, PowerPoint
  and Excel files cannot be shown in a browser, so they cannot be view-only (`400`).
- **S7-6:** deleting marks the record deleted (kept for the audit history) and removes the stored
  object at once.
- Archived classes are read-only; their students can still open the materials.
- Audit: `material.upload`, `material.update`, `material.publish`, `material.unpublish`,
  `material.delete`. Uploads are limited to 30 per minute per client.

### Large uploads through Next.js

The browser uploads to the same origin and Next.js forwards `/api/*` to the API (ADR 0005). Next.js
16 copies every forwarded request body up to `experimental.proxyClientMaxBodySize` (default 10 MB) and
cuts larger bodies, and stops forwarded requests after 30 s. A 15 MB test upload failed with the
defaults, so `apps/web/next.config.ts` sets the limit to `201mb` and `experimental.proxyTimeout` to
5 minutes.

## Consequences

- Database: one migration (`20261205100000_study_materials`) adding `title`, `description`,
  `subjectId` (removing a subject keeps its materials), `downloadable` and `updatedAt` to `File`, with
  indexes. No new tables.
- The web server holds a forwarded upload in memory while it passes through (up to 200 MB per upload
  in progress). **For production (Sprint 23), route `/api/*` straight to the API at the load balancer
  or CDN**, so uploads do not pass through Next.js.
- The Google Cloud Storage driver is covered by code review and the shared interface, but not by
  automated tests (they never call Google). It must be checked manually with the real bucket before
  release; see [file-storage.md](../architecture/file-storage.md).
- A link already issued keeps working until it expires (at most 5 minutes) after access is removed.
- Not included: virus scanning (proposed for Sprint 21), storage quotas per school, notifications when
  a material is published (Sprint 10).
