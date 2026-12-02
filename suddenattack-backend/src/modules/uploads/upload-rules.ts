import type { UploadKind } from '../../generated/prisma/client';

export const UPLOAD_KINDS = [
  'avatar',
  'banner',
  'team_logo',
  'team_banner',
  'tournament_banner',
  'map_image',
  'feed_image',
  'match_evidence',
  'report_evidence',
] as const satisfies readonly UploadKind[];

const MB = 1024 * 1024;

export const UPLOAD_MAX_BYTES: Record<UploadKind, number> = {
  avatar: 2 * MB,
  team_logo: 2 * MB,
  banner: 5 * MB,
  team_banner: 5 * MB,
  tournament_banner: 5 * MB,
  map_image: 5 * MB,
  feed_image: 8 * MB,
  match_evidence: 8 * MB,
  report_evidence: 8 * MB,
};

export const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

export const EXTENSION_BY_MIME: Record<AllowedMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Validade da URL de envio. */
export const PRESIGN_TTL_SECONDS = 5 * 60;

/** Upload sem uso há mais que isso é apagado pelo job diário. */
export const ORPHAN_MAX_AGE_HOURS = 24;

export const formatMegabytes = (bytes: number): string =>
  `${Number((bytes / MB).toFixed(1)).toLocaleString('pt-BR')} MB`;

/** Bytes necessários para identificar o formato pelo conteúdo. */
export const SIGNATURE_LENGTH = 12;

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0): boolean =>
  signature.every((byte, i) => bytes[offset + i] === byte);

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** Confere a assinatura ("magic bytes") do arquivo com o tipo declarado. */
export function matchesImageSignature(mimeType: string, bytes: Uint8Array): boolean {
  switch (mimeType) {
    case 'image/png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case 'image/webp':
      return startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8);
    default:
      return false;
  }
}
