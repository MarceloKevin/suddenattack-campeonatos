import '../../config/zod-locale';
import { presignUploadSchema } from './dto/upload.dto';
import { notReferencedSql, UPLOAD_URL_COLUMNS } from './upload-references';
import { formatMegabytes, matchesImageSignature, UPLOAD_MAX_BYTES } from './upload-rules';

const bytes = (...values: number[]) => Uint8Array.from(values);
const asciiBytes = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));

describe('matchesImageSignature', () => {
  const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13);
  const jpeg = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10);
  const webp = asciiBytes('RIFF\u0000\u0000\u0000\u0000WEBP');

  it.each([
    ['image/png', png, true],
    ['image/jpeg', jpeg, true],
    ['image/webp', webp, true],
    ['image/png', jpeg, false],
    ['image/jpeg', asciiBytes('<html><body>'), false],
    ['image/webp', asciiBytes('RIFF....WAVE'), false],
    ['image/gif', asciiBytes('GIF89a......'), false],
  ])('%s com o conteúdo informado: %s', (mime, content, expected) => {
    expect(matchesImageSignature(mime, content as Uint8Array)).toBe(expected);
  });
});

describe('presignUploadSchema', () => {
  it('aceita PNG, JPEG e WebP dentro do limite do kind', () => {
    expect(
      presignUploadSchema.parse({ kind: 'avatar', mimeType: 'image/webp', size: 2 * 1024 * 1024 }),
    ).toEqual({ kind: 'avatar', mimeType: 'image/webp', size: 2 * 1024 * 1024 });
  });

  it.each([
    ['avatar', 2 * 1024 * 1024 + 1, 'A imagem pode ter no máximo 2 MB.'],
    ['banner', 5 * 1024 * 1024 + 1, 'A imagem pode ter no máximo 5 MB.'],
    ['feed_image', 8 * 1024 * 1024 + 1, 'A imagem pode ter no máximo 8 MB.'],
    ['match_evidence', 9 * 1024 * 1024, 'A imagem pode ter no máximo 8 MB.'],
  ])('recusa %s com %i bytes', (kind, size, message) => {
    const result = presignUploadSchema.safeParse({ kind, mimeType: 'image/png', size });
    expect(result.error?.issues[0]).toMatchObject({ path: ['size'], message });
  });

  it.each([
    [{ kind: 'avatar', mimeType: 'image/gif', size: 10 }, 'Envie uma imagem PNG, JPEG ou WebP.'],
    [
      { kind: 'avatar', mimeType: 'image/svg+xml', size: 10 },
      'Envie uma imagem PNG, JPEG ou WebP.',
    ],
    [{ kind: 'avatar', mimeType: 'image/png', size: 0 }, 'O arquivo está vazio.'],
  ])('recusa %o', (input, message) => {
    expect(presignUploadSchema.safeParse(input).error?.issues[0]?.message).toBe(message);
  });

  it('recusa kind desconhecido', () => {
    expect(
      presignUploadSchema.safeParse({ kind: 'video', mimeType: 'image/png', size: 10 }).success,
    ).toBe(false);
  });
});

describe('limites e referências', () => {
  it('limites pedidos: avatar 2 MB, banner 5 MB, feed/evidência 8 MB', () => {
    expect(formatMegabytes(UPLOAD_MAX_BYTES.avatar)).toBe('2 MB');
    expect(formatMegabytes(UPLOAD_MAX_BYTES.banner)).toBe('5 MB');
    expect(formatMegabytes(UPLOAD_MAX_BYTES.feed_image)).toBe('8 MB');
    expect(formatMegabytes(UPLOAD_MAX_BYTES.match_evidence)).toBe('8 MB');
    expect(formatMegabytes(1.5 * 1024 * 1024)).toBe('1,5 MB');
  });

  it('a condição de órfão cobre todas as colunas registradas', () => {
    const sql = notReferencedSql('u');
    for (const { table, column } of UPLOAD_URL_COLUMNS) {
      expect(sql).toContain(`FROM "${table}" ref WHERE ref."${column}" = u.url`);
    }
  });
});
