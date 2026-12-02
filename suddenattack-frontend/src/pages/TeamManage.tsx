import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Crosshair,
  Crown,
  FileText,
  ImagePlus,
  Mail,
  RefreshCw,
  Save,
  Send,
  Shield,
  ShieldOff,
  Tag,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Avatar } from '../components/ui/Avatar';
import { ImageCropModal } from '../components/ui/ImageCropModal';
import { Modal } from '../components/ui/Modal';
import { FormField } from '../components/admin/FormField';
import { isImageSrc, readImageFile } from '../components/team/shared';
import { countBySlot, getRosterSlot, LINEUP_MAX } from '../utils/rosterHelpers';
import { paths } from '../utils/paths';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import '../components/admin/AdminDashboard.css';
import '../components/admin/CreateTournament.css';
import '../components/team/TeamManage.css';

const TEAM_TAG_MAX = 5;
const DESCRIPTION_MAX = 280;
const KICK_REASON_MAX = 200;

type Feedback = { ok: boolean; text: string } | null;

const PageShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="sa-admin sa-ct">
    <div className="sa-admin__bg" aria-hidden>
      <div className="sa-admin__bg-base" />
      <div className="sa-admin__bg-grid" />
    </div>
    <div className="sa-ct__inner">{children}</div>
  </div>
);

export const TeamManagePage: React.FC = () => {
  const { teamId } = useParams<{ teamId: string }>();
  const {
    currentUser,
    teams,
    users,
    updateTeamProfile,
    updateMemberRosterSlot,
    sendTeamInvite,
    cancelTeamInvite,
    removeTeamMember,
  } = useAuth();

  const team = teams.find((t) => t.id === teamId) ?? null;
  useDocumentTitle(team ? `Gerenciar ${team.name}` : undefined);

  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [description, setDescription] = useState('');
  const [logo, setLogo] = useState('');
  const [banner, setBanner] = useState('');
  const [bannerCropSrc, setBannerCropSrc] = useState<string | null>(null);
  const [logoCropSrc, setLogoCropSrc] = useState<string | null>(null);
  const [inviteNickname, setInviteNickname] = useState('');
  const [kickTarget, setKickTarget] = useState<{ userId: string; nickname: string } | null>(null);
  const [kickReason, setKickReason] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);

  useEffect(() => {
    if (!team) return;
    setName(team.name);
    setTag(team.tag);
    setDescription(team.description);
    setLogo(team.logo);
    setBanner(team.banner || '');
  }, [team?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const inviteSuggestions = useMemo(
    () =>
      users
        .filter(
          (u) =>
            !u.teamId &&
            u.accountActive !== false &&
            !(team?.invites ?? []).some((i) => i.userId === u.id)
        )
        .map((u) => u.nickname),
    [users, team?.invites]
  );

  const flash = (ok: boolean, text: string) => {
    setFeedback({ ok, text });
    window.setTimeout(() => setFeedback(null), 3500);
  };

  if (!team) {
    return (
      <PageShell>
        <div className="sa-tm-gate">
          <Users className="sa-tm-gate__icon" aria-hidden />
          <h1 className="font-display">Time não encontrado</h1>
          <p>Esse clã não existe ou foi removido.</p>
          <Link to="/time" className="sa-ct-btn sa-ct-btn--ghost">
            Voltar para times
          </Link>
        </div>
      </PageShell>
    );
  }

  const isCaptain = currentUser?.id === team.captainId;
  if (!isCaptain) {
    return (
      <PageShell>
        <div className="sa-tm-gate">
          <ShieldOff className="sa-tm-gate__icon" aria-hidden />
          <h1 className="font-display">Sem permissão</h1>
          <p>Apenas o capitão pode gerenciar o time.</p>
          <Link to={paths.team(team.id)} className="sa-ct-btn sa-ct-btn--ghost">
            Voltar para o time
          </Link>
        </div>
      </PageShell>
    );
  }

  const counts = countBySlot(team.members);
  const invites = team.invites ?? [];
  const orderedMembers = [...team.members].sort((a, b) => {
    const order = (slot: string) => (slot === 'LINEUP' ? 0 : slot === 'RESERVA' ? 1 : 2);
    if (a.userId === team.captainId) return -1;
    if (b.userId === team.captainId) return 1;
    return order(getRosterSlot(a)) - order(getRosterSlot(b));
  });
  const lineupComplete = counts.lineup === LINEUP_MAX;

  const saveInfo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !tag.trim()) {
      flash(false, 'Informe o nome e a TAG do time.');
      return;
    }
    if (tag.trim().length > TEAM_TAG_MAX) {
      flash(false, `A TAG deve ter no máximo ${TEAM_TAG_MAX} caracteres.`);
      return;
    }
    updateTeamProfile(team.id, {
      name: name.trim(),
      tag: tag.trim(),
      description: description.trim() || team.description,
      logo: logo || team.logo,
      banner: banner || undefined,
    });
    flash(true, 'Informações do time salvas.');
  };

  const assignSlot = (userId: string, slot: 'LINEUP' | 'RESERVA') => {
    let result = updateMemberRosterSlot(team.id, userId, slot);
    // Reserva oficial cheia: o jogador fica fora da escalação (continua no elenco)
    if (!result.ok && slot === 'RESERVA') {
      result = updateMemberRosterSlot(team.id, userId, 'FORA');
    }
    if (!result.ok) {
      flash(
        false,
        slot === 'LINEUP'
          ? `A Lineup já possui ${LINEUP_MAX} players. Remova alguém da Lineup antes.`
          : result.message || 'Não foi possível atualizar a escalação.'
      );
      return;
    }
    flash(true, slot === 'LINEUP' ? 'Jogador movido para a Lineup.' : 'Jogador movido para Reserva.');
  };

  const confirmKick = () => {
    if (!kickTarget) return;
    const result = removeTeamMember(team.id, kickTarget.userId, kickReason);
    flash(result.ok, result.message || '');
    setKickTarget(null);
  };

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteNickname.trim()) {
      flash(false, 'Digite o nickname do jogador.');
      return;
    }
    const result = sendTeamInvite(team.id, inviteNickname);
    flash(result.ok, result.message || '');
    if (result.ok) setInviteNickname('');
  };

  const pickImage = async (file: File | undefined, open: (src: string) => void) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      flash(false, 'Selecione um arquivo de imagem válido.');
      return;
    }
    open(await readImageFile(file));
  };

  return (
    <PageShell>
      <Link to={paths.team(team.id)} className="sa-ct-back">
        <ArrowLeft aria-hidden />
        Voltar para o time
      </Link>

      <header className="sa-ct-header sa-tm-header">
        <div className="sa-tm-header__logo" aria-hidden>
          {isImageSrc(team.logo) ? <img src={team.logo} alt="" /> : <span>{team.logo}</span>}
        </div>
        <div className="min-w-0">
          <span className="sa-ct-header__eyebrow">
            <Shield aria-hidden />
            Gerenciar time
          </span>
          <h1 className="sa-ct-header__title font-display">
            {team.name} <span className="sa-tm-header__tag">[{team.tag}]</span>
          </h1>
          <p className="sa-ct-header__subtitle">
            Edite as informações do time, organize o elenco e convide novos players.
          </p>
        </div>
      </header>

      {feedback && (
        <div
          className={`sa-ct-alert ${feedback.ok ? 'sa-ct-alert--success' : 'sa-ct-alert--error'}`}
          role="status"
        >
          {feedback.ok ? <CheckCircle2 aria-hidden /> : <AlertTriangle aria-hidden />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ── Identidade ── */}
      <form onSubmit={saveInfo} className="sa-ct-card" aria-labelledby="tm-info-title">
        <h2 className="sa-ct-card__title font-display" id="tm-info-title">
          <Shield aria-hidden />
          Identidade do time
        </h2>

        <div className="sa-ct-stack">
          <div className="sa-ct-grid sa-tm-grid-name">
            <FormField id="tm-name" label="Nome do time" required>
              <div className="sa-ct-control">
                <Users className="sa-ct-control__icon" aria-hidden />
                <input
                  id="tm-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="sa-ct-input"
                  placeholder="Ex: TACTICAL SNIPERS"
                />
              </div>
            </FormField>
            <FormField id="tm-tag" label={`TAG (até ${TEAM_TAG_MAX})`} required>
              <div className="sa-ct-control">
                <Tag className="sa-ct-control__icon" aria-hidden />
                <input
                  id="tm-tag"
                  value={tag}
                  maxLength={TEAM_TAG_MAX}
                  onChange={(e) => setTag(e.target.value.toUpperCase())}
                  className="sa-ct-input"
                  placeholder="Ex: TS"
                />
              </div>
            </FormField>
          </div>

          <FormField id="tm-description" label="Descrição">
            <div className="sa-ct-control sa-ct-control--textarea">
              <FileText className="sa-ct-control__icon" aria-hidden />
              <textarea
                id="tm-description"
                value={description}
                maxLength={DESCRIPTION_MAX}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className="sa-ct-input sa-ct-textarea"
                placeholder="Proposta competitiva, rotina de treinos, requisitos para entrar..."
              />
            </div>
            <span className="sa-ct-counter">
              {description.length}/{DESCRIPTION_MAX}
            </span>
          </FormField>

          <div className="sa-tm-media">
            <div className="sa-ct-field">
              <span className="sa-ct-label">Logo</span>
              <div className="sa-tm-logo">
                <div className="sa-tm-logo__preview">
                  {isImageSrc(logo) ? (
                    <img src={logo} alt="Logo do time" />
                  ) : (
                    <span>{logo || '🛡️'}</span>
                  )}
                </div>
                <label className="sa-tm-upload">
                  <ImagePlus aria-hidden />
                  Enviar imagem
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      void pickImage(e.target.files?.[0], setLogoCropSrc);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="sa-ct-field">
              <span className="sa-ct-label">Banner</span>
              {isImageSrc(banner) ? (
                <div className="sa-ct-banner sa-tm-banner">
                  <img src={banner} alt="Banner do time" className="sa-ct-banner__img" />
                  <div className="sa-ct-banner__actions">
                    <label className="sa-ct-banner__btn">
                      <RefreshCw aria-hidden />
                      Trocar
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          void pickImage(e.target.files?.[0], setBannerCropSrc);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="sa-ct-banner__btn sa-ct-banner__btn--danger"
                      onClick={() => setBanner('')}
                    >
                      <X aria-hidden />
                      Remover
                    </button>
                  </div>
                </div>
              ) : (
                <label className="sa-ct-dropzone sa-tm-banner">
                  <ImagePlus className="sa-ct-dropzone__icon" aria-hidden />
                  <span className="sa-ct-dropzone__title">Clique para enviar o banner</span>
                  <span className="sa-ct-dropzone__hint">Proporção 16:5 · exibido no topo do time</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      void pickImage(e.target.files?.[0], setBannerCropSrc);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>
          </div>
        </div>

        <div className="sa-tm-card-actions">
          <button type="submit" className="sa-ct-btn sa-ct-btn--primary">
            <Save aria-hidden />
            Salvar informações
          </button>
        </div>
      </form>

      {/* ── Elenco ── */}
      <section className="sa-ct-card" aria-labelledby="tm-roster-title">
        <div className="sa-tm-card-head">
          <h2 className="sa-ct-card__title font-display" id="tm-roster-title">
            <Users aria-hidden />
            Elenco ({team.members.length}/{team.maxMembers})
          </h2>
          <div className="sa-tm-pills">
            <span className={`sa-tm-pill ${lineupComplete ? 'is-ok' : 'is-pending'}`}>
              Lineup <strong>{counts.lineup}/{LINEUP_MAX}</strong>
            </span>
            <span className="sa-tm-pill is-optional">
              Reserva <strong>{counts.reserva + counts.fora}</strong>
            </span>
          </div>
        </div>

        <ul className="sa-tm-roster">
          {orderedMembers.map((member) => {
            const isMemberCaptain = member.userId === team.captainId;
            const slot = getRosterSlot(member);
            const isLineup = slot === 'LINEUP';
            return (
              <li
                key={member.userId}
                className={`sa-tm-member ${isLineup ? 'is-lineup' : 'is-reserve'}`}
              >
                <div className="sa-tm-member__info">
                  <Avatar src={member.avatar} name={member.nickname} size="sm" status={member.status} />
                  <div className="sa-tm-member__text">
                    <span className="sa-tm-member__name">
                      <Link to={paths.player(member.userId)}>{member.nickname}</Link>
                      {isMemberCaptain && (
                        <span className="sa-tm-captain">
                          <Crown aria-hidden />
                          Capitão
                        </span>
                      )}
                    </span>
                    <span className="sa-tm-member__role">
                      <Crosshair aria-hidden />
                      {member.inGameRole || 'Função não definida'}
                    </span>
                  </div>
                </div>

                <div className="sa-tm-member__actions">
                  <div className="sa-tm-segment" role="group" aria-label={`Posição de ${member.nickname}`}>
                    <button
                      type="button"
                      aria-pressed={isLineup}
                      className="sa-tm-segment__btn is-lineup"
                      onClick={() => !isLineup && assignSlot(member.userId, 'LINEUP')}
                    >
                      Lineup
                    </button>
                    <button
                      type="button"
                      aria-pressed={!isLineup}
                      className="sa-tm-segment__btn is-reserve"
                      onClick={() => isLineup && assignSlot(member.userId, 'RESERVA')}
                    >
                      Reserva
                    </button>
                  </div>
                  <button
                    type="button"
                    className="sa-tm-icon-btn"
                    onClick={() => {
                      setKickReason('');
                      setKickTarget({ userId: member.userId, nickname: member.nickname });
                    }}
                    disabled={isMemberCaptain}
                    title={isMemberCaptain ? 'O capitão não pode ser removido' : 'Remover do time'}
                    aria-label={`Remover ${member.nickname} do time`}
                  >
                    <UserMinus aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ── Convites ── */}
      <section className="sa-ct-card sa-ct-card--gold" aria-labelledby="tm-invites-title">
        <div className="sa-ct-card__head">
          <Mail className="sa-ct-card__head-icon" aria-hidden />
          <div>
            <span className="sa-ct-card__eyebrow">Recrutamento</span>
            <h2 className="sa-ct-card__title font-display" id="tm-invites-title">
              Convites para novos players
            </h2>
          </div>
        </div>
        <p className="sa-ct-card__desc">
          Convide jogadores registrados que ainda não fazem parte de um time. O convite fica
          pendente até o jogador responder.
        </p>

        <form onSubmit={handleInvite} className="sa-tm-invite-form">
          <FormField id="tm-invite" label="Nickname do jogador">
            <div className="sa-ct-control">
              <Mail className="sa-ct-control__icon" aria-hidden />
              <input
                id="tm-invite"
                value={inviteNickname}
                onChange={(e) => setInviteNickname(e.target.value)}
                list="team-invite-suggestions"
                autoComplete="off"
                placeholder="Ex: SOLO_STRIKER"
                className="sa-ct-input"
              />
              <datalist id="team-invite-suggestions">
                {inviteSuggestions.map((nick) => (
                  <option key={nick} value={nick} />
                ))}
              </datalist>
            </div>
          </FormField>
          <button type="submit" className="sa-ct-btn sa-ct-btn--primary sa-tm-invite-form__btn">
            <Send aria-hidden />
            Enviar convite
          </button>
        </form>

        <div className="sa-tm-invites">
          <span className="sa-ct-label">Convites pendentes ({invites.length})</span>
          {invites.length === 0 ? (
            <div className="sa-tm-empty">
              <Mail aria-hidden />
              Nenhum convite pendente.
            </div>
          ) : (
            <ul className="sa-tm-roster">
              {invites.map((invite) => (
                <li key={invite.id} className="sa-tm-member is-invite">
                  <div className="sa-tm-member__info">
                    <Avatar src={invite.avatar} name={invite.nickname} size="sm" />
                    <div className="sa-tm-member__text">
                      <span className="sa-tm-member__name">{invite.nickname}</span>
                      <span className="sa-tm-member__role">
                        Enviado em {invite.sentAt} · aguardando resposta
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="sa-tm-text-btn"
                    onClick={() => {
                      cancelTeamInvite(team.id, invite.id);
                      flash(true, `Convite para ${invite.nickname} cancelado.`);
                    }}
                  >
                    <Trash2 aria-hidden />
                    Cancelar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {createPortal(
        <Modal
          isOpen={Boolean(kickTarget)}
          onClose={() => setKickTarget(null)}
          title="REMOVER PLAYER DO TIME"
        >
          {kickTarget && (
            <div className="space-y-4">
              <p className="text-sm text-[#B8BEC9] leading-relaxed">
                Remover <strong className="text-white">{kickTarget.nickname}</strong> de{' '}
                <strong className="text-white">{team.name}</strong>? Ele passa para a lista de
                players que saíram do time.
              </p>
              <div className="space-y-1.5">
                <label
                  htmlFor="kick-reason"
                  className="block text-xs font-bold uppercase tracking-wider text-[#9298A5]"
                >
                  Motivo do kick <span className="normal-case font-normal">(opcional)</span>
                </label>
                <textarea
                  id="kick-reason"
                  value={kickReason}
                  onChange={(e) => setKickReason(e.target.value)}
                  rows={3}
                  maxLength={KICK_REASON_MAX}
                  placeholder="Ex: inatividade nos treinos, troca de line..."
                  className="w-full bg-[#0E1016] border border-[#272B35] p-3 text-sm text-[#F5F5F5] placeholder-[#9298A5]/50 focus:border-[#E31B23] focus:outline-none focus:ring-1 focus:ring-[#E31B23] resize-none"
                  autoFocus
                />
                <span className="block text-right text-[10px] font-mono text-[#5e6878]">
                  {kickReason.length}/{KICK_REASON_MAX}
                </span>
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  className="inline-flex items-center justify-center h-10 px-5 text-xs font-extrabold uppercase tracking-wider border border-[#272B35] bg-[#0E1016] text-white hover:border-[#3a4250] transition-colors"
                  onClick={() => setKickTarget(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="inline-flex items-center justify-center gap-2 h-10 px-5 text-xs font-extrabold uppercase tracking-wider bg-[#ff163d] text-white hover:bg-[#e0102f] transition-colors"
                  onClick={confirmKick}
                >
                  <UserMinus className="w-4 h-4" aria-hidden />
                  Remover do time
                </button>
              </div>
            </div>
          )}
        </Modal>,
        document.body
      )}

      <ImageCropModal
        isOpen={Boolean(bannerCropSrc)}
        imageSrc={bannerCropSrc}
        title="Ajustar banner do time"
        aspect={16 / 5}
        outputMaxWidth={1600}
        onCancel={() => setBannerCropSrc(null)}
        onConfirm={(cropped) => {
          setBanner(cropped);
          setBannerCropSrc(null);
        }}
      />
      <ImageCropModal
        isOpen={Boolean(logoCropSrc)}
        imageSrc={logoCropSrc}
        title="Ajustar logo do time"
        aspect={1}
        cropShape="round"
        outputMaxWidth={512}
        onCancel={() => setLogoCropSrc(null)}
        onConfirm={(cropped) => {
          setLogo(cropped);
          setLogoCropSrc(null);
        }}
      />
    </PageShell>
  );
};
