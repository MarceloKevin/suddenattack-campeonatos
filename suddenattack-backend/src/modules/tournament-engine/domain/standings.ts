/** Pontuação da fase de grupos (a mesma dos mocks do frontend: vitória 3, empate 1). */
export const GROUP_POINTS = { win: 3, draw: 1, loss: 0 } as const;

export interface StandingEntry {
  entryId: string;
  /** Desempate final, para a ordem ser estável. */
  name: string;
}

export interface StandingMatch {
  team1EntryId: string | null;
  team2EntryId: string | null;
  team1Score: number;
  team2Score: number;
  winnerEntryId: string | null;
  status: 'SCHEDULED' | 'LIVE' | 'COMPLETED';
  isBye: boolean;
}

/** Partida do engine no formato da classificação. */
export const toStandingMatch = (m: {
  team1: string | null;
  team2: string | null;
  team1Score: number;
  team2Score: number;
  winner: string | null;
  status: StandingMatch['status'];
  isBye: boolean;
}): StandingMatch => ({
  team1EntryId: m.team1,
  team2EntryId: m.team2,
  team1Score: m.team1Score,
  team2Score: m.team2Score,
  winnerEntryId: m.winner,
  status: m.status,
  isBye: m.isBye,
});

export interface StandingRow {
  entryId: string;
  position: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  /** Placar das partidas (rounds no MD1). */
  roundsFor: number;
  roundsAgainst: number;
  roundDiff: number;
  points: number;
  /** Dentro da zona de classificação (posição ≤ qualifyPerGroup). */
  qualifies: boolean;
}

/**
 * Classificação de um grupo a partir das partidas concluídas. Ordem: pontos, saldo de rounds,
 * rounds pró (como o GroupStandingsTable do frontend), depois vitórias e nome.
 */
export function computeGroupStandings(
  entries: readonly StandingEntry[],
  matches: readonly StandingMatch[],
  qualifyPerGroup: number,
): StandingRow[] {
  const rows = new Map(
    entries.map((e) => [
      e.entryId,
      {
        entryId: e.entryId,
        name: e.name,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        roundsFor: 0,
        roundsAgainst: 0,
      },
    ]),
  );

  for (const match of matches) {
    if (match.status !== 'COMPLETED' || match.isBye) continue;
    const home = match.team1EntryId ? rows.get(match.team1EntryId) : undefined;
    const away = match.team2EntryId ? rows.get(match.team2EntryId) : undefined;
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;
    home.roundsFor += match.team1Score;
    home.roundsAgainst += match.team2Score;
    away.roundsFor += match.team2Score;
    away.roundsAgainst += match.team1Score;

    if (match.winnerEntryId === home.entryId) {
      home.wins += 1;
      away.losses += 1;
    } else if (match.winnerEntryId === away.entryId) {
      away.wins += 1;
      home.losses += 1;
    } else {
      home.draws += 1;
      away.draws += 1;
    }
  }

  return [...rows.values()]
    .map((r) => ({
      ...r,
      roundDiff: r.roundsFor - r.roundsAgainst,
      points:
        r.wins * GROUP_POINTS.win + r.draws * GROUP_POINTS.draw + r.losses * GROUP_POINTS.loss,
    }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.roundDiff - a.roundDiff ||
        b.roundsFor - a.roundsFor ||
        b.wins - a.wins ||
        a.name.localeCompare(b.name, 'pt-BR'),
    )
    .map(({ name: _name, ...row }, index) => ({
      ...row,
      position: index + 1,
      qualifies: index < qualifyPerGroup,
    }));
}
