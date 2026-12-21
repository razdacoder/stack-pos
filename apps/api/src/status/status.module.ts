import { Module } from '@nestjs/common';
import { WorkerModule } from '../worker/worker.module.js';
import { StatusController } from './status.controller.js';

@Module({ imports: [WorkerModule], controllers: [StatusController] })
export class StatusModule {}
