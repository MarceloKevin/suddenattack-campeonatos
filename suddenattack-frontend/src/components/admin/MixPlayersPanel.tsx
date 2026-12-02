import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Shuffle, Trash2, UserPlus, Users } from 'lucide-react';
import {
  MIX_TEAM_SIZE,
  Tournament,
  TournamentPlayerEntry,
  TournamentTeamRef,
  User,
  getConfirmedPlayers,
  getMixMaxPlayers,
} from '../../types';
import { Avatar } from '../ui/Avatar';
import { AdminListSearch, matchesQuery } from './AdminListSearch';

interface MixPlayersPanelProps {
  tournament: Tournament;
  users: User[];
  onChange: (data: { playerEntries: TournamentPlayerEntry[]; registeredTeams?: TournamentTeamRef[] }) => void;
  onDraw: () => { ok: boolean; message?: string };
  flash: (type: 'ok' | 'err', text: string) => void;
}

const formatDateTime = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const MixPlayersPanel: React.FC<MixPlayersPanelProps> = ({
  tournament,
  users,
  onChange,
  onDraw,
  flash,
}) => {
  const [userToAdd, setUserToAdd] = useState('');
  const [pendingQuery, setPendingQuery] = useState('');
  const [approvedQuery, setApprovedQuery] = useState('');

  const entries = tournament.playerEntries ?? [];
  const pending = entries.filter((p) => !p.confirmed);
  const approved = getConfirmedPlayers(entries);
  const maxPlayers = getMixMaxPlayers(tournament);
  const mixTeams = tournament.registeredTeams;
  const teamName = (teamId?: string) => mixTeams.find((t) => t.id === teamId)?.name;
  const playerById = useMemo(() => new Map(entries.map((p) => [p.userId, p])), [entries]);

  const availableUsers = useMemo(
    () =>
      users
        .filter((u) => u.accountActive !== false && !entries.some((p) => p.userId === u.id))
        .sort((a, b) => a.nickname.localeCompare(b.nickname)),
    [users, entries]
  );

  const filteredPending = pending.filter((p) => matchesQuery(pendingQuery, p.nickname));
  const filteredApproved = approved.filter((p) =>
    matchesQuery(approvedQuery, p.nickname, teamName(p.mixTeamId))
  );

  const unassignedApproved = approved.filter((p) => !p.mixTeamId).length;
  const hasBracket = (tournament.brackets ?? []).length > 0;

  /** Retira o jogador do time sorteado, se houver, mantendo os demais times */
  const withoutTeamSlot = (player: TournamentPlayerEntry) =>
    player.mixTeamId
      ? mixTeams.map((t) =>
          t.id === player.mixTeamId
            ? {
                ...t,
                lineupPlayerIds: (t.lineupPlayerIds ?? []).filter((id) => id !== player.userId),
                playersCount: Math.max(0, t.playersCount - 1),
              }
            : t
        )
      : undefined;

  const confirmLeaveTeam = (player: TournamentPlayerEntry) =>
    !player.mixTeamId ||
    window.confirm(
      `${player.nickname} está no ${teamName(player.mixTeamId) ?? 'time sorteado'}. Ele será retirado do time; sorteie novamente para reequilibrar os times. Continuar?`
    );

  const approve = (userId: string) => {
    if (approved.length >= maxPlayers) {
      flash('err', `Limite de ${maxPlayers} jogadores aprovados atingido.`);
      return;
    }
    onChange({
      playerEntries: entries.map((p) => (p.userId === userId ? { ...p, confirmed: true } : p)),
    });
    flash('ok', 'Jogador aprovado no MIX.');
  };

  const unapprove = (player: TournamentPlayerEntry) => {
    if (!confirmLeaveTeam(player)) return;
    onChange({
      playerEntries: entries.map((p) =>
        p.userId === player.userId ? { ...p, confirmed: false, mixTeamId: undefined } : p
      ),
      registeredTeams: withoutTeamSlot(player),
    });
    flash('ok', 'Jogador movido de volta para inscritos.');
  };

  const remove = (player: TournamentPlayerEntry) => {
    if (!window.confirm(`Remover ${player.nickname} do MIX?`)) return;
    if (!confirmLeaveTeam(player)) return;
    onChange({
      playerEntries: entries.filter((p) => p.userId !== player.userId),
      registeredTeams: withoutTeamSlot(player),
    });
    flash('ok', 'Jogador removido do MIX.');
  };

  const addPlayer = () => {
    const user = users.find((u) => u.id === userToAdd);
    if (!user) return;
    if (approved.length >= maxPlayers) {
      flash('err', `Limite de ${maxPlayers} jogadores aprovados atingido.`);
      return;
    }
    onChange({
      playerEntries: [
        ...entries,
        {
          userId: user.id,
          nickname: user.nickname,
          avatar: user.avatar,
          registeredAt: formatDateTime(new Date()),
          confirmed: true,
        },
      ],
    });
    setUserToAdd('');
    flash('ok', `${user.nickname} adicionado e aprovado no MIX.`);
  };

  const handleDraw = () => {
    const warnings = [
      mixTeams.length > 0 && 'Os times sorteados atuais serão substituídos.',
      hasBracket && 'A chave mata-mata atual será apagada e precisará ser gerada novamente.',
    ].filter(Boolean);
    if (
      !window.confirm(
        [`Sortear times de ${MIX_TEAM_SIZE} entre os ${approved.length} jogadores aprovados?`, ...warnings].join(
          '\n\n'
        )
      )
    ) {
      return;
    }
    const result = onDraw();
    flash(result.ok ? 'ok' : 'err', result.message || (result.ok ? 'Times sorteados.' : 'Não foi possível sortear.'));
  };

  const renderPlayer = (player: TournamentPlayerEntry) => (
    <div className="sa-admin-user">
      <Avatar src={player.avatar} name={player.nickname} size="sm" />
      <div className="sa-admin-user__meta">
        <div className="sa-admin-user__nick">{player.nickname}</div>
        <div className="sa-admin-user__name">Inscrito em {player.registeredAt || '—'}</div>
      </div>
    </div>
  );

  return (
    <div className="sa-edit-teams">
      <div className="sa-edit-split">
        <section className="sa-admin-panel">
          <div className="sa-admin-toolbar">
            <strong className="sa-edit-section-title">
              Jogadores inscritos ({pending.length})
            </strong>
            <AdminListSearch
              value={pendingQuery}
              onChange={setPendingQuery}
              placeholder="Filtrar por nickname…"
              label="Filtrar jogadores inscritos"
            />
          </div>
          <div className="sa-admin-table-wrap">
            {pending.length === 0 ? (
              <div className="sa-admin-empty">Nenhum jogador aguardando aprovação.</div>
            ) : filteredPending.length === 0 ? (
              <div className="sa-admin-empty">Nenhum inscrito encontrado para “{pendingQuery}”.</div>
            ) : (
              <table className="sa-admin-table">
                <thead>
                  <tr>
                    <th>Jogador</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPending.map((player) => (
                    <tr key={player.userId}>
                      <td>{renderPlayer(player)}</td>
                      <td>
                        <div className="sa-admin-actions">
                          <button
                            type="button"
                            className="sa-admin-btn sa-admin-btn--primary"
                            onClick={() => approve(player.userId)}
                          >
                            Aprovar
                            <ChevronRight className="w-3.5 h-3.5" aria-hidden />
                          </button>
                          <button
                            type="button"
                            className="sa-admin-btn sa-admin-btn--danger"
                            onClick={() => remove(player)}
                            aria-label={`Remover ${player.nickname}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section className="sa-admin-panel">
          <div className="sa-admin-toolbar">
            <strong className="sa-edit-section-title">
              Jogadores aprovados ({approved.length}/{maxPlayers})
            </strong>
            <AdminListSearch
              value={approvedQuery}
              onChange={setApprovedQuery}
              placeholder="Filtrar por nickname ou time…"
              label="Filtrar jogadores aprovados"
            />
          </div>
          <div className="sa-admin-table-wrap">
            {approved.length === 0 ? (
              <div className="sa-admin-empty">
                Nenhum jogador aprovado. Aprove os inscritos à esquerda.
              </div>
            ) : filteredApproved.length === 0 ? (
              <div className="sa-admin-empty">Nenhum aprovado encontrado para “{approvedQuery}”.</div>
            ) : (
              <table className="sa-admin-table">
                <thead>
                  <tr>
                    <th>Jogador</th>
                    <th>Time</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredApproved.map((player) => (
                    <tr key={player.userId}>
                      <td>{renderPlayer(player)}</td>
                      <td>
                        <span className="sa-edit-datetime">
                          {teamName(player.mixTeamId) ?? 'Sem time'}
                        </span>
                      </td>
                      <td>
                        <div className="sa-admin-actions">
                          <button
                            type="button"
                            className="sa-admin-btn"
                            onClick={() => unapprove(player)}
                            title="Voltar para inscritos"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" aria-hidden />
                            Desaprovar
                          </button>
                          <button
                            type="button"
                            className="sa-admin-btn sa-admin-btn--danger"
                            onClick={() => remove(player)}
                            aria-label={`Remover ${player.nickname}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      <section className="sa-admin-panel">
        <div className="sa-admin-toolbar">
          <strong className="sa-edit-section-title">Adicionar jogador manualmente</strong>
          <div className="sa-admin-actions">
            <select
              className="sa-admin-select"
              value={userToAdd}
              onChange={(e) => setUserToAdd(e.target.value)}
              aria-label="Jogador para adicionar"
            >
              <option value="">Selecione um jogador…</option>
              {availableUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nickname}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="sa-admin-btn sa-admin-btn--primary"
              disabled={!userToAdd}
              onClick={addPlayer}
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden />
              Adicionar e aprovar
            </button>
          </div>
        </div>
      </section>

      <section className="sa-admin-panel">
        <div className="sa-admin-toolbar">
          <strong className="sa-edit-section-title">
            Times sorteados ({mixTeams.length})
          </strong>
          <button
            type="button"
            className="sa-admin-btn sa-admin-btn--primary"
            onClick={handleDraw}
            disabled={approved.length < MIX_TEAM_SIZE * 2}
            title={
              approved.length < MIX_TEAM_SIZE * 2
                ? `Aprove ao menos ${MIX_TEAM_SIZE * 2} jogadores para sortear`
                : undefined
            }
          >
            <Shuffle className="w-3.5 h-3.5" aria-hidden />
            {mixTeams.length > 0 ? 'Sortear novamente' : 'Sortear times'}
          </button>
        </div>

        {mixTeams.length > 0 && unassignedApproved > 0 && (
          <div className="sa-admin-empty">
            {unassignedApproved} jogador(es) aprovado(s) sem time. Eles ficam de fora até um novo
            sorteio.
          </div>
        )}

        {mixTeams.length === 0 ? (
          <div className="sa-admin-empty">
            <Users className="w-4 h-4 inline mr-1" aria-hidden />
            Nenhum time sorteado. Com {approved.length} aprovado(s), o sorteio forma{' '}
            {Math.floor(approved.length / MIX_TEAM_SIZE)} time(s) de {MIX_TEAM_SIZE}. Depois do
            sorteio, gere a chave na aba Mata-mata.
          </div>
        ) : (
          <div className="sa-admin-table-wrap">
            <table className="sa-admin-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Jogadores</th>
                </tr>
              </thead>
              <tbody>
                {mixTeams.map((team) => (
                  <tr key={team.id}>
                    <td>
                      <div className="sa-admin-user">
                        <span className="sa-edit-team-logo">{team.logo}</span>
                        <div className="sa-admin-user__meta">
                          <div className="sa-admin-user__nick">{team.name}</div>
                          <div className="sa-admin-user__name">
                            {(team.lineupPlayerIds ?? []).length} jogadores
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="sa-edit-datetime">
                        {(team.lineupPlayerIds ?? [])
                          .map((id) => playerById.get(id)?.nickname ?? id)
                          .join(' · ') || '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
