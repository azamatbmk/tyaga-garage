import {
  BadRequestException,
  Body,
  Query,
  UploadedFile,
  UseInterceptors,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AddressService } from './address.service.js';
import { INSPECTION_LIMIT } from './inspection.js';
import { TimesheetDto, InspectionDto, MileageDto } from './dto/operations.dto.js';
import { AssignDriverDto } from './dto/assign-driver.dto.js';
import { AssignRequestDto } from './dto/assign-request.dto.js';
import { CreateRequestDto } from './dto/create-request.dto.js';
import { CreateVehicleDto } from './dto/create-vehicle.dto.js';
import { CreateWaybillDto } from './dto/create-waybill.dto.js';
import { UpdateVehicleDto } from './dto/update-vehicle.dto.js';
import { UpdateWaybillDto } from './dto/update-waybill.dto.js';
import type { Actor } from './actor.js';
import { GarageService } from './garage.service.js';
import { CurrentActor, MechanicGuard, SessionGuard } from './session.guard.js';

@UseGuards(SessionGuard)
@Controller()
export class GarageController {
  constructor(
    private readonly garage: GarageService,
    private readonly addresses: AddressService,
  ) {}

  @Get('addresses')
  suggest(@CurrentActor() actor: Actor, @Query('text') text: unknown) {
    return this.addresses.suggest(actor.id, text);
  }

  @Post('timesheet')
  addTimesheet(@CurrentActor() actor: Actor, @Body() dto: TimesheetDto) {
    return this.garage.addTimesheet(dto, actor);
  }

  @Patch('fleet/:id/mileage')
  mileage(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: MileageDto) {
    return this.garage.correctMileage(id, dto.mileage, actor, dto.expectedMileage);
  }

  @Post('fleet/:id/inspection')
  @UseGuards(MechanicGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: INSPECTION_LIMIT, files: 1, fields: 2, fieldSize: 64, parts: 3 },
    }),
  )
  uploadInspection(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: InspectionDto,
    @UploadedFile() file?: { buffer: Buffer },
  ) {
    if (!file?.buffer) throw new BadRequestException('Приложите документ техосмотра');
    return this.garage.uploadInspection(
      id,
      dto.expiresAt,
      file.buffer,
      actor,
      dto.expectedInspectionId,
    );
  }

  @Get('fleet/:id/inspection')
  async downloadInspection(@CurrentActor() actor: Actor, @Param('id') id: string) {
    const file = await this.garage.downloadInspection(id, actor);
    const ext = file.mime === 'application/pdf' ? 'pdf' : file.mime === 'image/png' ? 'png' : 'jpg';
    return new StreamableFile(Buffer.from(file.content), {
      type: file.mime,
      disposition: 'attachment; filename="inspection.' + ext + '"',
      length: file.content.byteLength,
    });
  }

  @Get('garage')
  getGarage(@CurrentActor() actor: Actor) {
    return this.garage.getSnapshot(actor);
  }

  @Get('garage/export')
  async exportGarage(@CurrentActor() actor: Actor) {
    const file = await this.garage.exportExcel(actor);
    return new StreamableFile(file.buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${file.filename}"`,
      length: file.buffer.length,
    });
  }

  @Post('requests')
  createRequest(@CurrentActor() actor: Actor, @Body() dto: CreateRequestDto) {
    return this.garage.createRequest(dto, actor);
  }

  @Post('requests/:id/assign')
  assignRequest(
    @CurrentActor() actor: Actor,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AssignRequestDto,
  ) {
    return this.garage.assignRequest(id, dto.vehicleId, actor);
  }

  @Post('fleet')
  createVehicle(@CurrentActor() actor: Actor, @Body() dto: CreateVehicleDto) {
    return this.garage.createVehicle(dto, actor);
  }

  @Patch('fleet/:id')
  updateVehicle(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: UpdateVehicleDto,
  ) {
    return this.garage.updateVehicle(id, dto, actor);
  }

  @Post('fleet/:id/assign-driver')
  assignDriver(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: AssignDriverDto,
  ) {
    return this.garage.assignDriver(id, dto, actor);
  }

  @Post('fleet/:id/start-service')
  startService(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.garage.startService(id, actor);
  }

  @Post('fleet/:id/finish-service')
  finishService(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.garage.finishService(id, actor);
  }

  @Post('waybills')
  createWaybill(@CurrentActor() actor: Actor, @Body() dto: CreateWaybillDto) {
    return this.garage.createWaybill(dto, actor);
  }

  @Patch('waybills/:id')
  updateWaybill(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() dto: UpdateWaybillDto,
  ) {
    return this.garage.updateWaybill(id, dto, actor);
  }
}
