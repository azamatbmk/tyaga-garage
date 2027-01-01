import { BadRequestException } from '@nestjs/common';

export const INSPECTION_LIMIT = 5 * 1024 * 1024;

export function inspectionMime(bytes: Buffer) {
  if (bytes.length > 0 && bytes.length <= INSPECTION_LIMIT) {
    if (
      bytes.subarray(0, 5).toString('ascii') === '%PDF-' &&
      bytes.subarray(-1024).includes('%%EOF')
    )
      return 'application/pdf';
    if (
      bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.subarray(-8).equals(Buffer.from('49454e44ae426082', 'hex'))
    )
      return 'image/png';
    if (
      bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) &&
      bytes.subarray(-2).equals(Buffer.from('ffd9', 'hex'))
    )
      return 'image/jpeg';
  }
  throw new BadRequestException('Нужен файл PDF, JPEG или PNG до 5 МБ');
}
