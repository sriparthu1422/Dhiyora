import { Module } from '@nestjs/common';
import { ClassesModule } from '../classes/classes.module.js';
import { ClassMaterialsController, MyMaterialsController } from './materials.controller.js';
import { MaterialsService } from './materials.service.js';

/** Study materials (Phase 1.7). File storage comes from the global StorageModule. */
@Module({
  imports: [ClassesModule],
  controllers: [ClassMaterialsController, MyMaterialsController],
  providers: [MaterialsService],
})
export class MaterialsModule {}
