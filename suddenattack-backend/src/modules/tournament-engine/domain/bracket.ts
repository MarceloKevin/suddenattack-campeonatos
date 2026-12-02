import { slotTeam, type EngineMatch, type MatchSlot } from './types';

export const bracketMatches = (matches: readonly EngineMatch[]) =>
  matches.filter((m) => m.stage === 'BRACKET');

export const hasBothTeams = (m: EngineMatch) => m.team1 !== null && m.team2 !== null;

interface Feeder {
  match: EngineMatch;
  takes: 'winner' | 'loser';
}

const slotKey = (matchId: string, slot: MatchSlot) => `${matchId}:${slot}`;

/** Quem alimenta cada vaga: inverso de next/loserNext. */
function feedersOf(matches: readonly EngineMatch[]): Map<string, Feeder> {
  const feeders = new Map<string, Feeder>();
  for (const match of matches) {
    if (match.next) {
      feeders.set(slotKey(match.next.matchId, match.next.slot), { match, takes: 'winner' });
    }
    if (match.loserNext) {
      feeders.set(slotKey(match.loserNext.matchId, match.loserNext.slot), {
        match,
        takes: 'loser',
      });
    }
  }
  return feeders;
}

/**
 * Uma vaga "morta" nunca vai receber time: BYE da primeira rodada (sem time e sem origem),
 * vencedor de uma partida sem ninguém, ou perdedor de uma partida de BYE (que não tem perdedor).
 */
function deadSlotChecker(matches: readonly EngineMatch[]) {
  const feeders = feedersOf(matches);
  const memo = new Map<string, boolean>();

  const isDead = (match: EngineMatch, slot: MatchSlot): boolean => {
    if (slotTeam(match, slot) !== null) return false;
    const key = slotKey(match.id, slot);
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const feeder = feeders.get(key);
    let dead: boolean;
    if (!feeder) {
      dead = true;
    } else if (feeder.takes === 'winner') {
      dead = isDead(feeder.match, 'TEAM1') && isDead(feeder.match, 'TEAM2');
    } else {
      dead = feeder.match.isBye || isDead(feeder.match, 'TEAM1') || isDead(feeder.match, 'TEAM2');
    }
    memo.set(key, dead);
    return dead;
  };
  return isDead;
}

export const placeInSlot = (
  matches: EngineMatch[],
  index: Map<string, number>,
  link: { matchId: string; slot: MatchSlot },
  entryId: string | null,
) => {
  const at = index.get(link.matchId);
  if (at === undefined) return;
  const target = matches[at]!;
  matches[at] =
    link.slot === 'TEAM1' ? { ...target, team1: entryId } : { ...target, team2: entryId };
};

export const indexById = (matches: readonly EngineMatch[]) =>
  new Map(matches.map((m, i) => [m.id, i]));

/**
 * Resolve os BYEs até estabilizar: partida com uma vaga morta e a outra preenchida é encerrada
 * (isBye) e o time avança; com as duas vagas mortas, é encerrada sem vencedor.
 */
export function resolveByes(input: readonly EngineMatch[]): EngineMatch[] {
  const matches = [...input];
  const index = indexById(matches);
  let changed = true;
  while (changed) {
    changed = false;
    const isDead = deadSlotChecker(matches);
    for (const [i, match] of matches.entries()) {
      if (match.stage !== 'BRACKET' || match.status === 'COMPLETED') continue;
      const dead1 = isDead(match, 'TEAM1');
      const dead2 = isDead(match, 'TEAM2');
      if (!dead1 && !dead2) continue;
      if (!dead1 || !dead2) {
        const alive: MatchSlot = dead1 ? 'TEAM2' : 'TEAM1';
        if (slotTeam(match, alive) === null) continue;
      }
      const winner = dead1 && dead2 ? null : slotTeam(match, dead1 ? 'TEAM2' : 'TEAM1');
      matches[i] = { ...match, status: 'COMPLETED', isBye: true, winner };
      if (winner && match.next) placeInSlot(matches, index, match.next, winner);
      changed = true;
      break;
    }
  }
  return matches;
}

/** Partida decisiva: grande final (dupla eliminação) ou final da chave superior. */
export function decisiveMatch(matches: readonly EngineMatch[]): EngineMatch | undefined {
  const bracket = bracketMatches(matches);
  return (
    bracket.find((m) => m.round === 'GRAND_FINAL') ??
    bracket.find((m) => m.round === 'FINAL' && m.bracketSide === 'winners')
  );
}

/**
 * Porta de isBracketFullyFilled: todas as partidas com os dois lados definidos estão
 * encerradas e a decisiva tem vencedor.
 */
export function isBracketComplete(matches: readonly EngineMatch[]): boolean {
  const bracket = bracketMatches(matches);
  const playable = bracket.filter(hasBothTeams);
  const decisive = decisiveMatch(matches);
  if (playable.length === 0 || !decisive || !hasBothTeams(decisive)) return false;
  if (decisive.status !== 'COMPLETED' || !decisive.winner) return false;
  return playable.every((m) => m.status === 'COMPLETED');
}

/** Campeão só existe com a chave completa. */
export const bracketChampion = (matches: readonly EngineMatch[]): string | null =>
  isBracketComplete(matches) ? (decisiveMatch(matches)?.winner ?? null) : null;

export const loserOf = (match: EngineMatch): string | null => {
  if (!match.winner || !hasBothTeams(match)) return null;
  return match.winner === match.team1 ? match.team2 : match.team1;
};
