import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  AtSign,
  Camera,
  CheckCircle2,
  ChevronDown,
  Crosshair,
  Eye,
  FileText,
  Gamepad2,
  Hash,
  ImagePlus,
  Link2,
  Mail,
  Palette,
  Save,
  Settings as SettingsIcon,
  Share2,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { EmptyState } from '../components/ui/EmptyState';
import { ImageCropModal } from '../components/ui/ImageCropModal';
import { FormField } from '../components/admin/FormField';
import { IN_GAME_ROLE_LABELS, InGameRole } from '../types';
import {
  SOCIAL_NETWORKS,
  SocialNetworkKey,
  UserSocialLinks,
  cleanSocialLinks,
} from '../utils/socialNetworks';
import { paths } from '../utils/paths';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import '../components/admin/AdminDashboard.css';
import '../components/admin/CreateTournament.css';
import '../components/settings/Settings.css';

const IN_GAME_ROLE_OPTIONS: { value: InGameRole | ''; label: string }[] = [
  { value: 'RIFLE', label: IN_GAME_ROLE_LABELS.RIFLE },
  { value: 'SNA', label: IN_GAME_ROLE_LABELS.SNA },
  { value: '', label: 'Não definida' },
];

/** Mesma proporção do banner do perfil e do time (~1600×500) */
const PROFILE_BANNER_ASPECT = 16 / 5;

const DEFAULT_BANNER =
  'https://images.unsplash.com/photo-1519681393784-d120267933ba?w=1600&h=500&fit=crop&q=80';

const DESCRIPTION_MAX = 280;

const EMPTY_SOCIALS: UserSocialLinks = {
  facebook: '',
  youtube: '',
  instagram: '',
  twitter: '',
  tiktok: '',
  twitch: '',
  kick: '',
};

const SECTIONS = [
  { id: 'aparencia', label: 'Aparência', icon: Palette },
  { id: 'conta', label: 'Dados da conta', icon: UserIcon },
  { id: 'jogador', label: 'Perfil do jogador', icon: Crosshair },
  { id: 'redes', label: 'Redes sociais', icon: Share2 },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];
type FieldErrors = Partial<Record<'name' | 'nickname' | 'email' | 'customUrl', string>>;
type Feedback = { ok: boolean; text: string } | null;

const readImageFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Falha ao ler a imagem'));
    reader.readAsDataURL(file);
  });

const sanitizeCustomUrl = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 32);

const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const PageShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="sa-admin sa-ct sa-st">
    <div className="sa-admin__bg" aria-hidden>
      <div className="sa-admin__bg-base" />
      <div className="sa-admin__bg-grid" />
    </div>
    <div className="sa-ct__inner">{children}</div>
  </div>
);

export const Settings: React.FC = () => {
  const { currentUser, updateUserProfile } = useAuth();
  const [name, setName] = useState('');
  const [nickname, setNickname] = useState('');
  const [knownAs, setKnownAs] = useState('');
  const [email, setEmail] = useState('');
  const [accountId, setAccountId] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [description, setDescription] = useState('');
  const [socialLinks, setSocialLinks] = useState<UserSocialLinks>(EMPTY_SOCIALS);
  const [inGameRole, setInGameRole] = useState<InGameRole | ''>('');
  const [avatar, setAvatar] = useState('');
  const [banner, setBanner] = useState('');
  const [bannerCropSrc, setBannerCropSrc] = useState<string | null>(null);
  const [avatarCropSrc, setAvatarCropSrc] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [activeSection, setActiveSection] = useState<SectionId>('aparencia');

  useDocumentTitle('Configurações');

  useEffect(() => {
    if (!currentUser) return;
    setName(currentUser.name);
    setNickname(currentUser.nickname);
    setKnownAs(currentUser.knownAs || '');
    setEmail(currentUser.email);
    setAccountId(currentUser.accountId || '');
    setCustomUrl(currentUser.customUrl || '');
    setDescription(currentUser.description || '');
    setSocialLinks({ ...EMPTY_SOCIALS, ...currentUser.socialLinks });
    setInGameRole(currentUser.inGameRole ?? '');
    setAvatar(currentUser.avatar);
    setBanner(currentUser.banner || DEFAULT_BANNER);
  }, [currentUser]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveSection(visible[0].target.id as SectionId);
      },
      { rootMargin: '-90px 0px -55% 0px' }
    );
    SECTIONS.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [currentUser?.id]);

  const isDirty = useMemo(() => {
    if (!currentUser) return false;
    const saved = { ...EMPTY_SOCIALS, ...currentUser.socialLinks };
    return (
      name !== currentUser.name ||
      nickname !== currentUser.nickname ||
      knownAs !== (currentUser.knownAs || '') ||
      email !== currentUser.email ||
      accountId !== (currentUser.accountId || '') ||
      customUrl !== (currentUser.customUrl || '') ||
      description !== (currentUser.description || '') ||
      inGameRole !== (currentUser.inGameRole ?? '') ||
      avatar !== currentUser.avatar ||
      banner !== (currentUser.banner || DEFAULT_BANNER) ||
      SOCIAL_NETWORKS.some((n) => (socialLinks[n.key] || '') !== (saved[n.key] || ''))
    );
  }, [
    currentUser,
    name,
    nickname,
    knownAs,
    email,
    accountId,
    customUrl,
    description,
    inGameRole,
    avatar,
    banner,
    socialLinks,
  ]);

  if (!currentUser) {
    return (
      <div className="py-20 max-w-md mx-auto px-4">
        <EmptyState
          icon={<Users className="w-8 h-8" />}
          title="ACESSO NÃO AUTORIZADO"
          description="Faça login para gerenciar as configurações da conta."
          actionText="FAZER LOGIN"
          onAction={() => (window.location.href = '/login')}
        />
      </div>
    );
  }

  const flash = (next: Feedback) => {
    setFeedback(next);
    if (next?.ok) setTimeout(() => setFeedback(null), 3500);
  };

  const clearError = (key: keyof FieldErrors) =>
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));

  const openCrop = async (file: File | undefined, open: (src: string) => void) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      flash({ ok: false, text: 'Selecione um arquivo de imagem válido.' });
      return;
    }
    try {
      open(await readImageFile(file));
    } catch {
      flash({ ok: false, text: 'Não foi possível ler a imagem. Tente outro arquivo.' });
    }
  };

  const updateSocial = (key: SocialNetworkKey, value: string) => {
    setSocialLinks((prev) => ({ ...prev, [key]: value }));
  };

  const scrollToSection = (id: SectionId) => {
    setActiveSection(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const slug = sanitizeCustomUrl(customUrl);
    const nextErrors: FieldErrors = {};
    if (!name.trim()) nextErrors.name = 'Informe seu nome completo.';
    if (!nickname.trim()) nextErrors.nickname = 'Informe seu nickname.';
    if (!email.trim()) nextErrors.email = 'Informe seu e-mail.';
    else if (!isValidEmail(email.trim())) nextErrors.email = 'Informe um e-mail válido.';
    if (customUrl.trim() && slug.length < 3) {
      nextErrors.customUrl = 'Use pelo menos 3 caracteres (letras, números, - ou _).';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      flash({ ok: false, text: 'Revise os campos destacados antes de salvar.' });
      scrollToSection(nextErrors.customUrl && Object.keys(nextErrors).length === 1 ? 'jogador' : 'conta');
      return;
    }

    const cleanedSocials = cleanSocialLinks(socialLinks);
    updateUserProfile({
      name: name.trim(),
      nickname: nickname.trim(),
      knownAs: knownAs.trim() || undefined,
      email: email.trim(),
      accountId: accountId.trim() || undefined,
      customUrl: slug || undefined,
      description: description.trim() || undefined,
      socialLinks: cleanedSocials,
      inGameRole: inGameRole || undefined,
      avatar,
      banner: banner === DEFAULT_BANNER ? currentUser.banner : banner,
    });
    setCustomUrl(slug);
    setSocialLinks({ ...EMPTY_SOCIALS, ...cleanedSocials });
    flash({ ok: true, text: 'Configurações salvas com sucesso.' });
  };

  const connectedSocials = SOCIAL_NETWORKS.filter((n) => (socialLinks[n.key] || '').trim()).length;
  const previewNick = nickname.trim() || currentUser.nickname;

  return (
    <PageShell>
      <Link to={paths.player(currentUser.id)} className="sa-ct-back">
        <ArrowLeft aria-hidden />
        Voltar para o perfil
      </Link>

      <header className="sa-ct-header">
        <span className="sa-ct-header__eyebrow">
          <SettingsIcon aria-hidden />
          Conta
        </span>
        <h1 className="sa-ct-header__title font-display">Configurações</h1>
        <p className="sa-ct-header__subtitle">
          Personalize seu perfil, dados da conta e redes sociais exibidas para a comunidade.
        </p>
      </header>

      {feedback && (
        <div
          className={`sa-ct-alert ${feedback.ok ? 'sa-ct-alert--success' : 'sa-ct-alert--error'}`}
          role={feedback.ok ? 'status' : 'alert'}
        >
          {feedback.ok ? <CheckCircle2 aria-hidden /> : <AlertTriangle aria-hidden />}
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="sa-st-layout" noValidate>
        <aside className="sa-st-aside">
          <div className="sa-st-mini">
            <img src={avatar} alt="" className="sa-st-mini__avatar" />
            <div className="min-w-0">
              <p className="sa-st-mini__nick font-display">{previewNick}</p>
              <p className="sa-st-mini__meta">ID: {currentUser.id}</p>
            </div>
          </div>
          <nav className="sa-st-nav" aria-label="Seções das configurações">
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`sa-st-nav__item ${activeSection === id ? 'is-active' : ''}`}
                aria-current={activeSection === id ? 'true' : undefined}
                onClick={() => scrollToSection(id)}
              >
                <Icon aria-hidden />
                {label}
              </button>
            ))}
          </nav>
        </aside>

        <div className="sa-st-main">
          {/* ── Aparência ── */}
          <section id="aparencia" className="sa-ct-card sa-st-section" aria-labelledby="st-look-title">
            <h2 className="sa-ct-card__title font-display" id="st-look-title">
              <Palette aria-hidden />
              Aparência do perfil
            </h2>
            <p className="sa-st-desc">
              Prévia de como seu banner e sua foto aparecem no topo do perfil.
            </p>

            <div className="sa-st-preview">
              <div className="sa-st-preview__banner">
                <img src={banner} alt="Banner do perfil" />
                <div className="sa-st-preview__shade" aria-hidden />
                <label className="sa-ct-banner__btn sa-st-preview__banner-btn">
                  <ImagePlus aria-hidden />
                  Trocar banner
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      void openCrop(e.target.files?.[0], setBannerCropSrc);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              <div className="sa-st-preview__identity">
                <div className="sa-st-preview__avatar">
                  <img src={avatar} alt="Foto de perfil" />
                  <label className="sa-st-preview__camera" title="Trocar foto">
                    <Camera aria-hidden />
                    <span className="sr-only">Trocar foto de perfil</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        void openCrop(e.target.files?.[0], setAvatarCropSrc);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <div className="sa-st-preview__text">
                  <p className="sa-st-preview__nick">{previewNick.toLowerCase()}</p>
                  {knownAs.trim() && (
                    <p className="sa-st-preview__known">conhecido como {knownAs.trim()}</p>
                  )}
                  {inGameRole && (
                    <span className="sa-st-role">
                      <Crosshair aria-hidden />
                      {IN_GAME_ROLE_LABELS[inGameRole]}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <ul className="sa-st-hints">
              <li>
                <strong>Banner</strong> proporção 16:5 · recomendado 1600 × 500 px
              </li>
              <li>
                <strong>Foto</strong> quadrada · você ajusta o enquadramento e o zoom antes de aplicar
              </li>
            </ul>
          </section>

          {/* ── Dados da conta ── */}
          <section id="conta" className="sa-ct-card sa-st-section" aria-labelledby="st-account-title">
            <h2 className="sa-ct-card__title font-display" id="st-account-title">
              <UserIcon aria-hidden />
              Dados da conta
            </h2>

            <div className="sa-ct-grid sa-ct-grid--2">
              <FormField id="st-name" label="Nome completo" required error={errors.name}>
                <div className="sa-ct-control">
                  <UserIcon className="sa-ct-control__icon" aria-hidden />
                  <input
                    id="st-name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearError('name');
                    }}
                    className="sa-ct-input"
                    placeholder="Seu nome"
                    autoComplete="name"
                    aria-invalid={Boolean(errors.name)}
                  />
                </div>
              </FormField>
              <FormField id="st-nickname" label="Nickname" required error={errors.nickname}>
                <div className="sa-ct-control">
                  <Gamepad2 className="sa-ct-control__icon" aria-hidden />
                  <input
                    id="st-nickname"
                    value={nickname}
                    onChange={(e) => {
                      setNickname(e.target.value);
                      clearError('nickname');
                    }}
                    className="sa-ct-input"
                    placeholder="Seu nick no jogo"
                    autoComplete="nickname"
                    spellCheck={false}
                    aria-invalid={Boolean(errors.nickname)}
                  />
                </div>
              </FormField>
              <FormField id="st-known-as" label="Conhecido como">
                <div className="sa-ct-control">
                  <AtSign className="sa-ct-control__icon" aria-hidden />
                  <input
                    id="st-known-as"
                    value={knownAs}
                    onChange={(e) => setKnownAs(e.target.value)}
                    className="sa-ct-input"
                    placeholder="Apelido (opcional)"
                  />
                </div>
              </FormField>
              <FormField id="st-account-id" label="ID da conta">
                <div className="sa-ct-control">
                  <Hash className="sa-ct-control__icon" aria-hidden />
                  <input
                    id="st-account-id"
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="sa-ct-input"
                    placeholder="Ex: #SA-1234"
                    spellCheck={false}
                  />
                </div>
              </FormField>
              <FormField id="st-email" label="E-mail" required error={errors.email} className="sa-ct-span-2">
                <div className="sa-ct-control">
                  <Mail className="sa-ct-control__icon" aria-hidden />
                  <input
                    id="st-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearError('email');
                    }}
                    className="sa-ct-input"
                    placeholder="voce@email.com"
                    autoComplete="email"
                    aria-invalid={Boolean(errors.email)}
                  />
                </div>
              </FormField>
            </div>
          </section>

          {/* ── Perfil do jogador ── */}
          <section id="jogador" className="sa-ct-card sa-st-section" aria-labelledby="st-player-title">
            <h2 className="sa-ct-card__title font-display" id="st-player-title">
              <Crosshair aria-hidden />
              Perfil do jogador
            </h2>

            <div className="sa-ct-stack">
              <div className="sa-ct-grid sa-ct-grid--2">
                <FormField id="st-role" label="Função in-game">
                  <div className="sa-ct-control">
                    <Crosshair className="sa-ct-control__icon" aria-hidden />
                    <select
                      id="st-role"
                      value={inGameRole}
                      onChange={(e) => setInGameRole(e.target.value as InGameRole | '')}
                      className="sa-ct-input sa-ct-input--select"
                      aria-describedby="st-role-help"
                    >
                      {IN_GAME_ROLE_OPTIONS.map((option) => (
                        <option key={option.value || 'none'} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="sa-ct-control__chevron" aria-hidden />
                  </div>
                  <p className="sa-st-help" id="st-role-help">
                    Exibida no seu perfil e na lineup do seu time.
                  </p>
                </FormField>

                <FormField id="st-url" label="URL personalizada" error={errors.customUrl}>
                  <div className="sa-st-addon">
                    <span className="sa-st-addon__prefix">
                      <Link2 aria-hidden />
                      /perfil/
                    </span>
                    <input
                      id="st-url"
                      value={customUrl}
                      onChange={(e) => {
                        setCustomUrl(sanitizeCustomUrl(e.target.value));
                        clearError('customUrl');
                      }}
                      className="sa-ct-input sa-ct-input--plain"
                      placeholder="seu-nick"
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={Boolean(errors.customUrl)}
                      aria-describedby="st-url-help"
                    />
                  </div>
                  <p className="sa-st-help" id="st-url-help">
                    Link principal:{' '}
                    <Link to={paths.player(currentUser.id)}>/perfil/{currentUser.id}</Link>
                  </p>
                </FormField>
              </div>

              <FormField id="st-description" label="Descrição">
                <div className="sa-ct-control sa-ct-control--textarea">
                  <FileText className="sa-ct-control__icon" aria-hidden />
                  <textarea
                    id="st-description"
                    value={description}
                    maxLength={DESCRIPTION_MAX}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={4}
                    className="sa-ct-input sa-ct-textarea"
                    placeholder="Conte um pouco sobre você, seu estilo de jogo, disponibilidade..."
                  />
                </div>
                <span className="sa-ct-counter">
                  {description.length}/{DESCRIPTION_MAX}
                </span>
              </FormField>
            </div>
          </section>

          {/* ── Redes sociais ── */}
          <section id="redes" className="sa-ct-card sa-st-section" aria-labelledby="st-social-title">
            <div className="sa-st-card-head">
              <h2 className="sa-ct-card__title font-display" id="st-social-title">
                <Share2 aria-hidden />
                Redes sociais
              </h2>
              <span className={`sa-st-pill ${connectedSocials > 0 ? 'is-ok' : ''}`}>
                <strong>
                  {connectedSocials}/{SOCIAL_NETWORKS.length}
                </strong>
                conectadas
              </span>
            </div>
            <p className="sa-st-desc">Informe apenas o @ ou o usuário. Os links aparecem no seu perfil.</p>

            <div className="sa-st-socials">
              {SOCIAL_NETWORKS.map((network) => {
                const value = socialLinks[network.key] || '';
                const connected = value.trim().length > 0;
                const inputId = `st-social-${network.key}`;
                return (
                  <div key={network.key} className={`sa-st-social ${connected ? 'is-connected' : ''}`}>
                    <label htmlFor={inputId} className="sa-st-social__head">
                      <span className="sa-st-social__icon">{network.icon}</span>
                      <span className="sa-st-social__name">{network.label}</span>
                      {connected && (
                        <CheckCircle2 className="sa-st-social__check" aria-label="Conectada" />
                      )}
                    </label>
                    <div className="sa-st-addon">
                      <span className="sa-st-addon__prefix">{network.prefix}</span>
                      <input
                        id={inputId}
                        value={value}
                        onChange={(e) => updateSocial(network.key, e.target.value)}
                        className="sa-ct-input sa-ct-input--plain"
                        placeholder={network.placeholder}
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <div className={`sa-st-savebar ${isDirty ? 'is-dirty' : ''}`}>
            <p className="sa-st-savebar__status" aria-live="polite">
              <span className="sa-st-savebar__dot" aria-hidden />
              {isDirty ? 'Você tem alterações não salvas' : 'Tudo salvo'}
            </p>
            <div className="sa-st-savebar__actions">
              <Link to={paths.player(currentUser.id)} className="sa-ct-btn sa-ct-btn--ghost">
                <Eye aria-hidden />
                Ver perfil
              </Link>
              <button type="submit" className="sa-ct-btn sa-ct-btn--primary" disabled={!isDirty}>
                <Save aria-hidden />
                Salvar alterações
              </button>
            </div>
          </div>
        </div>
      </form>

      <ImageCropModal
        isOpen={Boolean(bannerCropSrc)}
        imageSrc={bannerCropSrc}
        title="Ajustar banner"
        aspect={PROFILE_BANNER_ASPECT}
        hint="Arraste para posicionar e use o zoom para enquadrar o banner. A área clara é o que aparece no topo do seu perfil."
        outputMaxWidth={1600}
        onCancel={() => setBannerCropSrc(null)}
        onConfirm={(cropped) => {
          setBanner(cropped);
          setBannerCropSrc(null);
          flash({ ok: true, text: 'Banner ajustado. Clique em "Salvar alterações" para aplicar.' });
        }}
      />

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
          setAvatar(cropped);
          setAvatarCropSrc(null);
          flash({ ok: true, text: 'Foto ajustada. Clique em "Salvar alterações" para aplicar.' });
        }}
      />
    </PageShell>
  );
};
