import {
  MIX_TEAM_SIZE,
  TournamentPlayerEntry,
  TournamentTeamRef,
  getConfirmedPlayers,
} from '../types';

export interface MixDrawResult {
  teams: TournamentTeamRef[];
  /** userId → id do time sorteado */
  assignment: Map<string, string>;
  leftOut: number;
}

/** Embaralha os aprovados e forma times completos de MIX_TEAM_SIZE; o resto fica sem time */
export const drawMixTeamsFrom = (
  tournamentId: string,
  entries: TournamentPlayerEntry[] | undefined,
  drawnAt: string,
  random: () => number = Math.random
): MixDrawResult => {
  const shuffled = [...getConfirmedPlayers(entries)];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const teamCount = Math.floor(shuffled.length / MIX_TEAM_SIZE);
  const assignment = new Map<string, string>();
  const teams: TournamentTeamRef[] = Array.from({ length: teamCount }, (_, idx) => {
    const id = `${tournamentId}-mix-${idx + 1}`;
    const players = shuffled.slice(idx * MIX_TEAM_SIZE, (idx + 1) * MIX_TEAM_SIZE);
    players.forEach((p) => assignment.set(p.userId, id));
    return {
      id,
      name: `MIX #${idx + 1}`,
      tag: `MIX${idx + 1}`,
      logo: '🎲',
      playersCount: players.length,
      registeredAt: drawnAt,
      confirmed: true,
      seed: idx + 1,
      lineupPlayerIds: players.map((p) => p.userId),
      reservePlayerIds: [],
    };
  });

  return { teams, assignment, leftOut: shuffled.length - teamCount * MIX_TEAM_SIZE };
};
