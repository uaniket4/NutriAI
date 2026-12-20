export const MAX_SOURCE_IMAGE_BYTES = 20 * 1024 * 1024;
// Base64 inflates this ~4/3; 800 KiB keeps the JSON body near 1.09 MB, safely
// below the ~1.4 MB request size where the Supabase gateway starts failing.
export const MAX_RECOGNITION_IMAGE_BYTES = 800 * 1024;

const allowedImageMimeTypes = new Set([
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export type ImageAssetMetadata = {
  uri: string;
  mimeType: string | null;
  fileSize: number | null;
  width: number;
  height: number;
};

export type ImageValidationError = 'invalid' | 'unsupported' | 'too_large';

export function validateImageAssetMetadata(
  asset: ImageAssetMetadata,
): ImageValidationError | null {
  if (
    asset.uri.trim().length === 0
    || !Number.isFinite(asset.width)
    || !Number.isFinite(asset.height)
    || asset.width < 1
    || asset.height < 1
  ) {
    return 'invalid';
  }

  if (
    asset.mimeType !== null
    && !allowedImageMimeTypes.has(asset.mimeType.toLowerCase())
  ) {
    return 'unsupported';
  }

  if (
    asset.fileSize !== null
    && (!Number.isFinite(asset.fileSize) || asset.fileSize < 1 || asset.fileSize > MAX_SOURCE_IMAGE_BYTES)
  ) {
    return 'too_large';
  }

  return null;
}

export function getBase64ByteLength(value: string): number | null {
  if (value.length === 0 || value.length % 4 !== 0) return null;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return null;
  }

  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  return (value.length / 4) * 3 - padding;
}

export function validateJpegBase64(value: string): ImageValidationError | null {
  const byteLength = getBase64ByteLength(value);
  if (byteLength === null || byteLength < 4 || !value.startsWith('/9j/')) return 'invalid';
  if (byteLength > MAX_RECOGNITION_IMAGE_BYTES) return 'too_large';
  return null;
}
