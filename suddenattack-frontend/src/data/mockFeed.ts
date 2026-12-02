import { FeedPost } from '../types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

export const buildMockFeed = (): FeedPost[] => [
  {
    id: 'post-1',
    authorId: 'user-1',
    text:
      'Classificados para a final da SUDDEN ATTACK CUP #01! 🔥\n\nSemana inteira de treino tático valeu a pena. Obrigado a todo mundo que acompanhou a live — domingo tem mais, 20h, transmissão oficial.',
    images: [
      'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=1200&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1560253023-3ec5d502959f?w=1200&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=1200&q=80&auto=format&fit=crop',
    ],
    likedBy: ['user-2', 'user-3', 'user-4', 'user-5', 'user-solo'],
    comments: [
      {
        id: 'c-1',
        authorId: 'user-2',
        text: 'Partida absurda contra a Dark Wolves. Aquele clutch no último round foi insano!',
        createdAt: ago(40 * MINUTE),
        likedBy: ['user-1', 'user-3'],
      },
      {
        id: 'c-1-r1',
        authorId: 'user-1',
        parentId: 'c-1',
        text: '@SNIPER_VIPER valeu! A call do round final foi sua, mérito do time todo 💪',
        createdAt: ago(35 * MINUTE),
        likedBy: ['user-2'],
      },
      {
        id: 'c-1-r2',
        authorId: 'user-3',
        parentId: 'c-1',
        text: 'Ainda tô tremendo com aquele 1v3 😂',
        createdAt: ago(30 * MINUTE),
        likedBy: [],
      },
      {
        id: 'c-2',
        authorId: 'user-solo',
        text: 'Boa sorte na final, vou assistir!',
        createdAt: ago(25 * MINUTE),
        likedBy: [],
      },
    ],
    createdAt: ago(52 * MINUTE),
  },
  {
    id: 'post-2',
    authorId: 'user-3',
    text: 'Qual mapa vocês preferem para as partidas MD1 da próxima temporada?',
    images: [],
    poll: {
      options: [
        { id: 'opt-1', text: 'Crossport', voterIds: ['user-1', 'user-4', 'user-5'] },
        { id: 'opt-2', text: 'DragonRoad', voterIds: ['user-2', 'user-solo'] },
        { id: 'opt-3', text: 'Provence', voterIds: ['user-3'] },
        { id: 'opt-4', text: 'Third Tunnel', voterIds: [] },
      ],
      endsAt: fromNow(2 * DAY + 5 * HOUR),
    },
    likedBy: ['user-1', 'user-4'],
    comments: [
      {
        id: 'c-3',
        authorId: 'user-4',
        text: 'Crossport sempre. Mapa mais equilibrado pra rifle e sniper.',
        createdAt: ago(2 * HOUR),
        likedBy: ['user-1'],
      },
    ],
    createdAt: ago(3 * HOUR),
  },
  {
    id: 'post-live',
    authorId: 'user-2',
    text: 'Live rolando agora com o pessoal do teamfrost! Chega aí que tem treino aberto e sorteio de skin 🎮',
    images: [],
    link: {
      url: 'https://www.twitch.tv/gaules',
      provider: 'twitch',
      kind: 'live',
      title: 'gaules ao vivo na Twitch',
      author: 'gaules',
      thumbnail: 'https://static-cdn.jtvnw.net/previews-ttv/live_user_gaules-1280x720.jpg',
      embedUrl: 'https://player.twitch.tv/?channel=gaules&autoplay=true',
    },
    likedBy: ['user-1', 'user-3'],
    comments: [],
    createdAt: ago(90 * MINUTE),
  },
  {
    id: 'post-video',
    authorId: 'user-4',
    text: 'Curiosidade do dia: o primeiro vídeo da história do YouTube 😂 #historia',
    images: [],
    link: {
      url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      provider: 'youtube',
      kind: 'video',
      title: 'Me at the zoo',
      author: 'jawed',
      thumbnail: 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg',
      embedUrl: 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw?autoplay=1&rel=0',
    },
    likedBy: ['user-5'],
    comments: [],
    createdAt: ago(4 * HOUR),
  },
  {
    id: 'post-3',
    authorId: 'user-solo',
    text:
      'Procurando time para o SA ROOKIE SHOWDOWN! Jogo de RIFLE, K/D 1.3, disponível à noite e fins de semana. Quem tiver vaga chama no chat 🎯',
    images: [],
    likedBy: ['user-5'],
    comments: [],
    createdAt: ago(6 * HOUR),
  },
  {
    id: 'post-4',
    authorId: 'user-2',
    text: 'Setup novo pronto para a temporada. Bora subir no ranking!',
    images: [
      'https://images.unsplash.com/photo-1593305841991-05c297ba4575?w=1200&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1598550476439-6847785fcea6?w=1200&q=80&auto=format&fit=crop',
    ],
    likedBy: ['user-1', 'user-3', 'user-5'],
    comments: [
      {
        id: 'c-4',
        authorId: 'user-5',
        text: 'Que monitor é esse? Tá muito limpo!',
        createdAt: ago(20 * HOUR),
        likedBy: [],
      },
      {
        id: 'c-5',
        authorId: 'user-2',
        parentId: 'c-4',
        text: '@SHADOW_SA 240Hz, fez diferença demais no flick 😅',
        createdAt: ago(19 * HOUR),
        likedBy: ['user-5'],
      },
    ],
    createdAt: ago(1 * DAY),
  },
  {
    id: 'post-5',
    authorId: 'user-5',
    text: 'Quem vai jogar o SA MIX NIGHT #01? Melhor formato pra conhecer gente nova da comunidade.',
    images: [],
    poll: {
      options: [
        { id: 'opt-5', text: 'Já estou inscrito', voterIds: ['user-1', 'user-solo'] },
        { id: 'opt-6', text: 'Vou me inscrever', voterIds: ['user-3'] },
        { id: 'opt-7', text: 'Só vou assistir', voterIds: ['user-4'] },
      ],
      endsAt: ago(2 * HOUR),
    },
    likedBy: ['user-solo'],
    comments: [],
    createdAt: ago(3 * DAY),
  },
  {
    id: 'post-6',
    authorId: 'user-4',
    text: 'Highlight da semana: ace de faca no Provence. Ninguém acreditou na call 😂',
    images: [
      'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=1200&q=80&auto=format&fit=crop',
    ],
    likedBy: ['user-1', 'user-2', 'user-3'],
    comments: [],
    createdAt: ago(4 * DAY),
  },
];
