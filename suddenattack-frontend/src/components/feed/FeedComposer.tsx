import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, BarChart3, ImagePlus, Link2, Loader2, Plus, Send, X } from 'lucide-react';
import { FeedLink, User } from '../../types';
import { findFirstUrl, parseLink, resolveLink } from '../../utils/linkPreview';
import { FeedLinkCard, FeedLinkLoading, ProviderIcon } from './FeedLinkCard';
import {
  FEED_IMAGES_MAX,
  FEED_POLL_OPTIONS_MAX,
  FEED_POLL_OPTIONS_MIN,
  FEED_POLL_OPTION_MAX,
  FEED_TEXT_MAX,
  useFeed,
} from '../../context/FeedContext';
import { cn } from '../../utils/cn';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const POLL_DURATIONS = [
  { hours: 24, label: '1 dia' },
  { hours: 72, label: '3 dias' },
  { hours: 168, label: '7 dias' },
];

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Falha ao ler a imagem'));
    reader.readAsDataURL(file);
  });

const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');

interface FeedComposerProps {
  user: User;
  onPublished: (postId: string) => void;
}

export const FeedComposer: React.FC<FeedComposerProps> = ({ user, onPublished }) => {
  const { createPost } = useFeed();
  const [text, setText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollHours, setPollHours] = useState(POLL_DURATIONS[0].hours);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [loadingImages, setLoadingImages] = useState(false);
  const [link, setLink] = useState<FeedLink | null>(null);
  const [linkLoadingUrl, setLinkLoadingUrl] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [linkError, setLinkError] = useState('');
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const linkRequest = useRef(0);
  /** Links removidos pelo usuário não são detectados de novo no texto */
  const dismissedUrls = useRef(new Set<string>());

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  }, [text]);

  useEffect(() => {
    if (linkOpen) linkInputRef.current?.focus();
  }, [linkOpen]);

  const attachLink = async (raw: string, auto = false) => {
    const parsed = parseLink(raw);
    if (!parsed) {
      if (!auto) setLinkError('Cole um link válido, por exemplo https://youtube.com/watch?v=...');
      return;
    }
    if (auto && parsed.provider === 'web') return;
    const requestId = ++linkRequest.current;
    setLinkError('');
    setLinkOpen(false);
    setLinkInput('');
    setLinkLoadingUrl(parsed.url);
    const resolved = await resolveLink(parsed);
    if (requestId !== linkRequest.current) return;
    setLinkLoadingUrl(null);
    setLink(resolved);
  };

  const removeLink = () => {
    linkRequest.current += 1;
    if (link) dismissedUrls.current.add(link.url);
    if (linkLoadingUrl) dismissedUrls.current.add(linkLoadingUrl);
    const typed = findFirstUrl(text);
    if (typed) dismissedUrls.current.add(typed);
    setLink(null);
    setLinkLoadingUrl(null);
  };

  useEffect(() => {
    if (link || linkLoadingUrl) return;
    const url = findFirstUrl(text);
    if (!url || dismissedUrls.current.has(url)) return;
    const timer = window.setTimeout(() => {
      const normalized = parseLink(url)?.url;
      if (normalized && dismissedUrls.current.has(normalized)) return;
      void attachLink(url, true);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [text, link, linkLoadingUrl]);

  const addFiles = async (files: File[]) => {
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      if (files.length > 0) setError('Apenas arquivos de imagem são permitidos.');
      return;
    }
    const free = FEED_IMAGES_MAX - images.length;
    if (free <= 0) {
      setError(`Você pode adicionar no máximo ${FEED_IMAGES_MAX} imagens por post.`);
      return;
    }
    const tooBig = imageFiles.filter((f) => f.size > MAX_IMAGE_BYTES);
    const valid = imageFiles.filter((f) => f.size <= MAX_IMAGE_BYTES);
    const accepted = valid.slice(0, free);

    setLoadingImages(true);
    try {
      const urls = await Promise.all(accepted.map(readAsDataUrl));
      setImages((prev) => [...prev, ...urls].slice(0, FEED_IMAGES_MAX));
    } catch {
      setError('Não foi possível ler uma das imagens. Tente novamente.');
      return;
    } finally {
      setLoadingImages(false);
    }

    const warnings: string[] = [];
    if (tooBig.length > 0) {
      warnings.push(
        tooBig.length === 1
          ? '1 imagem acima de 5 MB foi ignorada.'
          : `${tooBig.length} imagens acima de 5 MB foram ignoradas.`
      );
    }
    if (valid.length > free) warnings.push(`Limite de ${FEED_IMAGES_MAX} imagens por post.`);
    setError(warnings.join(' '));
  };

  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
    setError('');
  };

  const togglePoll = () => {
    setPollOpen((open) => !open);
    setError('');
    if (pollOpen) setPollOptions(['', '']);
    textRef.current?.focus();
  };

  const updateOption = (index: number, value: string) => {
    setPollOptions((prev) => prev.map((o, i) => (i === index ? value.slice(0, FEED_POLL_OPTION_MAX) : o)));
  };

  const trimmed = text.trim();
  const filledOptions = pollOptions.filter((o) => o.trim()).length;
  const pollValid = !pollOpen || (filledOptions >= FEED_POLL_OPTIONS_MIN && trimmed.length > 0);
  const hasContent = trimmed.length > 0 || images.length > 0 || Boolean(link);
  const overLimit = text.length > FEED_TEXT_MAX;
  const canPublish = hasContent && pollValid && !overLimit && !loadingImages && !linkLoadingUrl;

  const disabledReason = loadingImages
    ? 'Carregando imagens...'
    : linkLoadingUrl
      ? 'Carregando informações do link...'
    : overLimit
      ? `Reduza o texto para até ${FEED_TEXT_MAX} caracteres.`
      : pollOpen && !trimmed
        ? 'Escreva a pergunta da enquete.'
        : pollOpen && filledOptions < FEED_POLL_OPTIONS_MIN
          ? `Preencha pelo menos ${FEED_POLL_OPTIONS_MIN} opções.`
          : !hasContent
            ? 'Escreva algo, adicione uma imagem ou um link.'
            : '';

  const publish = () => {
    if (!canPublish) return;
    const result = createPost({
      text,
      images,
      poll: pollOpen ? { options: pollOptions, durationHours: pollHours } : undefined,
      link: link ?? undefined,
    });
    if (!result.ok || !result.postId) {
      setError(result.message ?? 'Não foi possível publicar.');
      return;
    }
    setText('');
    setImages([]);
    setLink(null);
    setLinkOpen(false);
    setLinkInput('');
    dismissedUrls.current.clear();
    setPollOpen(false);
    setPollOptions(['', '']);
    setPollHours(POLL_DURATIONS[0].hours);
    setError('');
    onPublished(result.postId);
  };

  const counterTone =
    text.length > FEED_TEXT_MAX ? 'is-over' : text.length > FEED_TEXT_MAX * 0.9 ? 'is-warn' : '';

  return (
    <section
      className={cn('sa-feed-card sa-feed-composer', dragging && 'is-dragging')}
      aria-label="Criar post"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        void addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="sa-feed-composer__row">
        <img src={user.avatar} alt="" className="sa-feed-avatar sa-feed-avatar--md" />
        <div className="sa-feed-composer__body">
          <label htmlFor="feed-composer-text" className="sr-only">
            Texto do post
          </label>
          <textarea
            id="feed-composer-text"
            ref={textRef}
            value={text}
            rows={2}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                publish();
              }
            }}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
              if (files.length > 0) {
                e.preventDefault();
                void addFiles(files);
              }
            }}
            placeholder={
              pollOpen
                ? 'Faça uma pergunta para a enquete...'
                : `No que você está pensando, ${user.nickname}?`
            }
            className="sa-feed-composer__input"
          />

          {(images.length > 0 || loadingImages) && (
            <div className="sa-feed-composer__thumbs">
              {images.map((src, index) => (
                <div key={`${index}-${src.slice(-16)}`} className="sa-feed-composer__thumb">
                  <img src={src} alt={`Imagem ${index + 1}`} />
                  <button
                    type="button"
                    onClick={() => removeImage(index)}
                    className="sa-feed-composer__thumb-remove"
                    aria-label={`Remover imagem ${index + 1}`}
                  >
                    <X aria-hidden />
                  </button>
                </div>
              ))}
              {loadingImages && (
                <div className="sa-feed-composer__thumb is-loading" aria-label="Carregando imagem">
                  <Loader2 className="sa-feed-spin" aria-hidden />
                </div>
              )}
              {!loadingImages && images.length < FEED_IMAGES_MAX && (
                <button
                  type="button"
                  className="sa-feed-composer__thumb is-add"
                  onClick={() => fileRef.current?.click()}
                  aria-label="Adicionar mais imagens"
                >
                  <Plus aria-hidden />
                  <span>
                    {images.length}/{FEED_IMAGES_MAX}
                  </span>
                </button>
              )}
            </div>
          )}

          {pollOpen && (
            <div className="sa-feed-poll-editor">
              <div className="sa-feed-poll-editor__head">
                <span>
                  <BarChart3 aria-hidden />
                  Enquete
                </span>
                <button type="button" onClick={togglePoll} className="sa-feed-link-btn is-danger">
                  Remover enquete
                </button>
              </div>

              <div className="sa-feed-poll-editor__options">
                {pollOptions.map((option, index) => (
                  <div key={index} className="sa-feed-poll-editor__option">
                    <input
                      value={option}
                      onChange={(e) => updateOption(index, e.target.value)}
                      placeholder={`Opção ${index + 1}${index < FEED_POLL_OPTIONS_MIN ? '' : ' (opcional)'}`}
                      aria-label={`Opção ${index + 1}`}
                      className="sa-feed-input"
                      maxLength={FEED_POLL_OPTION_MAX}
                    />
                    <span className="sa-feed-poll-editor__count">
                      {option.length}/{FEED_POLL_OPTION_MAX}
                    </span>
                    {pollOptions.length > FEED_POLL_OPTIONS_MIN && (
                      <button
                        type="button"
                        onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== index))}
                        className="sa-feed-icon-btn"
                        aria-label={`Remover opção ${index + 1}`}
                      >
                        <X aria-hidden />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="sa-feed-poll-editor__footer">
                {pollOptions.length < FEED_POLL_OPTIONS_MAX ? (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="sa-feed-link-btn"
                  >
                    <Plus aria-hidden />
                    Adicionar opção
                  </button>
                ) : (
                  <span className="sa-feed-muted">Máximo de {FEED_POLL_OPTIONS_MAX} opções</span>
                )}
                <div className="sa-feed-segment" role="radiogroup" aria-label="Duração da enquete">
                  {POLL_DURATIONS.map((d) => (
                    <button
                      key={d.hours}
                      type="button"
                      role="radio"
                      aria-checked={pollHours === d.hours}
                      onClick={() => setPollHours(d.hours)}
                      className="sa-feed-segment__btn"
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {linkOpen && !link && !linkLoadingUrl && (
            <div className="sa-feed-poll-editor sa-feed-link-editor">
              <div className="sa-feed-poll-editor__head">
                <span>
                  <Link2 aria-hidden />
                  Link de vídeo ou live
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLinkOpen(false);
                    setLinkError('');
                  }}
                  className="sa-feed-link-btn is-danger"
                >
                  Cancelar
                </button>
              </div>
              <form
                className="sa-feed-link-editor__row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void attachLink(linkInput);
                }}
              >
                <input
                  ref={linkInputRef}
                  value={linkInput}
                  onChange={(e) => {
                    setLinkInput(e.target.value);
                    setLinkError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setLinkOpen(false);
                    }
                  }}
                  placeholder="Cole o link: youtube.com/watch?v=..., twitch.tv/canal, kick.com/canal"
                  aria-label="Link do vídeo ou live"
                  className="sa-feed-input"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                />
                <button
                  type="submit"
                  className="sa-feed-btn sa-feed-btn--primary"
                  disabled={!linkInput.trim()}
                >
                  Adicionar
                </button>
              </form>
              <div className="sa-feed-link-editor__providers" aria-label="Plataformas suportadas">
                {(['youtube', 'twitch', 'kick', 'tiktok', 'vimeo'] as const).map((p) => (
                  <span key={p} className="sa-feed-link-editor__provider" title={p}>
                    <ProviderIcon provider={p} />
                  </span>
                ))}
                <span className="sa-feed-muted">e qualquer site</span>
              </div>
              {linkError && <p className="sa-feed-link-editor__error">{linkError}</p>}
            </div>
          )}

          {linkLoadingUrl && <FeedLinkLoading url={linkLoadingUrl} onCancel={removeLink} />}
          {link && <FeedLinkCard link={link} onRemove={removeLink} />}

          {error && (
            <p className="sa-feed-composer__error" role="alert">
              <AlertTriangle aria-hidden />
              {error}
            </p>
          )}
        </div>
      </div>

      <div className="sa-feed-composer__footer">
        <div className="sa-feed-composer__tools">
          <button
            type="button"
            className="sa-feed-tool"
            onClick={() => fileRef.current?.click()}
            disabled={images.length >= FEED_IMAGES_MAX || loadingImages}
            title={`Adicionar imagens (até ${FEED_IMAGES_MAX})`}
          >
            <ImagePlus aria-hidden />
            <span>Imagem</span>
          </button>
          <button
            type="button"
            className={cn('sa-feed-tool', pollOpen && 'is-active')}
            onClick={togglePoll}
            aria-pressed={pollOpen}
            title="Criar enquete"
          >
            <BarChart3 aria-hidden />
            <span>Enquete</span>
          </button>
          <button
            type="button"
            className={cn('sa-feed-tool', (linkOpen || link || linkLoadingUrl) && 'is-active')}
            onClick={() => {
              if (link || linkLoadingUrl) return;
              setLinkOpen((open) => !open);
              setLinkError('');
            }}
            aria-pressed={linkOpen || Boolean(link)}
            disabled={Boolean(link || linkLoadingUrl)}
            title={link ? 'Remova o link atual para adicionar outro' : 'Adicionar link de vídeo ou live'}
          >
            <Link2 aria-hidden />
            <span>Link</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              void addFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </div>

        <div className="sa-feed-composer__submit">
          {text.length > 0 && (
            <span className={cn('sa-feed-composer__counter', counterTone)}>
              {text.length}/{FEED_TEXT_MAX}
            </span>
          )}
          <span className="sa-feed-kbd" aria-hidden>
            Ctrl + Enter
          </span>
          <button
            type="button"
            onClick={publish}
            disabled={!canPublish}
            title={disabledReason || 'Publicar (Ctrl + Enter)'}
            className="sa-feed-btn sa-feed-btn--primary"
          >
            <Send aria-hidden />
            Publicar
          </button>
        </div>
      </div>

      {dragging && (
        <div className="sa-feed-composer__drop" aria-hidden>
          <ImagePlus />
          Solte as imagens para anexar
        </div>
      )}
    </section>
  );
};
