import type { Area } from 'react-easy-crop';

const createImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image));
    image.addEventListener('error', (error) => reject(error));
    image.crossOrigin = 'anonymous';
    image.src = url;
  });

/**
 * Gera um data URL JPEG a partir da área cortada (react-easy-crop).
 * A área pode ultrapassar a imagem (zoom < 1); o excedente é preenchido com `background`.
 */
export async function getCroppedImageDataUrl(
  imageSrc: string,
  pixelCrop: Area,
  options?: { maxWidth?: number; quality?: number; background?: string }
): Promise<string> {
  const image = await createImage(imageSrc);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas não disponível');

  const maxWidth = options?.maxWidth ?? 1600;
  const scale = Math.min(1, maxWidth / pixelCrop.width);
  const outputWidth = Math.max(1, Math.round(pixelCrop.width * scale));
  const outputHeight = Math.max(1, Math.round(pixelCrop.height * scale));

  canvas.width = outputWidth;
  canvas.height = outputHeight;

  ctx.fillStyle = options?.background ?? '#0B0F15';
  ctx.fillRect(0, 0, outputWidth, outputHeight);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    image,
    -pixelCrop.x * scale,
    -pixelCrop.y * scale,
    image.naturalWidth * scale,
    image.naturalHeight * scale
  );

  return canvas.toDataURL('image/jpeg', options?.quality ?? 0.9);
}
