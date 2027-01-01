import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Actor } from './actor.js';
import { readSessionId } from './session-cookie.js';
import { GarageService } from './garage.service.js';

export type ActorRequest = {
  headers: { cookie?: string; 'x-tyaga-actor'?: string };
  actor?: Actor;
};

export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Actor => {
    const actor = ctx.switchToHttp().getRequest<ActorRequest>().actor;
    if (!actor) {
      throw new UnauthorizedException('Войдите в систему');
    }
    return actor;
  },
);

// Сессия общая для вкладок. Запрещаем отправку старой формы от другого сотрудника.
export function assertExpectedActor(request: ActorRequest, actor: Actor) {
  const expected = request.headers['x-tyaga-actor'];
  if (expected !== undefined && expected !== encodeURIComponent(actor.id)) {
    throw new UnauthorizedException('Сотрудник изменился. Войдите заново');
  }
}

// Проверяем роль до разбора и буферизации загружаемого документа.
@Injectable()
export class MechanicGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    return context.switchToHttp().getRequest<ActorRequest>().actor?.role === 'mechanic';
  }
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly garage: GarageService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<ActorRequest>();
    const sessionId = readSessionId(request.headers.cookie);
    const actor = sessionId ? await this.garage.actorBySession(sessionId) : null;
    if (!actor) {
      throw new UnauthorizedException('Войдите в систему');
    }
    assertExpectedActor(request, actor);
    request.actor = actor;
    return true;
  }
}
