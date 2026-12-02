import { z } from 'zod';

export const SOCIAL_NETWORKS = [
  'facebook',
  'youtube',
  'instagram',
  'twitter',
  'tiktok',
  'twitch',
  'kick',
] as const;

export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

/** Formato de User.socialLinks / Team.socialLinks (jsonb): rede → handle (sem URL). */
export const socialLinksSchema = z.partialRecord(z.enum(SOCIAL_NETWORKS), z.string().max(64));

export type SocialLinks = z.infer<typeof socialLinksSchema>;

/** Lê o jsonb do banco; valor fora do formato vira null em vez de vazar na API. */
export const parseSocialLinks = (value: unknown): SocialLinks | null => {
  const result = socialLinksSchema.safeParse(value);
  return result.success && Object.keys(result.data).length > 0 ? result.data : null;
};

const URL_PREFIXES = [
  'facebook.com/',
  'fb.com/',
  'youtube.com/',
  'instagram.com/',
  'twitter.com/',
  'x.com/',
  'tiktok.com/',
  'twitch.tv/',
  'kick.com/',
];

/**
 * Porta de normalizeSocialHandle (utils/socialNetworks.tsx do frontend): aceita URL ou handle,
 * remove protocolo, www, domínio da rede, query/fragmento e o "@" inicial (exceto no YouTube,
 * em que "@canal" e "canal" são URLs diferentes).
 */
export function normalizeSocialHandle(network: SocialNetwork, value: string): string {
  let handle = value
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^(www\.|m\.)/i, '');
  const prefix = URL_PREFIXES.find((p) => handle.toLowerCase().startsWith(p));
  if (prefix) handle = handle.slice(prefix.length);
  handle = handle.replace(/^\/+/, '').split(/[/?#]/)[0] ?? '';
  if (network !== 'youtube') handle = handle.replace(/^@+/, '');
  return handle;
}

/** Regras de handle de cada rede (formatos aceitos pelas próprias plataformas). */
const HANDLE_RULES: Record<SocialNetwork, { pattern: RegExp; label: string }> = {
  facebook: { pattern: /^[A-Za-z0-9.]{5,50}$/, label: 'do Facebook' },
  youtube: { pattern: /^@?[A-Za-z0-9._-]{3,64}$/, label: 'do YouTube' },
  instagram: { pattern: /^[A-Za-z0-9._]{1,30}$/, label: 'do Instagram' },
  twitter: { pattern: /^[A-Za-z0-9_]{1,15}$/, label: 'do Twitter/X' },
  tiktok: { pattern: /^[A-Za-z0-9._]{2,24}$/, label: 'do TikTok' },
  twitch: { pattern: /^[A-Za-z0-9_]{4,25}$/, label: 'da Twitch' },
  kick: { pattern: /^[A-Za-z0-9_-]{3,25}$/, label: 'da Kick' },
};

const handleInput = (network: SocialNetwork) =>
  z
    .string()
    .max(200)
    .nullish()
    .transform((value) => (value ? normalizeSocialHandle(network, value) : ''))
    .refine((handle) => handle === '' || HANDLE_RULES[network].pattern.test(handle), {
      message: `Usuário ${HANDLE_RULES[network].label} inválido.`,
    });

/**
 * Entrada de redes sociais: aceita handle ou URL do perfil e guarda só o handle.
 * Redes vazias são removidas; nenhum handle → null.
 */
export const socialLinksInputSchema = z
  .object(
    Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n, handleInput(n).optional()])) as Record<
      SocialNetwork,
      z.ZodOptional<ReturnType<typeof handleInput>>
    >,
  )
  .strict()
  .transform((links): SocialLinks | null => {
    const cleaned = Object.fromEntries(
      Object.entries(links).filter(([, handle]) => Boolean(handle)),
    ) as SocialLinks;
    return Object.keys(cleaned).length > 0 ? cleaned : null;
  });
