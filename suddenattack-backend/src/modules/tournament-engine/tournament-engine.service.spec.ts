import { expectAppError } from '../teams/test-helpers';
import { MAPS_TO_WIN } from './domain/score';
import { actions, admin, createFakePrisma, NOW, SEED } from './test-helpers';

type Fake = ReturnType<typeof createFakePrisma>;
type Row = Record<string, unknown>;

const playable = (fake: Fake) =>
  [...fake.state.matches]
    .filter((m) => m.status !== 'COMPLETED' && m.team1EntryId && m.team2EntryId)
    .sort((a, b) => (a.matchNumber as number) - (b.matchNumber as number));

const scoreFor = (match: Row, winner: 'TEAM1' | 'TEAM2') => {
  const maps = MAPS_TO_WIN[match.format as 'MD1' | 'MD3' | 'MD5'];
  const [w, l] = maps === null ? [13, 4] : [maps, 0];
  return winner === 'TEAM1' ? { score1: w, score2: l, winner } : { score1: l, score2: w, winner };
};

/** Joga as partidas disponíveis (vence o time 1) até `limit` ou até acabar. */
async function playThrough(fake: Fake, limit = Infinity) {
  for (let played = 0; played < limit; played += 1) {
    const match = playable(fake)[0];
    if (!match) return;
    await fake.service.setResult(admin, 't1', match.id as string, scoreFor(match, 'TEAM1'));
  }
}

const byRound = (fake: Fake, round: string) => fake.state.matches.filter((m) => m.round === round);

describe('TournamentEngineService', () => {
  describe('generateBracket (sem grupos)', () => {
    it('cria a chave com links do banco, BYEs resolvidos e audita a semente', async () => {
      const fake = createFakePrisma({ entries: 3 });
      await fake.service.generateBracket(admin, 't1', false);

      expect(fake.prisma.$queryRaw).toHaveBeenCalled();
      expect(fake.state.matches).toHaveLength(3);
      const [bye] = byRound(fake, 'SEMIFINAL').filter((m) => m.isBye);
      const final = byRound(fake, 'FINAL')[0]!;
      expect(bye).toMatchObject({ status: 'COMPLETED', nextMatchId: final.id });
      expect([final.team1EntryId, final.team2EntryId]).toContain(bye!.winnerEntryId);
      expect(final.scheduledAt).toEqual(new Date('2026-11-11T21:00:00.000Z'));
      expect(fake.state.audits).toEqual([
        expect.objectContaining({
          action: 'tournament.bracket_generated',
          metadata: expect.objectContaining({
            seed: SEED,
            force: false,
            discardedPlayedMatches: 0,
          }) as unknown,
        }),
      ]);
    });

    it('seeds definidas entram primeiro (BYE para o seed 1)', async () => {
      const fake = createFakePrisma({ entries: 3 });
      fake.state.entries[2]!.seed = 1;
      await fake.service.generateBracket(admin, 't1', false);
      const bye = fake.state.matches.find((m) => m.isBye)!;
      expect(bye.winnerEntryId).toBe('e3');
    });

    it('dupla eliminação liga o perdedor à chave inferior', async () => {
      const fake = createFakePrisma({ entries: 4, tournament: { structure: 'double_elim' } });
      await fake.service.generateBracket(admin, 't1', false);
      const lb1 = byRound(fake, 'LB_R1')[0]!;
      expect(byRound(fake, 'SEMIFINAL').every((m) => m.loserNextMatchId === lb1.id)).toBe(true);
      expect(byRound(fake, 'GRAND_FINAL')).toHaveLength(1);
    });

    it('com partidas jogadas exige force; force descarta e registra', async () => {
      const fake = createFakePrisma({ entries: 4 });
      await fake.service.generateBracket(admin, 't1', false);
      await playThrough(fake, 1);
      await expectAppError(
        fake.service.generateBracket(admin, 't1', false),
        'ENGINE_HAS_PLAYED_MATCHES',
      );
      await fake.service.generateBracket(admin, 't1', true);
      expect(fake.state.matches.every((m) => m.status === 'SCHEDULED')).toBe(true);
      expect(fake.state.audits.at(-1)!.metadata).toMatchObject({
        force: true,
        discardedPlayedMatches: 1,
      });
    });

    it('erros: torneio inexistente, fora de open/active, poucos times, MIX sem sorteio, > 16', async () => {
      const missing = createFakePrisma();
      missing.state.tournament.id = 'other';
      await expectAppError(
        missing.service.generateBracket(admin, 't1', false),
        'TOURNAMENT_NOT_FOUND',
      );

      for (const status of ['draft', 'finished']) {
        const fake = createFakePrisma({ tournament: { status } });
        await expectAppError(
          fake.service.generateBracket(admin, 't1', false),
          'ENGINE_TABLE_LOCKED',
        );
      }
      await expectAppError(
        createFakePrisma({ entries: 1 }).service.generateBracket(admin, 't1', false),
        'TOURNAMENT_NOT_ENOUGH_TEAMS',
      );
      await expectAppError(
        createFakePrisma({
          entries: 0,
          tournament: { structure: 'mix_single_elim' },
        }).service.generateBracket(admin, 't1', false),
        'ENGINE_MIX_NOT_DRAWN',
        'Sorteie os times do MIX (aba Jogadores) antes de gerar a chave.',
      );
      await expectAppError(
        createFakePrisma({ entries: 17 }).service.generateBracket(admin, 't1', false),
        'ENGINE_BRACKET_TOO_LARGE',
        'A chave mata-mata suporta no máximo 16 times.',
      );
    });
  });

  describe('resultados e encerramento', () => {
    it('lança resultado, avança e só encerra o torneio no fim (resultados com pontos)', async () => {
      const fake = createFakePrisma({ entries: 4 });
      await fake.service.generateBracket(admin, 't1', false);
      const [sf1] = byRound(fake, 'SEMIFINAL');

      await fake.service.setResult(admin, 't1', sf1!.id as string, scoreFor(sf1!, 'TEAM2'));
      expect(sf1).toMatchObject({ status: 'COMPLETED', team1Score: 0, team2Score: 2, version: 1 });
      expect(sf1!.completedAt).toEqual(NOW);
      expect(byRound(fake, 'FINAL')[0]!.team1EntryId).toBe(sf1!.team2EntryId);
      expect(fake.state.tournament.status).toBe('active');

      await playThrough(fake);
      const final = byRound(fake, 'FINAL')[0]!;
      expect(fake.state.tournament).toMatchObject({
        status: 'finished',
        championEntryId: final.winnerEntryId,
      });
      expect(
        fake.state.results
          .map((r) => [r.placement, r.points])
          .sort((a, b) => Number(a[0]) - Number(b[0])),
      ).toEqual([
        [1, 100],
        [2, 60],
        [3, 30],
        [3, 30],
      ]);
      expect(actions(fake.state)).toEqual([
        'tournament.bracket_generated',
        'match.result_set',
        'match.result_set',
        'match.result_set',
        'tournament.finished',
      ]);
    });

    it('corrigir a final de um torneio encerrado recalcula o campeão; reabrir volta para active', async () => {
      const fake = createFakePrisma({ entries: 2 });
      await fake.service.generateBracket(admin, 't1', false);
      await playThrough(fake);
      const final = fake.state.matches[0]!;
      expect(fake.state.tournament.championEntryId).toBe(final.team1EntryId);

      await fake.service.setResult(admin, 't1', final.id as string, scoreFor(final, 'TEAM2'));
      expect(fake.state.tournament).toMatchObject({
        status: 'finished',
        championEntryId: final.team2EntryId,
      });

      fake.state.tournament.status = 'finished';
      await fake.service.reopen(admin, 't1', final.id as string);
      expect(fake.state.tournament).toMatchObject({ status: 'active', championEntryId: null });
      expect(fake.state.results).toEqual([]);
      expect(final).toMatchObject({ status: 'SCHEDULED', winnerEntryId: null });
      expect(actions(fake.state).slice(-2)).toEqual(['match.reopened', 'tournament.reopened']);
    });

    it('W.O. e validação de placar pelo formato', async () => {
      const fake = createFakePrisma({ entries: 4 });
      await fake.service.generateBracket(admin, 't1', false);
      const [sf1, sf2] = byRound(fake, 'SEMIFINAL');
      await expectAppError(
        fake.service.setResult(admin, 't1', sf1!.id as string, {
          score1: 13,
          score2: 2,
          winner: 'TEAM1',
        }),
        'MATCH_INVALID_SCORE',
        'Em MD3 o placar é em mapas: o vencedor fica com 2 e o perdedor com 0 ou 1.',
      );
      await expectAppError(
        fake.service.setResult(admin, 't1', sf1!.id as string, {
          score1: 1,
          score2: 1,
          winner: 'TEAM1',
        }),
        'MATCH_DRAW_NOT_ALLOWED',
      );
      await fake.service.setResult(admin, 't1', sf2!.id as string, {
        score1: 0,
        score2: 0,
        winner: 'TEAM1',
        wo: true,
      });
      expect(sf2).toMatchObject({ wo: true, team1Score: 1, team2Score: 0 });
    });

    it('erros: torneio não iniciado, partida inexistente, sem confronto, correção bloqueada', async () => {
      const open = createFakePrisma({ tournament: { status: 'open' } });
      await open.service.generateBracket(admin, 't1', false);
      await expectAppError(
        open.service.setResult(admin, 't1', open.state.matches[0]!.id as string, {
          score1: 2,
          score2: 0,
          winner: 'TEAM1',
        }),
        'MATCH_TOURNAMENT_NOT_ACTIVE',
      );

      const fake = createFakePrisma({ entries: 4 });
      await fake.service.generateBracket(admin, 't1', false);
      await expectAppError(
        fake.service.setResult(admin, 't1', 'nope', { score1: 2, score2: 0, winner: 'TEAM1' }),
        'MATCH_NOT_FOUND',
      );
      const final = byRound(fake, 'FINAL')[0]!;
      await expectAppError(
        fake.service.setResult(admin, 't1', final.id as string, {
          score1: 3,
          score2: 0,
          winner: 'TEAM1',
        }),
        'MATCH_TEAMS_UNDEFINED',
      );
      await playThrough(fake);
      await expectAppError(
        fake.service.reopen(admin, 't1', byRound(fake, 'SEMIFINAL')[0]!.id as string),
        'MATCH_REOPEN_BLOCKED',
      );
      await expectAppError(fake.service.reopen(admin, 't1', 'nope'), 'MATCH_NOT_FOUND');
    });
  });

  describe('grupos + mata-mata', () => {
    const groupsTournament = { structure: 'groups_single_elim', groupCount: 2, qualifyPerGroup: 2 };
    const oneQualifier = { ...groupsTournament, qualifyPerGroup: 1 };

    it('gera grupos sorteados, jogos e, ao fim dos grupos, o mata-mata pela classificação', async () => {
      const fake = createFakePrisma({ entries: 8, tournament: groupsTournament });
      await fake.service.generateGroups(admin, 't1', false);

      expect(fake.state.groups.map((g) => [g.name, g.teams.length])).toEqual([
        ['GRUPO A', 4],
        ['GRUPO B', 4],
      ]);
      const groupGames = fake.state.matches.filter((m) => m.stage === 'GROUP');
      expect(groupGames).toHaveLength(12);
      expect(groupGames.every((m) => m.format === 'MD1' && m.groupId)).toBe(true);
      expect(fake.state.audits[0]).toMatchObject({
        action: 'tournament.groups_generated',
        metadata: { seed: SEED, algorithm: 'sha256-ctr+fisher-yates' },
      });

      await expectAppError(
        fake.service.generateBracket(admin, 't1', false),
        'ENGINE_GROUPS_INCOMPLETE',
      );
      await playThrough(fake, 12);
      const knockout = fake.state.matches.filter((m) => m.stage === 'BRACKET');
      expect(knockout).toHaveLength(3);
      expect(Math.min(...knockout.map((m) => m.matchNumber as number))).toBe(13);
      const groupOf = (entryId: unknown) =>
        fake.state.groups.find((g) => g.teams.some((t) => t.entryId === entryId))!.id;
      for (const sf of byRound(fake, 'SEMIFINAL')) {
        expect(groupOf(sf.team1EntryId)).not.toBe(groupOf(sf.team2EntryId));
      }

      await playThrough(fake);
      expect(fake.state.tournament.status).toBe('finished');
      // 4 no mata-mata (1, 2, 3, 3) + 3º e 4º de cada grupo.
      expect(
        fake.state.results.map((r) => r.placement).sort((a, b) => Number(a) - Number(b)),
      ).toEqual([1, 2, 3, 3, 5, 5, 7, 7]);
    });

    it('corrigir grupo apaga e regera o mata-mata ainda não jogado; jogado → bloqueado', async () => {
      const fake = createFakePrisma({ entries: 4, tournament: oneQualifier });
      await fake.service.generateGroups(admin, 't1', false);
      await playThrough(fake, 2);
      const firstGroupGame = fake.state.matches.find((m) => m.stage === 'GROUP')!;
      expect(fake.state.matches.some((m) => m.stage === 'BRACKET')).toBe(true);

      await fake.service.setResult(
        admin,
        't1',
        firstGroupGame.id as string,
        scoreFor(firstGroupGame, 'TEAM2'),
      );
      expect(fake.state.matches.filter((m) => m.stage === 'BRACKET')).toHaveLength(1);

      await fake.service.reopen(admin, 't1', firstGroupGame.id as string);
      expect(fake.state.matches.some((m) => m.stage === 'BRACKET')).toBe(false);
      await playThrough(fake, 1);
      await playThrough(fake, 1);
      expect(fake.state.tournament.status).toBe('finished');
      await expectAppError(
        fake.service.reopen(admin, 't1', firstGroupGame.id as string),
        'ENGINE_KNOCKOUT_LOCKED',
      );
    });

    it('bracket/generate com grupos regera a partir da classificação', async () => {
      const fake = createFakePrisma({ entries: 4, tournament: groupsTournament });
      await expectAppError(
        fake.service.generateBracket(admin, 't1', false),
        'ENGINE_GROUPS_MISSING',
      );
      await fake.service.generateGroups(admin, 't1', false);
      await playThrough(fake, 2);
      const before = fake.state.matches.filter((m) => m.stage === 'BRACKET').map((m) => m.id);
      await fake.service.generateBracket(admin, 't1', false);
      const after = fake.state.matches.filter((m) => m.stage === 'BRACKET');
      expect(after).toHaveLength(3);
      expect(after.map((m) => m.id)).not.toEqual(before);
      // Uma semifinal jogada: regerar exige force.
      await playThrough(fake, 1);
      await expectAppError(
        fake.service.generateBracket(admin, 't1', false),
        'ENGINE_HAS_PLAYED_MATCHES',
      );
      await fake.service.generateBracket(admin, 't1', true);
      expect(fake.state.tournament).toMatchObject({ championEntryId: null });
    });

    it('erros de grupos: estrutura sem grupos, times insuficientes, partidas jogadas', async () => {
      await expectAppError(
        createFakePrisma().service.generateGroups(admin, 't1', false),
        'ENGINE_NOT_GROUPS_STRUCTURE',
      );
      await expectAppError(
        createFakePrisma({
          entries: 5,
          tournament: { ...groupsTournament, groupCount: 3 },
        }).service.generateGroups(admin, 't1', false),
        'ENGINE_GROUPS_NOT_ENOUGH_TEAMS',
        'São necessários ao menos 6 times confirmados para 3 grupos.',
      );
      const fake = createFakePrisma({ entries: 4, tournament: groupsTournament });
      await fake.service.generateGroups(admin, 't1', false);
      await playThrough(fake, 1);
      await expectAppError(
        fake.service.generateGroups(admin, 't1', false),
        'ENGINE_HAS_PLAYED_MATCHES',
      );
      await fake.service.generateGroups(admin, 't1', true);
      expect(fake.state.matches.every((m) => m.status === 'SCHEDULED')).toBe(true);
    });
  });

  it('resetBracket e playedMatches (usados pelo sorteio do MIX)', async () => {
    const fake = createFakePrisma({ entries: 4 });
    await fake.service.generateBracket(admin, 't1', false);
    await playThrough(fake, 1);
    expect(await fake.service.playedMatches(fake.prisma as never, 't1')).toBe(1);
    await fake.service.resetBracket(fake.prisma as never, 't1');
    expect(fake.state.matches).toEqual([]);
  });
});
