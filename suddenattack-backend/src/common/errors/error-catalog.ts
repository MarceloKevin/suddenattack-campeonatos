export interface ErrorDefinition {
  statusCode: number;
  code: string;
  message: string;
}

const define = (statusCode: number, code: string, message: string): ErrorDefinition => ({
  statusCode,
  code,
  message,
});

/**
 * Catálogo central de erros (AGENTS.md §4). Services lançam
 * `new AppException(Errors.X)`; mensagens com parâmetro são funções.
 */
export const Errors = {
  BAD_REQUEST: define(400, 'BAD_REQUEST', 'Requisição inválida.'),
  VALIDATION_ERROR: define(400, 'VALIDATION_ERROR', 'Dados inválidos.'),
  AUTH_UNAUTHENTICATED: define(401, 'AUTH_UNAUTHENTICATED', 'Faça login para continuar.'),
  AUTH_TOKEN_EXPIRED: define(401, 'AUTH_TOKEN_EXPIRED', 'Sua sessão expirou. Entre novamente.'),
  AUTH_INVALID_CREDENTIALS: define(401, 'AUTH_INVALID_CREDENTIALS', 'E-mail ou senha inválidos.'),
  AUTH_REFRESH_INVALID: define(
    401,
    'AUTH_REFRESH_INVALID',
    'Sua sessão expirou. Faça login novamente.',
  ),
  AUTH_REFRESH_REUSED: define(
    401,
    'AUTH_REFRESH_REUSED',
    'Por segurança, todas as suas sessões foram encerradas. Faça login novamente.',
  ),
  AUTH_ACCOUNT_DISABLED: define(
    403,
    'AUTH_ACCOUNT_DISABLED',
    'Sua conta está desativada. Fale com a staff.',
  ),
  // Times — mensagens do AuthContext/rosterHelpers do frontend.
  TEAM_NOT_FOUND: define(404, 'TEAM_NOT_FOUND', 'Time não encontrado.'),
  TEAM_CAPTAIN_REQUIRED: (action: string) =>
    define(403, 'TEAM_CAPTAIN_REQUIRED', `Apenas o capitão pode ${action}.`),
  TEAM_NAME_TAKEN: define(409, 'TEAM_NAME_TAKEN', 'Já existe um time com esse nome.'),
  TEAM_TAG_TAKEN: define(409, 'TEAM_TAG_TAKEN', 'Já existe um time com essa TAG.'),
  TEAM_ALREADY_IN_TEAM: define(
    409,
    'TEAM_ALREADY_IN_TEAM',
    'Você já faz parte de um time. Saia dele antes de entrar em outro.',
  ),
  TEAM_PLAYER_NOT_FOUND: define(
    404,
    'TEAM_PLAYER_NOT_FOUND',
    'Nenhum jogador encontrado com esse nickname.',
  ),
  TEAM_PLAYER_ALREADY_MEMBER: (nickname: string) =>
    define(409, 'TEAM_PLAYER_ALREADY_MEMBER', `${nickname} já faz parte do time.`),
  TEAM_PLAYER_IN_OTHER_TEAM: (nickname: string) =>
    define(409, 'TEAM_PLAYER_IN_OTHER_TEAM', `${nickname} já faz parte de outro time.`),
  TEAM_INVITE_ALREADY_PENDING: (nickname: string) =>
    define(409, 'TEAM_INVITE_ALREADY_PENDING', `${nickname} já tem um convite pendente.`),
  TEAM_FULL: (max: number) =>
    define(422, 'TEAM_FULL', `O time já atingiu o limite de ${max} jogadores.`),
  TEAM_CAPTAIN_CANNOT_BE_REMOVED: define(
    422,
    'TEAM_CAPTAIN_CANNOT_BE_REMOVED',
    'O capitão não pode ser removido do time.',
  ),
  TEAM_MEMBER_NOT_FOUND: define(404, 'TEAM_MEMBER_NOT_FOUND', 'Jogador não encontrado no time.'),
  TEAM_NOT_A_MEMBER: define(422, 'TEAM_NOT_A_MEMBER', 'Você não faz parte deste time.'),
  TEAM_CAPTAIN_MUST_TRANSFER: define(
    422,
    'TEAM_CAPTAIN_MUST_TRANSFER',
    'Transfira a capitania para outro membro antes de sair do time.',
  ),
  TEAM_ALREADY_CAPTAIN: define(422, 'TEAM_ALREADY_CAPTAIN', 'Esse jogador já é o capitão.'),
  TEAM_IN_ACTIVE_TOURNAMENT: define(
    409,
    'TEAM_IN_ACTIVE_TOURNAMENT',
    'O time está em um torneio em andamento (ou com partidas geradas) e não pode ser excluído.',
  ),
  TEAM_INVITE_NOT_FOUND: define(404, 'TEAM_INVITE_NOT_FOUND', 'Convite não encontrado.'),
  TEAM_JOIN_REQUEST_NOT_FOUND: define(
    404,
    'TEAM_JOIN_REQUEST_NOT_FOUND',
    'Solicitação não encontrada.',
  ),
  TEAM_JOIN_REQUEST_ALREADY_PENDING: define(
    409,
    'TEAM_JOIN_REQUEST_ALREADY_PENDING',
    'Você já tem uma solicitação pendente para este time.',
  ),
  ROSTER_PLAYER_NOT_FOUND: define(404, 'ROSTER_PLAYER_NOT_FOUND', 'Jogador não encontrado.'),
  ROSTER_LINEUP_FULL: (max: number) =>
    define(422, 'ROSTER_LINEUP_FULL', `A Lineup já está completa (${max}/${max}).`),
  ROSTER_RESERVES_FULL: (max: number) =>
    define(422, 'ROSTER_RESERVES_FULL', `As reservas já estão completas (${max}/${max}).`),
  ROSTER_OFFICIAL_FULL: (max: number) =>
    define(422, 'ROSTER_OFFICIAL_FULL', `A escalação oficial já tem ${max} jogadores.`),
  // Torneios
  TOURNAMENT_NOT_FOUND: define(404, 'TOURNAMENT_NOT_FOUND', 'Torneio não encontrado.'),
  TOURNAMENT_INVALID_SETTINGS: (message: string) =>
    define(422, 'TOURNAMENT_INVALID_SETTINGS', message),
  TOURNAMENT_LOCKED: define(
    409,
    'TOURNAMENT_LOCKED',
    'A estrutura do torneio não pode mudar depois que a tabela foi gerada ou o torneio começou.',
  ),
  TOURNAMENT_FINISHED_LOCKED: define(
    409,
    'TOURNAMENT_FINISHED_LOCKED',
    'A premiação de um torneio encerrado não pode ser alterada.',
  ),
  TOURNAMENT_INVALID_TRANSITION: (from: string, to: string) =>
    define(
      422,
      'TOURNAMENT_INVALID_TRANSITION',
      `Não é possível mudar o status de "${from}" para "${to}".`,
    ),
  TOURNAMENT_HAS_REGISTRATIONS: define(
    422,
    'TOURNAMENT_HAS_REGISTRATIONS',
    'O torneio já tem inscrições; não é possível voltar para rascunho.',
  ),
  TOURNAMENT_NOT_ENOUGH_TEAMS: define(
    422,
    'TOURNAMENT_NOT_ENOUGH_TEAMS',
    'É necessário ao menos 2 times confirmados.',
  ),
  TOURNAMENT_NOT_ENOUGH_PLAYERS: define(
    422,
    'TOURNAMENT_NOT_ENOUGH_PLAYERS',
    'São necessários ao menos 10 jogadores aprovados para iniciar o MIX.',
  ),
  TOURNAMENT_NOT_DELETABLE: define(
    409,
    'TOURNAMENT_NOT_DELETABLE',
    'Só torneios em rascunho ou com inscrições abertas (sem partidas) podem ser excluídos.',
  ),
  TOURNAMENT_MAP_UNAVAILABLE: define(
    422,
    'TOURNAMENT_MAP_UNAVAILABLE',
    'Um dos mapas selecionados não existe ou está desativado.',
  ),
  // Inscrições — mensagens de registerTeamForTournament/registerPlayerForTournament,
  // cancelPlayerRegistration, drawMixTeams (AuthContext) e MixPlayersPanel.
  TOURNAMENT_REGISTRATION_CLOSED: define(
    422,
    'TOURNAMENT_REGISTRATION_CLOSED',
    'As inscrições deste torneio não estão abertas.',
  ),
  TOURNAMENT_IS_MIX: define(
    422,
    'TOURNAMENT_IS_MIX',
    'Este torneio é MIX: a inscrição é individual, por jogador.',
  ),
  TOURNAMENT_NOT_MIX: define(
    422,
    'TOURNAMENT_NOT_MIX',
    'Este torneio aceita apenas inscrições de times.',
  ),
  TOURNAMENT_TEAMS_LIMIT: define(
    422,
    'TOURNAMENT_TEAMS_LIMIT',
    'O torneio já atingiu o limite de times.',
  ),
  REGISTRATION_REQUIRES_TEAM: define(
    422,
    'REGISTRATION_REQUIRES_TEAM',
    'Você precisa estar em um time para se inscrever.',
  ),
  REGISTRATION_LINEUP_SIZE: (size: number) =>
    define(
      422,
      'REGISTRATION_LINEUP_SIZE',
      `Selecione exatamente ${size} jogadores para a Lineup.`,
    ),
  REGISTRATION_RESERVES_LIMIT: (max: number) =>
    define(422, 'REGISTRATION_RESERVES_LIMIT', `Selecione no máximo ${max} jogadores reservas.`),
  REGISTRATION_DUPLICATE_PLAYER: define(
    422,
    'REGISTRATION_DUPLICATE_PLAYER',
    'Um jogador não pode estar em Lineup e Reserva ao mesmo tempo.',
  ),
  REGISTRATION_INVALID_PLAYERS: define(
    422,
    'REGISTRATION_INVALID_PLAYERS',
    'Há jogadores inválidos na escalação.',
  ),
  REGISTRATION_PLAYER_IN_OTHER_ENTRY: (nickname: string) =>
    define(
      409,
      'REGISTRATION_PLAYER_IN_OTHER_ENTRY',
      `${nickname} já está escalado por outro time neste torneio.`,
    ),
  REGISTRATION_NOT_FOUND: define(
    404,
    'REGISTRATION_NOT_FOUND',
    'Seu time não está inscrito neste torneio.',
  ),
  REGISTRATION_ENTRY_NOT_FOUND: define(
    404,
    'REGISTRATION_ENTRY_NOT_FOUND',
    'Inscrição não encontrada neste torneio.',
  ),
  REGISTRATION_ALREADY_CONFIRMED: define(
    422,
    'REGISTRATION_ALREADY_CONFIRMED',
    'A inscrição já foi confirmada. Fale com um admin para sair do torneio.',
  ),
  REGISTRATION_LOCKED: define(
    409,
    'REGISTRATION_LOCKED',
    'As inscrições não podem mais ser alteradas: o torneio já começou ou foi encerrado.',
  ),
  REGISTRATION_IN_BRACKET: define(
    409,
    'REGISTRATION_IN_BRACKET',
    'Esta inscrição já está na tabela gerada. Gere a tabela novamente antes de removê-la.',
  ),
  REGISTRATION_SEED_TAKEN: (seed: number) =>
    define(409, 'REGISTRATION_SEED_TAKEN', `A seed ${seed} já está em uso neste torneio.`),
  REGISTRATION_MIX_TEAM: define(
    422,
    'REGISTRATION_MIX_TEAM',
    'Times do MIX são confirmados pelo sorteio; aprove ou desaprove os jogadores.',
  ),
  MIX_ALREADY_REGISTERED: define(409, 'MIX_ALREADY_REGISTERED', 'Você já está inscrito neste MIX.'),
  MIX_PLAYERS_LIMIT: define(422, 'MIX_PLAYERS_LIMIT', 'O MIX já atingiu o limite de jogadores.'),
  MIX_APPROVED_LIMIT: (max: number) =>
    define(422, 'MIX_APPROVED_LIMIT', `Limite de ${max} jogadores aprovados atingido.`),
  MIX_NOT_REGISTERED: define(404, 'MIX_NOT_REGISTERED', 'Você não está inscrito neste MIX.'),
  MIX_PLAYER_NOT_FOUND: define(404, 'MIX_PLAYER_NOT_FOUND', 'Jogador não inscrito neste MIX.'),
  MIX_ALREADY_DRAWN: define(
    422,
    'MIX_ALREADY_DRAWN',
    'Os times já foram sorteados. Fale com um admin para sair do MIX.',
  ),
  MIX_NOT_ENOUGH_PLAYERS: (min: number) =>
    define(
      422,
      'MIX_NOT_ENOUGH_PLAYERS',
      `São necessários ao menos ${min} jogadores aprovados para sortear 2 times.`,
    ),
  MIX_DRAW_NOT_MIX: define(
    422,
    'MIX_DRAW_NOT_MIX',
    'O sorteio de times é exclusivo de torneios MIX.',
  ),
  MIX_DRAW_LOCKED: define(
    409,
    'MIX_DRAW_LOCKED',
    'A chave já tem partidas em andamento ou encerradas; não é possível sortear novamente.',
  ),
  // Tabela, chave e partidas — mensagens de bracketHelpers.ts / AuthContext / EditTournament.
  ENGINE_TABLE_LOCKED: define(
    409,
    'ENGINE_TABLE_LOCKED',
    'A tabela só pode ser gerada com o torneio aberto ou em andamento.',
  ),
  ENGINE_NOT_GROUPS_STRUCTURE: define(
    422,
    'ENGINE_NOT_GROUPS_STRUCTURE',
    'Este torneio não tem fase de grupos.',
  ),
  ENGINE_GROUPS_MISSING: define(
    422,
    'ENGINE_GROUPS_MISSING',
    'Gere a fase de grupos antes do mata-mata.',
  ),
  ENGINE_GROUPS_INCOMPLETE: define(
    422,
    'ENGINE_GROUPS_INCOMPLETE',
    'A fase de grupos ainda não terminou.',
  ),
  ENGINE_GROUPS_NOT_ENOUGH_TEAMS: (min: number, groups: number) =>
    define(
      422,
      'ENGINE_GROUPS_NOT_ENOUGH_TEAMS',
      `São necessários ao menos ${min} times confirmados para ${groups} grupos.`,
    ),
  ENGINE_BRACKET_TOO_LARGE: (max: number) =>
    define(422, 'ENGINE_BRACKET_TOO_LARGE', `A chave mata-mata suporta no máximo ${max} times.`),
  ENGINE_HAS_PLAYED_MATCHES: define(
    409,
    'ENGINE_HAS_PLAYED_MATCHES',
    'Já existem partidas em andamento ou encerradas. Use force=true para gerar de novo e descartar os resultados.',
  ),
  ENGINE_MIX_NOT_DRAWN: define(
    422,
    'ENGINE_MIX_NOT_DRAWN',
    'Sorteie os times do MIX (aba Jogadores) antes de gerar a chave.',
  ),
  ENGINE_KNOCKOUT_LOCKED: define(
    409,
    'ENGINE_KNOCKOUT_LOCKED',
    'O mata-mata já tem partidas jogadas; a fase de grupos não pode mais mudar.',
  ),
  MATCH_NOT_FOUND: define(404, 'MATCH_NOT_FOUND', 'Partida não encontrada.'),
  MATCH_TOURNAMENT_NOT_ACTIVE: define(
    422,
    'MATCH_TOURNAMENT_NOT_ACTIVE',
    'O torneio precisa estar em andamento para lançar resultados.',
  ),
  MATCH_IS_BYE: define(422, 'MATCH_IS_BYE', 'Partidas de BYE não têm placar.'),
  MATCH_TEAMS_UNDEFINED: define(
    422,
    'MATCH_TEAMS_UNDEFINED',
    'Partida ainda sem confrontos definidos.',
  ),
  MATCH_DRAW_NOT_ALLOWED: define(
    422,
    'MATCH_DRAW_NOT_ALLOWED',
    'Informe um placar com vencedor (sem empate).',
  ),
  MATCH_WINNER_MISMATCH: define(
    422,
    'MATCH_WINNER_MISMATCH',
    'O vencedor informado precisa ter o placar maior.',
  ),
  MATCH_INVALID_SCORE: (format: string) =>
    define(
      422,
      'MATCH_INVALID_SCORE',
      format === 'MD3'
        ? 'Em MD3 o placar é em mapas: o vencedor fica com 2 e o perdedor com 0 ou 1.'
        : format === 'MD5'
          ? 'Em MD5 o placar é em mapas: o vencedor fica com 3 e o perdedor com 0, 1 ou 2.'
          : 'Placar inválido: use números inteiros de 0 a 99.',
    ),
  MATCH_NOT_COMPLETED: define(422, 'MATCH_NOT_COMPLETED', 'A partida ainda não tem resultado.'),
  MATCH_REOPEN_BLOCKED: define(
    409,
    'MATCH_REOPEN_BLOCKED',
    'As partidas seguintes já foram jogadas ou estão ao vivo. Reabra-as antes.',
  ),
  // Partida (detalhe, veto, mapas, provas, chat, chamado) — MatchDetails e componentes match/.
  MATCH_ALREADY_COMPLETED: define(409, 'MATCH_ALREADY_COMPLETED', 'A partida já foi encerrada.'),
  MATCH_PARTICIPANT_REQUIRED: define(
    403,
    'MATCH_PARTICIPANT_REQUIRED',
    'Só os jogadores escalados nesta partida e os admins podem fazer isso.',
  ),
  MATCH_CALL_ADMIN_FORBIDDEN: define(
    403,
    'MATCH_CALL_ADMIN_FORBIDDEN',
    'Só os jogadores escalados nesta partida podem chamar um admin.',
  ),
  MATCH_ADMIN_ALREADY_CALLED: define(
    409,
    'MATCH_ADMIN_ALREADY_CALLED',
    'Um admin já foi chamado nesta partida.',
  ),
  MATCH_ADMIN_NOT_CALLED: define(
    422,
    'MATCH_ADMIN_NOT_CALLED',
    'Nenhum admin foi chamado nesta partida.',
  ),
  MATCH_ADMIN_CALL_RESOLVED: define(
    409,
    'MATCH_ADMIN_CALL_RESOLVED',
    'Este chamado já foi atendido.',
  ),
  MATCH_VETO_FORBIDDEN: define(
    403,
    'MATCH_VETO_FORBIDDEN',
    'Só os capitães dos times da partida (ou um admin) participam do veto.',
  ),
  MATCH_VETO_LOCKED: define(
    409,
    'MATCH_VETO_LOCKED',
    'O veto não pode mais mudar: a partida já foi encerrada.',
  ),
  MATCH_VETO_HAS_SCORES: define(
    409,
    'MATCH_VETO_HAS_SCORES',
    'Há placar lançado nos mapas desta partida; o veto não pode ser resetado.',
  ),
  MATCH_VETO_POOL_TOO_SMALL: (needed: number, format: string) =>
    define(
      422,
      'MATCH_VETO_POOL_TOO_SMALL',
      `O pool do torneio precisa de ao menos ${needed} mapa(s) para uma ${format}.`,
    ),
  MATCH_VETO_COMPLETE: define(409, 'MATCH_VETO_COMPLETE', 'O veto desta partida já terminou.'),
  MATCH_VETO_NOT_YOUR_TURN: define(
    422,
    'MATCH_VETO_NOT_YOUR_TURN',
    'Não é a vez do seu time no veto.',
  ),
  MATCH_VETO_WRONG_ACTION: (action: string) =>
    define(
      422,
      'MATCH_VETO_WRONG_ACTION',
      `Agora é a vez de ${action === 'ban' ? 'banir' : 'escolher'} um mapa.`,
    ),
  MATCH_VETO_MAP_NOT_IN_POOL: define(
    422,
    'MATCH_VETO_MAP_NOT_IN_POOL',
    'Esse mapa não está no pool do torneio.',
  ),
  MATCH_VETO_MAP_TAKEN: define(
    409,
    'MATCH_VETO_MAP_TAKEN',
    'Esse mapa já foi banido ou escolhido.',
  ),
  MATCH_MAP_NOT_FOUND: define(404, 'MATCH_MAP_NOT_FOUND', 'Mapa não encontrado nesta partida.'),
  MATCH_MAP_DRAW: define(422, 'MATCH_MAP_DRAW', 'Um mapa precisa ter vencedor (sem empate).'),
  MATCH_MAP_INVALID_SCORE: define(
    422,
    'MATCH_MAP_INVALID_SCORE',
    'Placar do mapa inválido: use números inteiros de 0 a 99.',
  ),
  MATCH_MAP_PREVIOUS_UNSCORED: define(
    422,
    'MATCH_MAP_PREVIOUS_UNSCORED',
    'Lance antes o placar dos mapas anteriores.',
  ),
  MATCH_MAP_AFTER_DECIDED: define(
    422,
    'MATCH_MAP_AFTER_DECIDED',
    'A série já estava decidida antes deste mapa.',
  ),
  // Mapas — mensagens de createMap/updateMap no AuthContext do frontend.
  MAP_NOT_FOUND: define(404, 'MAP_NOT_FOUND', 'Mapa não encontrado.'),
  MAP_NAME_REQUIRED: define(400, 'MAP_NAME_REQUIRED', 'Informe o nome do mapa.'),
  MAP_NAME_TAKEN: (inactive: boolean) =>
    define(
      409,
      'MAP_NAME_TAKEN',
      inactive
        ? 'Já existe um mapa desativado com esse nome. Reative-o em vez de criar outro.'
        : 'Já existe um mapa com esse nome.',
    ),
  UPLOAD_INVALID: define(
    422,
    'UPLOAD_INVALID',
    'Imagem inválida. Envie a imagem pelo upload da plataforma.',
  ),
  UPLOAD_NOT_SENT: define(
    422,
    'UPLOAD_NOT_SENT',
    'O envio da imagem não foi concluído. Tente enviar de novo.',
  ),
  USER_NOT_FOUND: define(404, 'USER_NOT_FOUND', 'Jogador não encontrado.'),
  USER_EMAIL_TAKEN: define(409, 'USER_EMAIL_TAKEN', 'Já existe uma conta com esse e-mail.'),
  USER_NICKNAME_TAKEN: define(409, 'USER_NICKNAME_TAKEN', 'Esse nickname já está em uso.'),
  USER_CUSTOM_URL_TAKEN: define(
    409,
    'USER_CUSTOM_URL_TAKEN',
    'Essa URL personalizada já está em uso.',
  ),
  USER_CURRENT_PASSWORD_INVALID: define(
    422,
    'USER_CURRENT_PASSWORD_INVALID',
    'A senha atual está incorreta.',
  ),
  USER_PASSWORD_UNCHANGED: define(
    422,
    'USER_PASSWORD_UNCHANGED',
    'A nova senha deve ser diferente da atual.',
  ),
  FORBIDDEN: define(403, 'FORBIDDEN', 'Você não tem permissão para esta ação.'),
  NOT_FOUND: define(404, 'NOT_FOUND', 'Recurso não encontrado.'),
  METHOD_NOT_ALLOWED: define(405, 'METHOD_NOT_ALLOWED', 'Método não permitido.'),
  CONFLICT: define(409, 'CONFLICT', 'O recurso já existe ou está em conflito com outro.'),
  PAYLOAD_TOO_LARGE: define(413, 'PAYLOAD_TOO_LARGE', 'O conteúdo enviado é grande demais.'),
  UNSUPPORTED_MEDIA_TYPE: define(415, 'UNSUPPORTED_MEDIA_TYPE', 'Tipo de conteúdo não suportado.'),
  UNPROCESSABLE: define(422, 'UNPROCESSABLE', 'Não foi possível processar a requisição.'),
  RATE_LIMITED: define(429, 'RATE_LIMITED', 'Muitas requisições. Tente novamente em instantes.'),
  INTERNAL_ERROR: define(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente mais tarde.'),
  SERVICE_UNAVAILABLE: define(
    503,
    'SERVICE_UNAVAILABLE',
    'Serviço indisponível. Tente novamente em instantes.',
  ),
  HEALTH_CHECK_FAILED: (failing: string[]) =>
    define(
      503,
      'HEALTH_CHECK_FAILED',
      `Serviço indisponível: ${failing.length > 0 ? failing.join(', ') : 'dependência'} fora do ar.`,
    ),
} as const;

const GENERIC_BY_STATUS: Record<number, ErrorDefinition> = {
  400: Errors.BAD_REQUEST,
  401: Errors.AUTH_UNAUTHENTICATED,
  403: Errors.FORBIDDEN,
  404: Errors.NOT_FOUND,
  405: Errors.METHOD_NOT_ALLOWED,
  409: Errors.CONFLICT,
  413: Errors.PAYLOAD_TOO_LARGE,
  415: Errors.UNSUPPORTED_MEDIA_TYPE,
  422: Errors.UNPROCESSABLE,
  429: Errors.RATE_LIMITED,
  500: Errors.INTERNAL_ERROR,
  503: Errors.SERVICE_UNAVAILABLE,
};

/** Erro genérico para um status HTTP sem código específico no catálogo. */
export function genericErrorForStatus(statusCode: number): ErrorDefinition {
  const known = GENERIC_BY_STATUS[statusCode];
  if (known) return known;
  return statusCode >= 500
    ? { ...Errors.INTERNAL_ERROR, statusCode }
    : { ...Errors.BAD_REQUEST, statusCode };
}
