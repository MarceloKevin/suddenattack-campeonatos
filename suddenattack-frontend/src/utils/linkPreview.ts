import { FeedLink, FeedLinkKind } from '../types';

const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/i;
const TRAILING_PUNCTUATION = /[),.!?;:'"]+$/;

const TWITCH_RESERVED = new Set([
  'directory', 'videos', 'settings', 'subscriptions', 'inventory', 'wallet', 'drops', 'search',
  'downloads', 'jobs', 'p', 'turbo', 'prime', 'friends', 'messages', 'login', 'signup',
]);
const KICK_RESERVED = new Set(['categories', 'category', 'browse', 'following', 'search', 'video', 'clips']);

interface ParsedLink extends Omit<FeedLink, 'title'> {
  fallbackTitle: string;
  /** Endpoints oEmbed tentados em ordem até um retornar título */
  oembed: string[];
}

const noembed = (url: string) => `https://noembed.com/embed?url=${encodeURIComponent(url)}`;

/** Primeiro link http(s) do texto, sem pontuação final */
export const findFirstUrl = (text: string) =>
  text.match(URL_IN_TEXT)?.[0].replace(TRAILING_PUNCTUATION, '') ?? null;

const toUrl = (raw: string): URL | null => {
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return url.hostname.includes('.') ? url : null;
  } catch {
    return null;
  }
};

/** "90", "90s", "1m30s", "1h2m3s" → segundos */
const parseStart = (value: string | null) => {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const match = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match) return 0;
  const [, h = '0', m = '0', s = '0'] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
};

const youtubeVideo = (url: string, id: string, kind: FeedLinkKind, start: number): ParsedLink => ({
  url,
  provider: 'youtube',
  kind,
  vertical: kind === 'short',
  thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0${start ? `&start=${start}` : ''}`,
  fallbackTitle:
    kind === 'short' ? 'Short do YouTube' : kind === 'live' ? 'Live no YouTube' : 'Vídeo do YouTube',
  oembed: [
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`,
    noembed(`https://www.youtube.com/watch?v=${id}`),
  ],
});

/** Identifica plataforma, tipo e player embutido a partir da URL (sem rede) */
export const parseLink = (raw: string): ParsedLink | null => {
  const u = toUrl(raw);
  if (!u) return null;
  const url = u.toString();
  const host = u.hostname.toLowerCase().replace(/^(www|m|music|mobile)\./, '');
  const parts = u.pathname.split('/').filter(Boolean);

  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    const start = parseStart(u.searchParams.get('t') ?? u.searchParams.get('start'));
    let id: string | undefined;
    let kind: FeedLinkKind = 'video';
    if (host === 'youtu.be') id = parts[0];
    else if (u.pathname === '/watch') id = u.searchParams.get('v') ?? undefined;
    else if (['shorts', 'live', 'embed'].includes(parts[0])) {
      id = parts[1];
      if (parts[0] === 'shorts') kind = 'short';
      if (parts[0] === 'live') kind = 'live';
    }
    if (id && /^[\w-]{11}$/.test(id)) return youtubeVideo(url, id, kind, start);

    if (parts[0] === 'channel' && parts[1] && parts[2] === 'live') {
      return {
        url,
        provider: 'youtube',
        kind: 'live',
        embedUrl: `https://www.youtube-nocookie.com/embed/live_stream?channel=${parts[1]}&autoplay=1`,
        fallbackTitle: 'Live no YouTube',
        oembed: [],
      };
    }
    if (parts[0]?.startsWith('@')) {
      return {
        url,
        provider: 'youtube',
        kind: 'channel',
        author: parts[0],
        fallbackTitle: `Canal ${parts[0]} no YouTube`,
        oembed: [],
      };
    }
    return { url, provider: 'youtube', kind: 'link', fallbackTitle: 'YouTube', oembed: [] };
  }

  if (host === 'twitch.tv' || host === 'clips.twitch.tv') {
    if (host === 'clips.twitch.tv' && parts[0]) {
      return {
        url,
        provider: 'twitch',
        kind: 'clip',
        embedUrl: `https://clips.twitch.tv/embed?clip=${parts[0]}&autoplay=true`,
        fallbackTitle: 'Clipe da Twitch',
        oembed: [],
      };
    }
    if (parts[0] === 'videos' && /^\d+$/.test(parts[1] ?? '')) {
      return {
        url,
        provider: 'twitch',
        kind: 'video',
        embedUrl: `https://player.twitch.tv/?video=v${parts[1]}&autoplay=true`,
        fallbackTitle: 'Vídeo da Twitch',
        oembed: [],
      };
    }
    if (parts[1] === 'clip' && parts[2]) {
      return {
        url,
        provider: 'twitch',
        kind: 'clip',
        author: parts[0],
        embedUrl: `https://clips.twitch.tv/embed?clip=${parts[2]}&autoplay=true`,
        fallbackTitle: `Clipe de ${parts[0]} na Twitch`,
        oembed: [],
      };
    }
    const channel = parts[0];
    if (parts.length === 1 && /^\w{3,25}$/.test(channel) && !TWITCH_RESERVED.has(channel.toLowerCase())) {
      return {
        url,
        provider: 'twitch',
        kind: 'live',
        author: channel,
        thumbnail: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${channel.toLowerCase()}-1280x720.jpg`,
        embedUrl: `https://player.twitch.tv/?channel=${channel}&autoplay=true`,
        fallbackTitle: `${channel} ao vivo na Twitch`,
        oembed: [],
      };
    }
    return { url, provider: 'twitch', kind: 'link', fallbackTitle: 'Twitch', oembed: [] };
  }

  if (host === 'kick.com') {
    const channel = parts[0];
    if (parts.length === 1 && /^[\w-]{3,25}$/.test(channel) && !KICK_RESERVED.has(channel.toLowerCase())) {
      return {
        url,
        provider: 'kick',
        kind: 'live',
        author: channel,
        embedUrl: `https://player.kick.com/${channel}`,
        fallbackTitle: `${channel} ao vivo na Kick`,
        oembed: [],
      };
    }
    return { url, provider: 'kick', kind: 'link', author: channel, fallbackTitle: 'Kick', oembed: [] };
  }

  if (host === 'vimeo.com' && /^\d+$/.test(parts[0] ?? '')) {
    return {
      url,
      provider: 'vimeo',
      kind: 'video',
      embedUrl: `https://player.vimeo.com/video/${parts[0]}?autoplay=1`,
      fallbackTitle: 'Vídeo do Vimeo',
      oembed: [`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`, noembed(url)],
    };
  }

  if (host === 'tiktok.com' && parts[1] === 'video' && /^\d+$/.test(parts[2] ?? '')) {
    return {
      url,
      provider: 'tiktok',
      kind: 'video',
      vertical: true,
      author: parts[0],
      embedUrl: `https://www.tiktok.com/embed/v2/${parts[2]}`,
      fallbackTitle: 'Vídeo do TikTok',
      oembed: [`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`],
    };
  }

  const path = u.pathname === '/' ? '' : decodeURIComponent(u.pathname).replace(/\/$/, '');
  return {
    url,
    provider: 'web',
    kind: 'link',
    fallbackTitle: `${u.hostname.replace(/^www\./, '')}${path}`,
    oembed: [],
  };
};

const fetchJson = async (url: string, timeoutMs: number) => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return (await response.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
};

/** Completa título, canal e miniatura via oEmbed quando o provedor permite (CORS) */
export const resolveLink = async (parsed: ParsedLink): Promise<FeedLink> => {
  const { fallbackTitle, oembed, ...base } = parsed;
  for (const endpoint of oembed) {
    const data = await fetchJson(endpoint, 6000);
    if (data?.title) {
      return {
        ...base,
        title: data.title,
        author: data.author_name || base.author,
        thumbnail: base.thumbnail ?? data.thumbnail_url,
      };
    }
  }
  return { ...base, title: fallbackTitle };
};

export const linkHostname = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** Player da Twitch exige o domínio da página no parâmetro `parent` */
export const buildEmbedSrc = (link: FeedLink) => {
  if (!link.embedUrl) return undefined;
  if (link.provider !== 'twitch') return link.embedUrl;
  return `${link.embedUrl}&parent=${window.location.hostname}`;
};
