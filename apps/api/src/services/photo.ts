import sharp from 'sharp';
import { HttpError } from '../errors';

export async function processPhoto(input: Buffer, size: number): Promise<Buffer> {
  try {
    return await sharp(input)
      .rotate()
      .resize(size, size, { fit: 'cover', position: 'centre' })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new HttpError(400, 'Файл не является изображением');
  }
}
