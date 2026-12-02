/** Rotas canônicas por ID */
export const paths = {
  tournament: (id: string) => `/torneios/${id}`,
  tournamentMatch: (tournamentId: string, matchId: string) =>
    `/torneios/${tournamentId}/partidas/${matchId}`,
  tournamentEdit: (id: string) => `/admin/torneios/${id}/editar`,
  team: (id: string) => `/time/${id}`,
  teamManage: (id: string) => `/time/${id}/gerenciar`,
  teamMatches: (id: string) => `/time/${id}/partidas`,
  player: (id: string) => `/perfil/${id}`,
} as const;
