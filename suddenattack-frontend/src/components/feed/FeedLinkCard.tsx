import React, { useState } from 'react';
import { ExternalLink, Globe, Loader2, Play, Video, X } from 'lucide-react';
import { FeedLink, FeedLinkKind, FeedLinkProvider } from '../../types';
import { SOCIAL_NETWORKS } from '../../utils/socialNetworks';
import { buildEmbedSrc, linkHostname } from '../../utils/linkPreview';
import { cn } from '../../utils/cn';

const PROVIDERS: Record<FeedLinkProvider, { label: string; color: string }> = {
  youtube: { label: 'YouTube', color: '#ff0033' },
  twitch: { label: 'Twitch', color: '#9146ff' },
  kick: { label: 'Kick', color: '#53fc18' },
  vimeo: { label: 'Vimeo', color: '#1ab7ea' },
  tiktok: { label: 'TikTok', color: '#ff0050' },
  web: { label: 'Link', color: '#8b98aa' },
};

const KIND_LABELS: Record<FeedLinkKind, string> = {
  video: 'Vídeo',
  short: 'Short',
  live: 'Live',
  clip: 'Clipe',
  channel: 'Canal',
  link: 'Link',
};

export const ProviderIcon: React.FC<{ provider: FeedLinkProvider; url?: string }> = ({
  provider,
  url,
}) => {
  const social = SOCIAL_NETWORKS.find((n) => n.key === provider);
  if (social) return <>{social.icon}</>;
  if (provider === 'vimeo') return <Video className="w-5 h-5 text-[#1ab7ea]" aria-hidden />;
  if (url) {
    return (
      <img
        src={`https://www.google.com/s2/favicons?domain=${linkHostname(url)}&sz=64`}
        alt=""
        className="w-5 h-5 rounded"
        onError={(e) => (e.currentTarget.style.display = 'none')}
      />
    );
  }
  return <Globe className="w-5 h-5 text-[#8b98aa]" aria-hidden />;
};

interface FeedLinkCardProps {
  link: FeedLink;
  /** Prévia no composer: sem player, com botão de remover */
  onRemove?: () => void;
}

export const FeedLinkCard: React.FC<FeedLinkCardProps> = ({ link, onRemove }) => {
  const [playing, setPlaying] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const provider = PROVIDERS[link.provider];
  const embedSrc = buildEmbedSrc(link);
  const canPlay = Boolean(embedSrc) && !onRemove;
  const hasMedia = Boolean(embedSrc || (link.thumbnail && !thumbFailed));
  const host = linkHostname(link.url);
  const isLive = link.kind === 'live';

  return (
    <div
      className={cn('sa-feed-link', link.vertical && 'is-vertical', !hasMedia && 'is-compact')}
      data-provider={link.provider}
      style={{ '--link-color': provider.color } as React.CSSProperties}
    >
      {onRemove && (
        <button
          type="button"
          className="sa-feed-link__remove"
          onClick={onRemove}
          aria-label="Remover link"
        >
          <X aria-hidden />
        </button>
      )}

      {hasMedia && (
        <div className="sa-feed-link__media">
          {playing && embedSrc ? (
            <iframe
              src={embedSrc}
              title={link.title}
              className="sa-feed-link__player"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <button
              type="button"
              className="sa-feed-link__cover"
              onClick={() => canPlay && setPlaying(true)}
              disabled={!canPlay}
              aria-label={canPlay ? `Reproduzir: ${link.title}` : link.title}
            >
              {link.thumbnail && !thumbFailed ? (
                <img
                  src={link.thumbnail}
                  alt=""
                  loading="lazy"
                  className="sa-feed-link__thumb"
                  onError={() => setThumbFailed(true)}
                />
              ) : (
                <span className="sa-feed-link__placeholder" aria-hidden>
                  <span className="sa-feed-link__placeholder-icon">
                    <ProviderIcon provider={link.provider} url={link.url} />
                  </span>
                  {link.author && <span className="sa-feed-link__placeholder-name">{link.author}</span>}
                </span>
              )}
              <span className="sa-feed-link__shade" aria-hidden />
              <span className="sa-feed-link__badges">
                <span className="sa-feed-link__provider">
                  <ProviderIcon provider={link.provider} url={link.url} />
                  {provider.label}
                </span>
                <span className={cn('sa-feed-link__kind', isLive && 'is-live')}>
                  {isLive && <span className="sa-feed-link__live-dot" aria-hidden />}
                  {KIND_LABELS[link.kind]}
                </span>
              </span>
              {canPlay && (
                <span className="sa-feed-link__play" aria-hidden>
                  <Play />
                </span>
              )}
            </button>
          )}
        </div>
      )}

      <a
        href={link.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="sa-feed-link__info"
      >
        {!hasMedia && (
          <span className="sa-feed-link__icon">
            <ProviderIcon provider={link.provider} url={link.url} />
          </span>
        )}
        <span className="sa-feed-link__text">
          <span className="sa-feed-link__title">{link.title}</span>
          <span className="sa-feed-link__meta">
            {link.author && <span className="sa-feed-link__author">{link.author}</span>}
            <span>{host}</span>
          </span>
        </span>
        <ExternalLink className="sa-feed-link__external" aria-label="Abrir em nova aba" />
      </a>
    </div>
  );
};

export const FeedLinkLoading: React.FC<{ url: string; onCancel: () => void }> = ({ url, onCancel }) => (
  <div className="sa-feed-link is-compact is-loading" role="status">
    <button type="button" className="sa-feed-link__remove" onClick={onCancel} aria-label="Cancelar link">
      <X aria-hidden />
    </button>
    <div className="sa-feed-link__info">
      <span className="sa-feed-link__icon">
        <Loader2 className="sa-feed-spin" aria-hidden />
      </span>
      <span className="sa-feed-link__text">
        <span className="sa-feed-link__title">Carregando informações do link...</span>
        <span className="sa-feed-link__meta">
          <span>{linkHostname(url)}</span>
        </span>
      </span>
    </div>
  </div>
);
