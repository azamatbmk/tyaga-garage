import { ValidationPipe, type INestApplication } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';

export function configureApi(app: INestApplication) {
  app.setGlobalPrefix('api');
  // Интерфейс работает через same-origin rewrite Next.js.
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'POST' || req.method === 'PATCH') {
      const site = req.get('Sec-Fetch-Site');
      if (site && site !== 'same-origin' && site !== 'none') {
        return res.status(403).json({ message: 'Запрос с другого сайта запрещён' });
      }
      if (
        !req.is('application/json') &&
        !(
          req.method === 'POST' &&
          /^\/api\/fleet\/[^/]+\/inspection\/?$/.test(req.path) &&
          req.is('multipart/form-data') &&
          req.get('X-Tyaga-Actor')
        ) &&
        (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0)
      ) {
        return res.status(415).json({ message: 'Ожидается JSON' });
      }
    }
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
}
