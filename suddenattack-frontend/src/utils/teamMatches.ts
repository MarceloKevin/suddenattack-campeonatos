import { RecentMatch, Team, Tournament } from '../types';
import type { TeamMatchView } from '../components/team/shared';
import { getTournamentMatches, phaseLabel } from './matchHelpers';

/**
 * Partidas do time em todos os torneios (fase de grupos + mata-mata).
 * Sem partidas em torneios, o próprio time usa o histórico de partidas recentes do usuário.
 */
export const buildTeamMatches = (
  team: Team,
  tournaments: Tournament[],
  recentMatches: RecentMatch[],
  isOwnTeam: boolean
): TeamMatchView[] => {
  const fromTournaments = tournaments.flatMap((tournament) =>
    getTournamentMatches(tournament)
      .filter((match) => match.team1.id === team.id || match.team2.id === team.id)
      .map((match): TeamMatchView => {
        const isTeam1 = match.team1.id === team.id;
        const me = isTeam1 ? match.team1 : match.team2;
        const opponent = isTeam1 ? match.team2 : match.team1;
        const result =
          match.status !== 'COMPLETED'
            ? null
            : me.isWinner
              ? 'VITÓRIA'
              : opponent.isWinner
                ? 'DERROTA'
                : null;

        return {
          id: `${tournament.id}-${match.id}`,
          tournamentName: tournament.name,
          tournamentId: tournament.id,
          matchId: match.id,
          opponent: { name: opponent.name, tag: opponent.tag, logo: opponent.logo },
          result,
          myScore: me.score,
          opponentScore: opponent.score,
          map:
            match.map ||
            match.playedMaps
              ?.filter((m) => m.status === 'PICKED')
              .map((m) => m.map)
              .join(' · ') ||
            '—',
          date: match.date || '—',
          status: match.status,
          phase: phaseLabel(match.phase),
        };
      })
  );

  if (fromTournaments.length > 0) return fromTournaments;
  if (!isOwnTeam) return [];

  return recentMatches.map((match) => ({
    id: match.id,
    tournamentName: match.tournamentName,
    tournamentId: match.tournamentId,
    matchId: match.matchId || match.id,
    opponent: match.opponent,
    result: match.result,
    myScore: match.myScore,
    opponentScore: match.opponentScore,
    map: match.map,
    date: match.date,
    status: 'COMPLETED' as const,
    phase: undefined,
  }));
};
