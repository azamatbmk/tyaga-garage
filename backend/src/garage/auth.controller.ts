import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  assertExpectedActor,
  CurrentActor,
  SessionGuard,
  type ActorRequest,
} from './session.guard.js';
import type { Actor } from './actor.js';
import { publicProfile } from './actor.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { CreateStaffDto } from './dto/create-staff.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { ResetStaffPasswordDto } from './dto/reset-staff-password.dto.js';
import { GarageService } from './garage.service.js';
import { clearSessionCookie, readSessionId, sessionCookie } from './session-cookie.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly garage: GarageService) {}

  @Post('login')
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const login = dto.name?.trim() || dto.staffId?.trim();
    if (!login) {
      throw new UnauthorizedException('Неверный логин или пароль');
    }
    const sessionId = await this.garage.openSession(login, dto.password);
    const actor = await this.garage.actorBySession(sessionId);
    if (!actor) {
      await this.garage.closeSession(sessionId);
      throw new UnauthorizedException('Неверный логин или пароль');
    }
    res.setHeader('Set-Cookie', sessionCookie(sessionId));
    return publicProfile(actor);
  }

  @Post('logout')
  async logout(@Req() req: ActorRequest, @Res({ passthrough: true }) res: Response) {
    const sessionId = readSessionId(req.headers.cookie);
    if (sessionId) {
      const actor = await this.garage.actorBySession(sessionId);
      if (actor) assertExpectedActor(req, actor);
      await this.garage.closeSession(sessionId);
    }
    res.setHeader('Set-Cookie', clearSessionCookie());
    return { ok: true };
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@CurrentActor() actor: Actor) {
    return publicProfile(actor);
  }

  @Post('staff')
  @UseGuards(SessionGuard)
  createStaff(@CurrentActor() actor: Actor, @Body() dto: CreateStaffDto) {
    return this.garage.createStaff(dto, actor);
  }

  @Post('password')
  @UseGuards(SessionGuard)
  async changePassword(
    @CurrentActor() actor: Actor,
    @Body() dto: ChangePasswordDto,
    @Req() req: ActorRequest,
  ) {
    await this.garage.changePassword(dto, actor, readSessionId(req.headers.cookie));
    return { ok: true };
  }

  @Post('staff/:id/password')
  @UseGuards(SessionGuard)
  async resetStaffPassword(
    @CurrentActor() actor: Actor,
    @Param('id') staffId: string,
    @Body() dto: ResetStaffPasswordDto,
  ) {
    await this.garage.resetStaffPassword(staffId, dto.password, actor);
    return { ok: true };
  }
}
