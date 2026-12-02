/**
 * Gera prisma/seed/frontend-mocks.json executando os módulos de mock do frontend.
 *
 *   npm run seed:sync-mocks [-- <caminho-do-frontend>]   (padrão: ../suddenattack-frontend)
 *
 * Os mocks importam imagens locais via Vite (`import logo from '../assets/x.png'`); aqui
 * esses imports viram a string `asset:<caminho relativo a src/>`, resolvida pelo seed.
 * Requer Node 22.15+ (module.registerHooks).
 */
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SNAPSHOT_VERSION, type FrontendMocksSnapshot } from '../prisma/seed/frontend-mocks.types';

const ASSET_EXTENSION = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
const OUTPUT = resolve(__dirname, '../prisma/seed/frontend-mocks.json');

async function main(): Promise<void> {
  const frontendDir = resolve(process.argv[2] ?? resolve(__dirname, '../../suddenattack-frontend'));
  const srcDir = resolve(frontendDir, 'src');

  registerHooks({
    load(url, context, nextLoad) {
      if (!ASSET_EXTENSION.test(url)) return nextLoad(url, context);
      const assetPath = relative(srcDir, fileURLToPath(url)).replaceAll('\\', '/');
      return {
        format: 'module',
        source: `export default ${JSON.stringify(`asset:${assetPath}`)};`,
        shortCircuit: true,
      };
    },
  });

  const load = async <T>(file: string): Promise<T> =>
    (await import(pathToFileURL(resolve(srcDir, file)).href)) as T;

  const data = await load<{
    MOCK_USERS: FrontendMocksSnapshot['users'];
    MOCK_TEAMS: FrontendMocksSnapshot['teams'];
    MOCK_TOURNAMENTS: FrontendMocksSnapshot['tournaments'];
    MOCK_MAPS: FrontendMocksSnapshot['maps'];
  }>('data/mockData.ts');
  const friends = await load<{
    MOCK_FRIENDS: FrontendMocksSnapshot['friends'];
    MOCK_CHAT_SEED: FrontendMocksSnapshot['chats'];
  }>('data/mockFriends.ts');
  const feed = await load<{ buildMockFeed: () => FrontendMocksSnapshot['feed'] }>(
    'data/mockFeed.ts',
  );

  const exportedAt = new Date();
  const snapshot: FrontendMocksSnapshot = {
    version: SNAPSHOT_VERSION,
    exportedAt: exportedAt.toISOString(),
    users: data.MOCK_USERS,
    teams: data.MOCK_TEAMS,
    tournaments: data.MOCK_TOURNAMENTS,
    maps: data.MOCK_MAPS,
    friends: friends.MOCK_FRIENDS,
    chats: friends.MOCK_CHAT_SEED,
    feed: feed.buildMockFeed(),
  };

  writeFileSync(OUTPUT, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(
    `Snapshot gravado em ${relative(process.cwd(), OUTPUT)}: ${snapshot.users.length} usuários, ` +
      `${snapshot.teams.length} times, ${snapshot.tournaments.length} torneios, ` +
      `${snapshot.feed.length} posts.`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
