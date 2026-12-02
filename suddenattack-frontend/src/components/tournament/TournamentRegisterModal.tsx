import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  Crown,
  CheckCircle2,
  AlertTriangle,
  Shield,
  X,
  Users,
  Loader2,
  UserPlus,
} from 'lucide-react';
import { Team, TeamMember, Tournament } from '../../types';
import { Avatar } from '../ui/Avatar';
import { getRosterSlot, LINEUP_MAX, RESERVA_MAX } from '../../utils/rosterHelpers';
import { isImageSrc } from '../profile/shared';
import '../admin/CreateTournament.css';
import './TournamentRegisterModal.css';

type SlotChoice = 'LINEUP' | 'RESERVA' | 'NONE';

const SLOT_OPTIONS: { value: SlotChoice; label: string }[] = [
  { value: 'LINEUP', label: 'Lineup' },
  { value: 'RESERVA', label: 'Reserva' },
  { value: 'NONE', label: 'Fora' },
];

interface TournamentRegisterModalProps {
  isOpen: boolean;
  onClose: () => void;
  tournament: Tournament;
  team: Team | null;
  alreadyRegistered: boolean;
  onConfirm: (roster: {
    lineupPlayerIds: string[];
    reservePlayerIds: string[];
  }) => { ok: boolean; message?: string };
}

const initialSlots = (members: TeamMember[]): Record<string, SlotChoice> => {
  const map: Record<string, SlotChoice> = {};
  let lineupCount = 0;
  let reserveCount = 0;

  const sorted = [...members].sort((a, b) => {
    const order = (m: TeamMember) => {
      const s = getRosterSlot(m);
      if (m.role === 'CAPITÃO') return 0;
      if (s === 'LINEUP') return 1;
      if (s === 'RESERVA') return 2;
      return 3;
    };
    return order(a) - order(b);
  });

  for (const member of sorted) {
    const slot = getRosterSlot(member);
    if (slot === 'LINEUP' && lineupCount < LINEUP_MAX) {
      map[member.userId] = 'LINEUP';
      lineupCount += 1;
    } else if (slot === 'RESERVA' && reserveCount < RESERVA_MAX) {
      map[member.userId] = 'RESERVA';
      reserveCount += 1;
    } else if (lineupCount < LINEUP_MAX && (slot === 'LINEUP' || member.role === 'PLAYER')) {
      map[member.userId] = 'LINEUP';
      lineupCount += 1;
    } else {
      map[member.userId] = 'NONE';
    }
  }

  return map;
};

export const TournamentRegisterModal: React.FC<TournamentRegisterModalProps> = ({
  isOpen,
  onClose,
  tournament,
  team,
  alreadyRegistered,
  onConfirm,
}) => {
  const [slots, setSlots] = useState<Record<string, SlotChoice>>({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!isOpen || !team) return;
    setSlots(initialSlots(team.members));
    setError('');
    setSuccessMsg('');
    setSubmitting(false);
  }, [isOpen, team]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const lineupIds = useMemo(
    () => Object.entries(slots).filter(([, s]) => s === 'LINEUP').map(([id]) => id),
    [slots]
  );
  const reserveIds = useMemo(
    () => Object.entries(slots).filter(([, s]) => s === 'RESERVA').map(([id]) => id),
    [slots]
  );

  if (!isOpen) return null;

  const setPlayerSlot = (userId: string, next: SlotChoice) => {
    setError('');
    setSlots((prev) => {
      const current = prev[userId] ?? 'NONE';
      if (current === next) return prev;

      const lineupCount = Object.values(prev).filter((s) => s === 'LINEUP').length;
      const reserveCount = Object.values(prev).filter((s) => s === 'RESERVA').length;
      const withoutSelfLineup = lineupCount - (current === 'LINEUP' ? 1 : 0);
      const withoutSelfReserve = reserveCount - (current === 'RESERVA' ? 1 : 0);

      if (next === 'LINEUP' && withoutSelfLineup >= LINEUP_MAX) {
        setError(`A Lineup já tem ${LINEUP_MAX} jogadores.`);
        return prev;
      }
      if (next === 'RESERVA' && withoutSelfReserve >= RESERVA_MAX) {
        setError(`As reservas já têm ${RESERVA_MAX} jogadores.`);
        return prev;
      }

      return { ...prev, [userId]: next };
    });
  };

  const lineupComplete = lineupIds.length === LINEUP_MAX;
  const canSubmit =
    !!team && lineupComplete && reserveIds.length <= RESERVA_MAX && !submitting && !successMsg;

  const handleSubmit = () => {
    if (!team) return;
    if (!lineupComplete) {
      setError(`Selecione ${LINEUP_MAX} titulares para a Lineup.`);
      return;
    }
    if (reserveIds.length > RESERVA_MAX) {
      setError(`Selecione no máximo ${RESERVA_MAX} reservas.`);
      return;
    }

    setSubmitting(true);
    const result = onConfirm({
      lineupPlayerIds: lineupIds,
      reservePlayerIds: reserveIds,
    });

    if (!result.ok) {
      setError(result.message || 'Não foi possível confirmar a inscrição.');
      setSubmitting(false);
      return;
    }

    setSuccessMsg(result.message || 'Inscrição confirmada!');
    setTimeout(() => {
      setSubmitting(false);
      onClose();
    }, 900);
  };

  const title = alreadyRegistered ? 'Atualizar escalação' : 'Confirmar inscrição';

  return createPortal(
    <div className="sa-reg-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="sa-reg sa-ct"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sa-reg-title"
      >
        <header className="sa-reg__header">
          <div>
            <span className="sa-ct-header__eyebrow">
              <Shield aria-hidden />
              Inscrição no torneio
            </span>
            <h3 className="sa-reg__title font-display" id="sa-reg-title">
              {title}
            </h3>
            <p className="sa-reg__subtitle">{tournament.name}</p>
          </div>
          <button type="button" className="sa-reg__close" onClick={onClose} aria-label="Fechar">
            <X aria-hidden />
          </button>
        </header>

        {!team ? (
          <div className="sa-reg__body">
            <div className="sa-reg-empty">
              <AlertTriangle className="sa-reg-empty__icon" aria-hidden />
              <p>
                Você precisa possuir ou ser capitão de um time para inscrever-se em torneios de
                Sudden Attack.
              </p>
              <Link to="/time" className="sa-ct-btn sa-ct-btn--primary">
                <Users aria-hidden />
                Criar ou encontrar time
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="sa-reg__body">
              <p className="sa-reg__intro">
                {alreadyRegistered
                  ? 'Seu time já está inscrito. Ajuste quem joga: '
                  : 'Monte a escalação da sua equipe: '}
                <strong>{LINEUP_MAX} titulares</strong> (obrigatório) e até{' '}
                <strong>{RESERVA_MAX} reservas</strong> (opcional).
              </p>

              <section className="sa-reg-team" aria-label="Equipe">
                {isImageSrc(team.logo) ? (
                  <img src={team.logo} alt="" className="sa-reg-team__logo sa-reg-team__logo--img" />
                ) : (
                  <span className="sa-reg-team__logo" aria-hidden>
                    {team.logo}
                  </span>
                )}
                <div className="sa-reg-team__info">
                  <span className="sa-reg-team__name font-display">{team.name}</span>
                  <span className="sa-reg-team__meta">
                    [{team.tag}] · {team.members.length} jogadores disponíveis
                  </span>
                </div>
              </section>

              <div className="sa-reg-status" aria-live="polite">
                <div className={`sa-reg-pill ${lineupComplete ? 'is-ok' : 'is-pending'}`}>
                  {lineupComplete ? (
                    <CheckCircle2 aria-hidden />
                  ) : (
                    <AlertTriangle aria-hidden />
                  )}
                  <span className="sa-reg-pill__label">Lineup</span>
                  <span className="sa-reg-pill__count">
                    {lineupIds.length}/{LINEUP_MAX}
                  </span>
                  <span className="sa-reg-pill__hint">obrigatório</span>
                </div>
                <div className="sa-reg-pill is-optional">
                  <Users aria-hidden />
                  <span className="sa-reg-pill__label">Reservas</span>
                  <span className="sa-reg-pill__count">
                    {reserveIds.length}/{RESERVA_MAX}
                  </span>
                  <span className="sa-reg-pill__hint">opcional</span>
                </div>
              </div>

              {error && (
                <div className="sa-ct-alert sa-ct-alert--error" role="alert">
                  <AlertTriangle aria-hidden />
                  <span>{error}</span>
                </div>
              )}
              {successMsg && (
                <div className="sa-ct-alert sa-ct-alert--success" role="status">
                  <CheckCircle2 aria-hidden />
                  <span>{successMsg}</span>
                </div>
              )}

              <ul className="sa-reg-players" aria-label="Jogadores do time">
                {team.members.map((member) => {
                  const choice = slots[member.userId] ?? 'NONE';
                  const isCaptain = member.role === 'CAPITÃO';

                  return (
                    <li key={member.userId} className={`sa-reg-player is-${choice.toLowerCase()}`}>
                      <div className="sa-reg-player__info">
                        <Avatar
                          src={member.avatar}
                          name={member.nickname}
                          size="sm"
                          status={member.status}
                        />
                        <div className="sa-reg-player__text">
                          <span className="sa-reg-player__name">
                            {isCaptain && (
                              <Crown className="sa-reg-player__crown" aria-label="Capitão" />
                            )}
                            {member.nickname}
                          </span>
                          <span className="sa-reg-player__role">
                            {member.inGameRole || member.role}
                          </span>
                        </div>
                      </div>

                      <div
                        className="sa-reg-segment"
                        role="group"
                        aria-label={`Posição de ${member.nickname}`}
                      >
                        {SLOT_OPTIONS.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            aria-pressed={choice === option.value}
                            className={`sa-reg-segment__btn is-${option.value.toLowerCase()}`}
                            onClick={() => setPlayerSlot(member.userId, option.value)}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>

              <p className="sa-reg__note">
                Ao confirmar, o clã compromete-se a jogar com esta escalação nos horários do
                campeonato, sob pena de W.O.
              </p>
            </div>

            <footer className="sa-reg__footer">
              <button type="button" className="sa-ct-btn sa-ct-btn--ghost" onClick={onClose}>
                Cancelar
              </button>
              <button
                type="button"
                className="sa-ct-btn sa-ct-btn--primary"
                disabled={!canSubmit}
                aria-busy={submitting}
                onClick={handleSubmit}
              >
                {submitting ? (
                  <Loader2 className="sa-ct-spin" aria-hidden />
                ) : alreadyRegistered ? (
                  <CheckCircle2 aria-hidden />
                ) : (
                  <UserPlus aria-hidden />
                )}
                {submitting ? 'Confirmando...' : title}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>,
    document.body
  );
};
