import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ImageCropModal } from '../ui/ImageCropModal';
import { Camera, Crosshair, Edit, Flag, ImagePlus, MessageCircle, Shield } from 'lucide-react';
import { Button } from '../ui/Button';
import { IN_GAME_ROLE_LABELS, InGameRole, Team, User } from '../../types';
import {
  BrazilFlag,
  DEFAULT_BANNER,
  cardClass,
  isImageSrc,
  readImageFile,
} from './shared';
import { paths } from '../../utils/paths';

interface ProfileHeroProps {
  user: User;
  team: Team | null;
  teamRole: string;
  inGameRole?: InGameRole;
  isEditable?: boolean;
  onBannerChange?: (dataUrl: string) => void;
  onAvatarChange?: (dataUrl: string) => void;
  onOpenChat?: () => void;
  onReport?: () => void;
}

/** Mesma proporção usada em /settings (~1600×500) */
const PROFILE_BANNER_ASPECT = 16 / 5;

const heroActionClass =
  'inline-flex items-center justify-center w-8 h-8 rounded-md border bg-black/45 backdrop-blur-sm transition-colors focus:outline-none focus-visible:ring-2';

export const ProfileHero: React.FC<ProfileHeroProps> = ({
  user,
  team,
  teamRole,
  inGameRole,
  isEditable = false,
  onBannerChange,
  onAvatarChange,
  onOpenChat,
  onReport,
}) => {
  const bannerSrc = user.banner || DEFAULT_BANNER;
  const accountId = user.accountId || `#SA-${user.id.slice(-4)}`;
  const [bannerCropSrc, setBannerCropSrc] = useState<string | null>(null);
  const [avatarCropSrc, setAvatarCropSrc] = useState<string | null>(null);

  const openCrop = async (
    input: HTMLInputElement,
    open: (src: string) => void
  ) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    open(await readImageFile(file));
  };

  return (
    <section className={`${cardClass} overflow-hidden`}>
      <div className="relative min-h-[200px] sm:min-h-[220px]">
        <img
          src={bannerSrc}
          alt=""
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#07090D]/95 via-[#07090D]/75 to-[#07090D]/45" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#07090D] via-transparent to-black/20" />

        {isEditable && onBannerChange && (
          <label className="absolute top-4 right-4 z-20 cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wide rounded-lg bg-black/55 border border-white/15 text-white hover:border-[#E31B23] transition-colors">
            <ImagePlus className="w-3.5 h-3.5 text-[#E31B23]" aria-hidden />
            Banner
            <input
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Alterar banner"
              onChange={(e) => void openCrop(e.target, setBannerCropSrc)}
            />
          </label>
        )}

        <div className="relative z-10 px-5 sm:px-8 py-6 sm:py-8 flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-8">
          <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5 flex-1 min-w-0">
            <div className="relative shrink-0">
              <div
                className="w-[132px] h-[132px] sm:w-[152px] sm:h-[152px] rounded-full p-[3px] bg-[#E31B23]"
                style={{
                  boxShadow:
                    '0 0 0 4px rgba(7,9,13,0.9), 0 12px 40px rgba(0,0,0,0.5), 0 0 28px rgba(227,27,35,0.28)',
                }}
              >
                <div className="w-full h-full rounded-full overflow-hidden bg-[#0B0F15]">
                  <img
                    src={user.avatar}
                    alt={`Avatar de ${user.nickname}`}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
              {isEditable && onAvatarChange && (
                <label className="absolute bottom-1.5 right-1.5 cursor-pointer w-9 h-9 rounded-full bg-[#E31B23] border-2 border-[#07090D] flex items-center justify-center hover:bg-[#ff2a32] transition-colors">
                  <Camera className="w-4 h-4 text-white" aria-hidden />
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    aria-label="Alterar foto de perfil"
                    onChange={(e) => void openCrop(e.target, setAvatarCropSrc)}
                  />
                </label>
              )}
            </div>

            <div className="text-center sm:text-left pb-1 space-y-2.5 min-w-0">
              <div className="flex items-center justify-center sm:justify-start gap-2.5 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                  {user.nickname.toLowerCase()}
                </h1>
                <BrazilFlag />
                {inGameRole && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-cyan-400/40 bg-cyan-400/10 text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300"
                    title="Função in-game"
                  >
                    <Crosshair className="w-3.5 h-3.5" aria-hidden />
                    <span className="sr-only">Função in-game: </span>
                    {IN_GAME_ROLE_LABELS[inGameRole]}
                  </span>
                )}
                {(onOpenChat || onReport) && (
                  <div className="flex items-center gap-1.5">
                    {onOpenChat && (
                      <button
                        type="button"
                        onClick={onOpenChat}
                        className={`${heroActionClass} border-white/15 text-white hover:border-emerald-400/60 hover:text-emerald-300 focus-visible:ring-emerald-400/50`}
                        aria-label={`Abrir chat com ${user.nickname}`}
                        title="Enviar mensagem"
                      >
                        <MessageCircle className="w-4 h-4" aria-hidden />
                      </button>
                    )}
                    {onReport && (
                      <button
                        type="button"
                        onClick={onReport}
                        className={`${heroActionClass} border-white/15 text-[#B8BEC9] hover:border-[#E31B23]/70 hover:text-[#ff5a6a] focus-visible:ring-[#E31B23]/50`}
                        aria-label={`Denunciar ${user.nickname}`}
                        title="Denunciar jogador"
                      >
                        <Flag className="w-4 h-4" aria-hidden />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {user.knownAs && (
                <p className="text-xs text-[#8B93A7]">conhecido como {user.knownAs}</p>
              )}
              {user.description && (
                <p className="text-sm text-[#B8BEC9] leading-relaxed max-w-lg mx-auto sm:mx-0">
                  {user.description}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 text-[10px] font-mono uppercase tracking-wider text-[#8B93A7]">
                <span>Membro desde: {user.joinedAt}</span>
                <span className="hidden sm:inline text-[#2A3444]">•</span>
                <span>ID: {user.id}</span>
                <span className="hidden sm:inline text-[#2A3444]">•</span>
                <span>Conta: {accountId}</span>
              </div>

              {isEditable && (
                <div className="pt-1">
                  <Link to="/settings">
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Edit className="w-3.5 h-3.5" />}
                      className="rounded-lg"
                    >
                      EDITAR PERFIL
                    </Button>
                  </Link>
                </div>
              )}
            </div>
          </div>

          <div className="w-full lg:w-[280px] shrink-0">
            <div className="rounded-xl bg-[#0B0F15]/85 border border-[#1D2633] backdrop-blur-sm p-4">
              <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#E31B23] font-bold flex items-center gap-1.5 mb-3">
                <Shield className="w-3 h-3" aria-hidden />
                {isEditable ? 'Meu time' : 'Time'}
              </span>

              {team ? (
                <Link
                  to={paths.team(team.id)}
                  className="flex items-center gap-3 group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E31B23]/50 rounded-lg"
                >
                  <div className="w-12 h-12 rounded-lg bg-[#10151D] border border-[#1D2633] overflow-hidden shrink-0 flex items-center justify-center">
                    {isImageSrc(team.logo) ? (
                      <img
                        src={team.logo}
                        alt={team.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xl" aria-hidden>
                        {team.logo}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold uppercase tracking-wide text-white group-hover:text-[#E31B23] transition-colors truncate">
                      {team.name}
                    </p>
                    <p className="text-[10px] font-mono text-[#8B93A7] mt-0.5">
                      ID: {team.id}
                    </p>
                    <p className="text-[10px] font-mono text-[#8B93A7] mt-0.5">
                      CARGO: <span className="text-cyan-300">{teamRole}</span>
                    </p>
                    {inGameRole && (
                      <p className="text-[10px] font-mono text-[#8B93A7] mt-0.5">
                        FUNÇÃO: <span className="text-cyan-300">{inGameRole}</span>
                      </p>
                    )}
                  </div>
                </Link>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-[#8B93A7]">Sem time no momento.</p>
                  {isEditable && (
                    <Link to="/time">
                      <Button variant="outline" size="sm" fullWidth className="rounded-lg">
                        ENCONTRAR TIME
                      </Button>
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {isEditable && onBannerChange && (
        <ImageCropModal
          isOpen={Boolean(bannerCropSrc)}
          imageSrc={bannerCropSrc}
          title="Ajustar banner"
          aspect={PROFILE_BANNER_ASPECT}
          hint="Arraste para posicionar e use o zoom para enquadrar o banner. A área clara é o que aparece no topo do seu perfil."
          outputMaxWidth={1600}
          onCancel={() => setBannerCropSrc(null)}
          onConfirm={(cropped) => {
            onBannerChange(cropped);
            setBannerCropSrc(null);
          }}
        />
      )}

      {isEditable && onAvatarChange && (
        <ImageCropModal
          isOpen={Boolean(avatarCropSrc)}
          imageSrc={avatarCropSrc}
          title="Ajustar foto de perfil"
          aspect={1}
          cropShape="round"
          hint="Arraste para posicionar e use o zoom para enquadrar seu rosto no círculo. A área clara é a sua foto."
          outputMaxWidth={512}
          onCancel={() => setAvatarCropSrc(null)}
          onConfirm={(cropped) => {
            onAvatarChange(cropped);
            setAvatarCropSrc(null);
          }}
        />
      )}
    </section>
  );
};
