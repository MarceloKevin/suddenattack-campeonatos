import React, { useMemo } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Search, Swords, Trophy, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Input } from '../components/ui/Input';
import { MatchCard } from '../components/team/TeamRecentMatches';
import { cardClass, isImageSrc } from '../components/team/shared';
import { matchesQuery } from '../components/admin/AdminListSearch';
import { buildTeamMatches } from '../utils/teamMatches';
import { paths } from '../utils/paths';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

const PAGE_SIZE = 6;

/** Páginas visíveis na paginação: 1 … 4 5 6 … 12 */
const visiblePages = (current: number, total: number): (number | 'gap')[] => {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current - 1, current, current + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  return sorted.flatMap((page, idx) =>
    idx > 0 && page - sorted[idx - 1] > 1 ? (['gap', page] as const) : [page]
  );
};

export const TeamMatchesPage: React.FC = () => {
  const { teamId } = useParams<{ teamId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { teams, tournaments, recentMatches, currentTeam } = useAuth();

  const team = teams.find((t) => t.id === teamId) ?? null;
  useDocumentTitle(team ? `Partidas - ${team.name}` : undefined);

  const query = searchParams.get('q') ?? '';
  const requestedPage = Math.max(1, Number(searchParams.get('p')) || 1);

  const allMatches = useMemo(
    () => (team ? buildTeamMatches(team, tournaments, recentMatches, currentTeam?.id === team.id) : []),
    [team, tournaments, recentMatches, currentTeam?.id]
  );

  const filtered = useMemo(
    () =>
      allMatches.filter((m) =>
        matchesQuery(query, m.opponent.name, m.opponent.tag, m.tournamentName)
      ),
    [allMatches, query]
  );

  if (!team) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
        <h1 className="text-2xl font-display uppercase text-white">Time não encontrado</h1>
        <p className="text-sm text-[#9298A5]">Esse clã não existe ou foi removido.</p>
        <Link to="/time" className="text-[#E31B23] hover:underline text-sm">
          Voltar para times
        </Link>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const firstShown = filtered.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastShown = Math.min(page * PAGE_SIZE, filtered.length);

  const wins = allMatches.filter((m) => m.result === 'VITÓRIA').length;
  const losses = allMatches.filter((m) => m.result === 'DERROTA').length;

  const updateParams = (next: { q?: string; p?: number }) => {
    const params = new URLSearchParams(searchParams);
    if (next.q !== undefined) {
      if (next.q) params.set('q', next.q);
      else params.delete('q');
    }
    if (next.p !== undefined) {
      if (next.p > 1) params.set('p', String(next.p));
      else params.delete('p');
    }
    setSearchParams(params, { replace: true });
  };

  const goToPage = (target: number) => {
    updateParams({ p: target });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 text-left">
      <Link
        to={paths.team(team.id)}
        className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#9298A5] hover:text-[#E31B23] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden />
        Voltar para o time
      </Link>

      <section className={`${cardClass} p-5 sm:p-6 space-y-5`}>
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-full border-2 border-[#E31B23] bg-[#0B0F15] overflow-hidden flex items-center justify-center shrink-0">
              {isImageSrc(team.logo) ? (
                <img src={team.logo} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="text-3xl">{team.logo}</span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#E31B23]">
                  Confrontos
                </span>
                <span className="h-px w-8 sm:w-10 bg-[#E31B23]/80" aria-hidden />
              </div>
              <h1 className="mt-1.5 text-[1.75rem] sm:text-[2.1rem] font-extrabold text-white tracking-[-0.03em] leading-none truncate">
                Todas as partidas
              </h1>
              <p className="mt-2 text-sm text-[#8B93A7]">
                Histórico completo de jogos disputados por{' '}
                <span className="text-white font-semibold">{team.name}</span>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#1D2633] bg-[#0B0F15] px-3 py-2 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#C8D0DC]">
              <Swords className="w-3.5 h-3.5 text-[#8B93A7]" aria-hidden />
              {allMatches.length} {allMatches.length === 1 ? 'partida' : 'partidas'}
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#2DD4BF]/35 bg-[#2DD4BF]/10 px-3 py-2 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#2DD4BF]">
              <Trophy className="w-3.5 h-3.5" aria-hidden />
              {wins} {wins === 1 ? 'vitória' : 'vitórias'}
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#F43F5E]/35 bg-[#F43F5E]/10 px-3 py-2 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#F43F5E]">
              <X className="w-3.5 h-3.5" aria-hidden />
              {losses} {losses === 1 ? 'derrota' : 'derrotas'}
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1">
            <Input
              label="Buscar partidas"
              id="team-matches-search"
              type="search"
              value={query}
              onChange={(e) => updateParams({ q: e.target.value, p: 1 })}
              placeholder="Time adversário, TAG ou nome do torneio..."
              icon={<Search className="w-4 h-4" />}
              autoComplete="off"
            />
          </div>
          <p className="text-xs text-[#8B93A7] sm:pb-3" aria-live="polite">
            {filtered.length === 0
              ? 'Nenhuma partida encontrada'
              : `Mostrando ${firstShown}–${lastShown} de ${filtered.length}`}
          </p>
        </div>
      </section>

      {pageItems.length === 0 ? (
        <div className={`${cardClass} py-14 text-center space-y-2`}>
          <Swords className="w-8 h-8 text-zinc-600 mx-auto" aria-hidden />
          <p className="text-sm text-[#8B93A7]">
            {query
              ? `Nenhuma partida encontrada para “${query}”.`
              : 'Nenhuma partida registrada para este time.'}
          </p>
          {query && (
            <button
              type="button"
              onClick={() => updateParams({ q: '', p: 1 })}
              className="text-xs font-bold uppercase tracking-wider text-[#E31B23] hover:underline"
            >
              Limpar busca
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {pageItems.map((match) => (
            <MatchCard key={match.id} match={match} onOpen={(path) => navigate(path)} />
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <nav className="flex flex-wrap items-center justify-center gap-2" aria-label="Paginação das partidas">
          <button
            type="button"
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-[#1D2633] bg-[#0B0F15] text-xs font-bold uppercase tracking-wider text-[#C8D0DC] hover:border-[#E31B23]/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden />
            Anterior
          </button>
          {visiblePages(page, totalPages).map((item, idx) =>
            item === 'gap' ? (
              <span key={`gap-${idx}`} className="px-1 text-[#5e6878]">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => goToPage(item)}
                aria-current={item === page ? 'page' : undefined}
                className={`min-w-9 h-9 px-3 rounded-lg border text-xs font-bold tabular-nums transition-colors ${
                  item === page
                    ? 'border-[#E31B23] bg-[#E31B23] text-white'
                    : 'border-[#1D2633] bg-[#0B0F15] text-[#C8D0DC] hover:border-[#E31B23]/60'
                }`}
              >
                {item}
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => goToPage(page + 1)}
            disabled={page >= totalPages}
            className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-[#1D2633] bg-[#0B0F15] text-xs font-bold uppercase tracking-wider text-[#C8D0DC] hover:border-[#E31B23]/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Próxima
            <ChevronRight className="w-4 h-4" aria-hidden />
          </button>
        </nav>
      )}
    </div>
  );
};
