/**
 * Chave de unicidade do nome do mapa, igual à normalização de createMap/updateMap no
 * AuthContext do frontend: minúsculas, sem espaços, "_" e "-" ("Old Town" = "old_town").
 */
export const normalizeMapName = (name: string): string => name.toLowerCase().replace(/[\s_-]/g, '');
