import { CSRF_HEADER } from '@dhiyora/types';
import { ApiError, getCsrfToken } from './client';

export interface UploadHandle<T> {
  promise: Promise<T>;
  /** Stops the upload; the promise rejects with an AbortError. */
  abort: () => void;
}

/**
 * A multipart POST with progress reporting (fetch cannot report upload progress, so this uses
 * XMLHttpRequest). Sends the session cookie and the CSRF header like apiFetch.
 */
export function postForm<T>(
  path: string,
  fill: (form: FormData) => void,
  onProgress: (fraction: number) => void,
  pick: (body: unknown) => T,
): UploadHandle<T> {
  const xhr = new XMLHttpRequest();
  const promise = (async () => {
    const csrf = await getCsrfToken();
    const form = new FormData();
    fill(form);
    return new Promise<T>((resolve, reject) => {
      xhr.open('POST', `/api${path}`);
      xhr.withCredentials = true;
      xhr.setRequestHeader(CSRF_HEADER, csrf);
      xhr.setRequestHeader('accept', 'application/json');
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(event.loaded / event.total);
      };
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          // Not JSON.
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(pick(body));
          return;
        }
        const message = (body as { message?: unknown } | null)?.message;
        reject(
          new ApiError(
            xhr.status,
            typeof message === 'string'
              ? message
              : xhr.status === 413
                ? 'A file is too large.'
                : `Upload failed (HTTP ${xhr.status})`,
          ),
        );
      };
      xhr.onerror = () => reject(new ApiError(0, 'The upload failed. Check your connection.'));
      xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
      xhr.send(form);
    });
  })();
  return { promise, abort: () => xhr.abort() };
}
