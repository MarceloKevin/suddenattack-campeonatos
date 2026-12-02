/**
 * Formato do snapshot `frontend-mocks.json`: espelho (parcial) dos tipos de
 * `../suddenattack-frontend/src/types/index.ts` e `src/data/mockFriends.ts`.
 * Imagens importadas do frontend (assets locais) aparecem como `asset:<caminho>`.
 */

export const SNAPSHOT_VERSION = 1;

export type MockUserStatus = 'online' | 'in-game' | 'offline';
export type MockInGameRole = 'RIFLE' | 'SNA';
export type MockUserType = 'admin_master' | 'admin_full' | 'admin' | 'streamer' | 'player';
export type MockTeamRole = 'CAPITÃO' | 'PLAYER' | 'RESERVA' | 'COACH';
export type MockRosterSlot = 'LINEUP' | 'RESERVA' | 'FORA';
export type MockSocialLinks = Partial<
  Record<'facebook' | 'youtube' | 'instagram' | 'twitter' | 'tiktok' | 'twitch' | 'kick', string>
>;

export interface MockUser {
  id: string;
  name: string;
  nickname: string;
  inGameRole?: MockInGameRole;
  knownAs?: string;
  accountId?: string;
  customUrl?: string;
  description?: string;
  socialLinks?: MockSocialLinks;
  email: string;
  avatar: string;
  banner?: string;
  status: MockUserStatus;
  userType?: MockUserType;
  accountActive?: boolean;
  teamId?: string;
  joinedAt: string;
  stats?: { kdRatio?: number; headshots?: number; mvps?: number };
}

export interface MockTeamMember {
  userId: string;
  nickname: string;
  name: string;
  avatar: string;
  role: MockTeamRole;
  rosterSlot?: MockRosterSlot;
  inGameRole?: MockInGameRole;
  status: MockUserStatus;
  joinedDate: string;
  /** K/D em texto, ex.: "1.84". */
  kd?: string;
}

export interface MockFormerTeamMember {
  userId: string;
  nickname: string;
  name: string;
  avatar: string;
  role: MockTeamRole;
  joinedDate: string;
  leftDate: string;
  kickReason?: string;
}

export interface MockTeamInvite {
  id: string;
  userId: string;
  nickname: string;
  avatar?: string;
  sentAt: string;
}

export interface MockTeam {
  id: string;
  name: string;
  tag: string;
  logo: string;
  banner?: string;
  description: string;
  captainId: string;
  maxMembers: number;
  members: MockTeamMember[];
  formerMembers?: MockFormerTeamMember[];
  invites?: MockTeamInvite[];
  socialLinks?: MockSocialLinks;
  createdAt: string;
}

export type MockMatchFormat = 'MD1' | 'MD3' | 'MD5';
export type MockMatchStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED';
export type MockBracketRound =
  | 'OITAVAS'
  | 'QUARTAS'
  | 'SEMIFINAL'
  | 'FINAL'
  | 'LB_R1'
  | 'LB_R2'
  | 'LB_R3'
  | 'LB_R4'
  | 'LB_R5'
  | 'LB_R6'
  | 'LB_FINAL'
  | 'GRAND_FINAL';
export type MockBracketSide = 'winners' | 'losers' | 'grand';

export interface MockMatchSide {
  id: string;
  score: number;
  isWinner?: boolean;
}

export interface MockPlayedMap {
  map: string;
  order: number;
  status: 'PICKED' | 'VETO' | 'NOT_PLAYED';
  team1Score: number | null;
  team2Score: number | null;
}

export interface MockMapVetoEntry {
  map: string;
  status: 'AVAILABLE' | 'BANNED_TEAM1' | 'BANNED_TEAM2' | 'PICKED';
}

export interface MockMatchEvidence {
  id: string;
  imageUrl: string;
  comment: string;
  uploadedAt: string;
  /** Nickname de quem enviou. */
  uploadedBy?: string;
}

export interface MockMatchChatMessage {
  id: string;
  /** `'system'` em mensagens automáticas. */
  userId: string;
  text: string;
  sentAt: string;
  system?: boolean;
}

interface MockMatchBase {
  id: string;
  matchNumber: number;
  team1: MockMatchSide;
  team2: MockMatchSide;
  status: MockMatchStatus;
  date?: string;
  playedMaps?: MockPlayedMap[];
  evidence?: MockMatchEvidence[];
  chatMessages?: MockMatchChatMessage[];
  adminCalled?: boolean;
  adminCalledAt?: string;
  /** Nickname de quem chamou. */
  adminCalledBy?: string;
}

export interface MockBracketGame extends MockMatchBase {
  round: MockBracketRound;
  bracketSide?: MockBracketSide;
  streamUrl?: string;
  wo?: boolean;
}

export interface MockTournamentMatch extends MockMatchBase {
  /** "GRUPO A", "FASE DE GRUPOS" ou uma BracketRound. */
  phase: string;
  map?: string;
  format?: string;
  server?: string;
  mapVeto?: MockMapVetoEntry[];
}

export interface MockTournamentTeamRef {
  id: string;
  seed?: number;
  registeredAt?: string;
  confirmed?: boolean;
  lineupPlayerIds?: string[];
  reservePlayerIds?: string[];
}

export interface MockTournamentPlayerEntry {
  userId: string;
  nickname: string;
  avatar?: string;
  registeredAt?: string;
  confirmed: boolean;
  mixTeamId?: string;
}

export interface MockTournamentGroup {
  id: string;
  name: string;
  standings: { teamId: string }[];
}

export interface MockPrizeTier {
  id: string;
  type: 'single' | 'range';
  from: number;
  to: number;
  reward: string;
  points?: number;
}

export type MockTournamentStructure =
  'single_elim' | 'double_elim' | 'groups_single_elim' | 'groups_double_elim' | 'mix_single_elim';

export interface MockTournament {
  id: string;
  name: string;
  tag: string;
  description: string;
  banner?: string;
  status: 'draft' | 'open' | 'active' | 'finished';
  format: MockMatchFormat;
  phaseFormats?: Partial<
    Record<'groups' | 'knockout' | 'final' | 'winnersFinal' | 'losersFinal', MockMatchFormat>
  >;
  structure?: MockTournamentStructure;
  groupCount?: number;
  qualifyPerGroup?: number;
  startDate: string;
  endDate: string;
  prizePool: string;
  firstPlacePrize: string;
  secondPlacePrize: string;
  thirdPlacePrize: string;
  prizeTiers?: MockPrizeTier[];
  maxTeams: number;
  maxPlayers?: number;
  registeredTeams: MockTournamentTeamRef[];
  playerEntries?: MockTournamentPlayerEntry[];
  championTeam?: { id: string };
  brackets: MockBracketGame[];
  groups?: MockTournamentGroup[];
  matches?: MockTournamentMatch[];
  rules: { id: string; title: string; items: string[] }[];
  server: string;
  mapIds?: string[];
}

export interface MockGameMap {
  id: string;
  name: string;
  image: string;
}

export interface MockChatFriend {
  id: string;
  userId?: string;
  nickname: string;
  name: string;
  avatar: string;
  status: MockUserStatus;
}

export interface MockDirectMessage {
  id: string;
  /** `'me'` = usuário logado no protótipo (primeiro usuário); senão, o `id` do ChatFriend. */
  fromId: string;
  text: string;
  /** "21:14" (hora do dia, sem data). */
  time: string;
}

export interface MockFeedComment {
  id: string;
  authorId: string;
  parentId?: string;
  text: string;
  createdAt: string;
  likedBy: string[];
}

export interface MockFeedPost {
  id: string;
  authorId: string;
  text: string;
  images: string[];
  poll?: { options: { id: string; text: string; voterIds: string[] }[]; endsAt: string };
  link?: {
    url: string;
    provider: 'youtube' | 'twitch' | 'kick' | 'vimeo' | 'tiktok' | 'web';
    kind: 'video' | 'short' | 'live' | 'clip' | 'channel' | 'link';
    title: string;
    author?: string;
    thumbnail?: string;
    embedUrl?: string;
    vertical?: boolean;
  };
  likedBy: string[];
  comments: MockFeedComment[];
  createdAt: string;
}

export interface FrontendMocksSnapshot {
  version: typeof SNAPSHOT_VERSION;
  /** Instante da exportação: as datas relativas do feed ("há 52 min") são deslocadas a partir dele. */
  exportedAt: string;
  users: MockUser[];
  teams: MockTeam[];
  tournaments: MockTournament[];
  maps: MockGameMap[];
  friends: MockChatFriend[];
  chats: Record<string, MockDirectMessage[]>;
  feed: MockFeedPost[];
}
