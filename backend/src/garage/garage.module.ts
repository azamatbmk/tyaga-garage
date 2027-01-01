import { AddressService } from './address.service.js';
import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { GarageController } from './garage.controller.js';
import { GarageService } from './garage.service.js';
import { MechanicGuard, SessionGuard } from './session.guard.js';

@Module({
  controllers: [AuthController, GarageController],
  providers: [AddressService, GarageService, SessionGuard, MechanicGuard],
})
export class GarageModule {}
