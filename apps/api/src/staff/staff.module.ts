import { Module } from '@nestjs/common';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';

/** Staff management. Api role only. */
@Module({ controllers: [StaffController], providers: [StaffService] })
export class StaffModule {}
