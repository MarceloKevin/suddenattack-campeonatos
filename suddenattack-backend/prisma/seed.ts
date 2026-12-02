/**
 * Popula o banco com os dados mockados do frontend (prisma/seed/frontend-mocks.json).
 * Idempotente: limpa todas as tabelas e recria tudo numa única transação.
 *
 *   npm run db:seed        (= npx prisma db seed)
 */
import { hash } from '@node-rs/argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '../src/generated/prisma/client';
import { SNAPSHOT_VERSION, type FrontendMocksSnapshot } from './seed/frontend-mocks.types';
import { SEED_PASSWORD, seedDatabase } from './seed/seed-database';

config({ quiet: true });

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_ALLOW_PRODUCTION !== 'true') {
    throw new Error('O seed apaga todos os dados e não roda com NODE_ENV=production.');
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL não definida.');

  const raw = JSON.parse(readFileSync(resolve(__dirname, 'seed/frontend-mocks.json'), 'utf8')) as {
    version?: unknown;
  };
  if (raw.version !== SNAPSHOT_VERSION) {
    throw new Error(
      `frontend-mocks.json está na versão ${String(raw.version)}; esperado ${SNAPSHOT_VERSION}. ` +
        'Rode npm run seed:sync-mocks.',
    );
  }
  const snapshot = raw as FrontendMocksSnapshot;

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const passwordHash = await hash(SEED_PASSWORD);
    const warnings: string[] = [];
    const startedAt = Date.now();
    const summary = await prisma.$transaction(
      (tx) =>
        seedDatabase(tx, snapshot, {
          now: new Date(),
          passwordHash,
          warn: (message) => warnings.push(message),
        }),
      { maxWait: 10_000, timeout: 120_000 },
    );

    console.log(`Seed concluído em ${((Date.now() - startedAt) / 1000).toFixed(1)} s.`);
    console.table(summary);
    if (warnings.length > 0) {
      console.log(`Inconsistências dos mocks tratadas (${warnings.length}):`);
      for (const warning of warnings) console.log(`  - ${warning}`);
    }
    const admin = snapshot.users[0];
    console.log(
      `Login: ${admin?.email ?? '(primeiro usuário)'} (admin_master) ou qualquer outro usuário, ` +
        `senha "${SEED_PASSWORD}".`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
