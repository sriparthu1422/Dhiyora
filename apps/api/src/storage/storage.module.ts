import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { FileStorage } from './file-storage.js';
import { GcsFileStorage } from './gcs-file-storage.js';
import { LocalFileStorage } from './local-file-storage.js';
import { LocalFilesController } from './local-files.controller.js';

/** Provides FileStorage for the driver chosen by STORAGE_DRIVER (S7-1). */
@Global()
@Module({
  controllers: [LocalFilesController],
  providers: [
    {
      provide: FileStorage,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): FileStorage =>
        config.get('STORAGE_DRIVER', { infer: true }) === 'gcs'
          ? new GcsFileStorage(
              config.get('GCS_BUCKET', { infer: true }),
              config.get('GCS_PROJECT_ID', { infer: true }),
            )
          : new LocalFileStorage(
              config.get('LOCAL_STORAGE_DIR', { infer: true }),
              config.get('STORAGE_SIGNING_SECRET', { infer: true }),
            ),
    },
  ],
  exports: [FileStorage],
})
export class StorageModule {}
