import React from 'react';
import { Shuffle, Users } from 'lucide-react';
import { Tournament, getMixMaxPlayers } from '../../types';
import { isImageSrc } from '../profile/shared';

interface MixParticipantsProps {
  tournament: Tournament;
  currentUserId?: string;
}

export const MixParticipants: React.FC<MixParticipantsProps> = ({ tournament, currentUserId }) => {
  const entries = [...(tournament.playerEntries ?? [])].sort(
    (a, b) => Number(b.confirmed) - Number(a.confirmed)
  );
  const nicknameById = new Map(entries.map((p) => [p.userId, p.nickname]));
  const teams = tournament.registeredTeams;
  const approvedCount = entries.filter((p) => p.confirmed).length;

  return (
    <>
      {teams.length > 0 && (
        <>
          <div className="sa-td-teams-head">
            <span className="sa-td-teams-head__bar" aria-hidden />
            <h2 className="sa-td-teams-head__title font-display">TIMES SORTEADOS</h2>
          </div>
          <div className="sa-td-teams sa-td-teams--mix">
            {teams.map((team) => (
              <article key={team.id} className="sa-td-team sa-td-team--static">
                <div className="sa-td-team__logo" aria-hidden>
                  <span className="sa-td-team__logo-emoji">{team.logo}</span>
                </div>
                <div className="sa-td-team__body sa-td-team__body--wide">
                  <h3 className="sa-td-team__name font-display">{team.name}</h3>
                  <p className="sa-td-mix-roster">
                    {(team.lineupPlayerIds ?? [])
                      .map((id) => nicknameById.get(id) ?? id)
                      .join(' · ') || '—'}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      <div className="sa-td-teams-head">
        <span className="sa-td-teams-head__bar" aria-hidden />
        <h2 className="sa-td-teams-head__title font-display">
          JOGADORES INSCRITOS ({approvedCount}/{getMixMaxPlayers(tournament)} APROVADOS)
        </h2>
      </div>

      {entries.length > 0 ? (
        <div className="sa-td-teams">
          {entries.map((player) => (
            <article
              key={player.userId}
              className={`sa-td-team sa-td-team--static ${
                player.userId === currentUserId ? 'is-me' : ''
              }`}
            >
              <div className="sa-td-team__logo" aria-hidden>
                {isImageSrc(player.avatar) ? (
                  <img src={player.avatar} alt="" />
                ) : (
                  <span className="sa-td-team__logo-emoji">🎮</span>
                )}
              </div>
              <div className="sa-td-team__body">
                <h3 className="sa-td-team__name font-display">{player.nickname}</h3>
                <p className="sa-td-team__meta">
                  <span className="sa-td-team__players">
                    {player.mixTeamId
                      ? teams.find((t) => t.id === player.mixTeamId)?.name
                      : player.registeredAt || 'Inscrito'}
                  </span>
                </p>
              </div>
              <span
                className={`sa-td-team__status ${
                  player.confirmed ? 'sa-td-team__status--confirmed' : 'sa-td-team__status--pending'
                }`}
              >
                <span className="sa-td-team__status-dot" aria-hidden />
                {player.confirmed ? 'Aprovado' : 'Aguardando'}
              </span>
            </article>
          ))}
        </div>
      ) : (
        <div className="sa-td-empty">
          <Users aria-hidden />
          <h3 className="sa-td-empty__title font-display">NENHUM JOGADOR INSCRITO</h3>
          <p className="sa-td-empty__desc">
            Neste MIX a inscrição é individual. Os jogadores aprovados serão sorteados em times.
          </p>
        </div>
      )}

      {teams.length === 0 && approvedCount > 0 && (
        <p className="sa-td-mix-note">
          <Shuffle aria-hidden />
          Os times serão sorteados pela organização entre os jogadores aprovados.
        </p>
      )}
    </>
  );
};
