# File storage

Design: [ADR 0009](../decisions/0009-study-materials-and-file-storage.md). Code: `apps/api/src/storage/`.

| Setting                          | Used by | Meaning                                                                    |
| -------------------------------- | ------- | -------------------------------------------------------------------------- |
| `STORAGE_DRIVER`                 | both    | `local` (default; development and tests) or `gcs` (required in production) |
| `LOCAL_STORAGE_DIR`              | local   | Folder for files, relative to `apps/api` (default `.storage`, git-ignored) |
| `STORAGE_SIGNING_SECRET`         | local   | Optional, 32+ characters; random at startup when empty                     |
| `GCS_BUCKET`                     | gcs     | Private bucket name                                                        |
| `GCS_PROJECT_ID`                 | gcs     | Optional; otherwise taken from the credentials                             |
| `GOOGLE_APPLICATION_CREDENTIALS` | gcs     | Path to the service-account key file, kept **outside** the repository      |

Automated tests always use the local driver in a temporary folder.

## Setting up Google Cloud Storage

Done once by the project owner in the Google Cloud console (the same project as the Google sign-in
client is fine).

1. **Cloud Storage → Buckets → Create**
   - Name: e.g. `dhiyora-files-dev` (names are global; add a suffix if it is taken).
   - Location type **Region**, `asia-south1` (Mumbai).
   - Storage class: Standard.
   - Access control: **Uniform**, and keep **"Enforce public access prevention"** ticked.
   - Protection: leave soft delete on (the default).
2. **IAM & Admin → Service accounts → Create service account**
   - Name: `dhiyora-api-storage`. Grant no project roles at this step.
3. Back in the bucket: **Permissions → Grant access**
   - Principal: the service account's email; role **Storage Object Admin**. This gives access to
     this bucket only.
4. Service account → **Keys → Add key → JSON**. Save the file **outside the Dhiyora folder**, for
   example `C:\Users\<you>\keys\dhiyora-storage.json`. Never commit, upload or share it.
5. In the repository-root `.env`:

   ```
   STORAGE_DRIVER=gcs
   GCS_BUCKET=dhiyora-files-dev
   GOOGLE_APPLICATION_CREDENTIALS=C:\Users\<you>\keys\dhiyora-storage.json
   ```

6. Restart `pnpm dev`, upload a material as a teacher, open it as a student, and check in the console
   that the object appeared under `schools/…/classes/…/materials/` and is **not public**.

The key file allows signing URLs without extra permissions. In production a key file is replaced by
the platform's workload identity (Sprint 23).
