import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/decorators.js';
import { contentDisposition, FileStorage } from './file-storage.js';
import { LocalFileStorage } from './local-file-storage.js';

/**
 * Serves files of the local storage driver (development and tests only). Like a signed cloud
 * URL, the link itself is the permission: it was issued by the API after an access check, names
 * one object and expires after a few minutes. With the Google Cloud Storage driver this route
 * always answers 404.
 */
@Controller('files/local')
export class LocalFilesController {
  constructor(private readonly storage: FileStorage) {}

  @Public()
  @Get(':token')
  serve(@Param('token') token: string, @Res() res: Response): void {
    const payload = this.storage instanceof LocalFileStorage ? this.storage.verify(token) : null;
    if (!payload || !(this.storage instanceof LocalFileStorage)) {
      throw new NotFoundException('This link is invalid or has expired');
    }
    res.setHeader('Content-Type', payload.t);
    res.setHeader('Content-Disposition', contentDisposition(payload.d, payload.n));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // sendFile handles range requests, so videos can be scrubbed.
    res.sendFile(this.storage.pathFor(payload.k), { dotfiles: 'allow' }, (error) => {
      if (error && !res.headersSent) {
        res.status(404).json({ statusCode: 404, message: 'File not found' });
      }
    });
  }
}
