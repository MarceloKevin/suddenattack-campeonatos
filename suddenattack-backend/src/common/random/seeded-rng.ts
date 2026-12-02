import { createHash } from 'node:crypto';

export const SEEDED_RNG_ALGORITHM = 'sha256-ctr';

const BYTES_PER_DRAW = 7; // 53 bits: a precisão inteira de um double
const DRAWS_PER_BLOCK = Math.floor(32 / BYTES_PER_DRAW);

/**
 * Gerador determinístico a partir de uma semente secreta: SHA-256(semente ‖ contador) em modo
 * contador, 53 bits por número em [0, 1). A mesma semente reproduz a mesma sequência, então
 * gravar a semente no AuditLog permite auditar um sorteio.
 */
export function seededRandom(seedHex: string): () => number {
  if (!/^[0-9a-f]{32,}$/i.test(seedHex)) {
    throw new Error('A semente precisa ter ao menos 128 bits em hexadecimal.');
  }
  const seed = Buffer.from(seedHex, 'hex');
  let counter = 0;
  let block = Buffer.alloc(0);
  let offset = DRAWS_PER_BLOCK;

  return () => {
    if (offset >= DRAWS_PER_BLOCK) {
      const counterBytes = Buffer.alloc(8);
      counterBytes.writeBigUInt64BE(BigInt(counter));
      counter += 1;
      block = createHash('sha256').update(seed).update(counterBytes).digest();
      offset = 0;
    }
    const start = offset * BYTES_PER_DRAW;
    offset += 1;
    // 7 bytes = 56 bits; descarta 3 para ficar com 53.
    const value = block.readUIntBE(start, 6) * 2 ** 8 + (block[start + 6] ?? 0);
    return Math.floor(value / 8) / 2 ** 53;
  };
}
