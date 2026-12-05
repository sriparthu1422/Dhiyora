import type { Response } from 'express';
import { contentDisposition } from '../storage/file-storage.js';

/** Sends a CSV download that is never cached (it holds personal data). */
export function sendCsv(res: Response, file: { fileName: string; csv: string }): string {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', contentDisposition('attachment', file.fileName));
  res.setHeader('Cache-Control', 'private, no-store');
  return file.csv;
}
