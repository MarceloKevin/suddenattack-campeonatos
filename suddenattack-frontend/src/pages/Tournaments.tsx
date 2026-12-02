import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { TournamentStatus } from '../types';
import { TournamentCard } from '../components/tournament/TournamentCard';
import { PlusCircle, Search, Trophy } from 'lucide-react';
import rankingBg from '../assets/ranking-bg.png';
import '../components/tournament/Tournaments.css';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

type TournamentFilter = 'all' | 'active' | 'open' | 'finished';

const FILTERS: { value: TournamentFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Ativos' },
  { value: 'open', label: 'Inscrições' },
  { value: 'finished', label: 'Finalizados' },
];

const SECTIONS: Record<
  TournamentFilter,
  { key: string; title: string; statuses: TournamentStatus[] }[]
> = {
  all: [
    { key: 'live', title: 'Torneios ativos & inscrições abertas', statuses: ['active', 'open'] },
    { key: 'finished', title: 'Torneios finalizados', statuses: ['finished'] },
  ],
  active: [{ key: 'active', title: 'Torneios em andamento', statuses: ['active'] }],
  open: [{ key: 'open', title: 'Inscrições abertas', statuses: ['open'] }],
  finished: [{ key: 'finished', title: 'Torneios finalizados', statuses: ['finished'] }],
};

const normalize = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const TournamentsPage: React.FC = () => {
  const { tournaments, currentUser } = useAuth();
  const [filter, setFilter] = useState<TournamentFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');

  useDocumentTitle('Torneios Sudden Attack');

  /** Rascunhos não aparecem na listagem pública */
  const publicTournaments = useMemo(
    () => tournaments.filter((t) => t.status !== 'draft'),
    [tournaments]
  );

  const searched = useMemo(() => {
    const query = normalize(searchTerm.trim());
    if (!query) return publicTournaments;
    return publicTournaments.filter(
      (t) => normalize(t.name).includes(query) || normalize(t.description).includes(query)
    );
  }, [publicTournaments, searchTerm]);

  const countFor = (value: TournamentFilter) =>
    value === 'all' ? searched.length : searched.filter((t) => t.status === value).length;

  const sections = SECTIONS[filter]
    .map((section) => ({
      ...section,
      items: searched.filter((t) => section.statuses.includes(t.status)),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <div className="sa-tours">
      <div className="sa-tours__bg" aria-hidden>
        <div
          className="sa-tours__bg-image"
          style={{ backgroundImage: `url(${rankingBg})` }}
        />
        <div className="sa-tours__bg-overlay" />
        <div className="sa-tours__bg-grid" />
      </div>

      <div className="sa-tours__inner">
        <header className="sa-tours-header">
          <div>
            <span className="sa-tours-header__eyebrow">
              <Trophy aria-hidden />
              Calendário competitivo oficial
            </span>
            <h1 className="sa-tours-header__title font-display">Torneios</h1>
            <p className="sa-tours-header__desc">
              Dispute campeonatos e prove que seu time está entre os melhores do
              Sudden Attack.
            </p>
          </div>

          {currentUser?.isAdmin && (
            <Link to="/admin/torneios/novo" className="sa-tours-create">
              <PlusCircle aria-hidden />
              Criar torneio
            </Link>
          )}
        </header>

        <div className="sa-tours-filters">
          <div className="sa-tours-search">
            <Search aria-hidden />
            <input
              type="text"
              placeholder="Buscar campeonato..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label="Buscar campeonato"
            />
          </div>

          <div className="sa-tours-chips" role="group" aria-label="Filtros de torneio">
            {FILTERS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                aria-pressed={filter === value}
                className={`sa-tours-chip ${filter === value ? 'is-active' : ''}`}
              >
                {label} ({countFor(value)})
              </button>
            ))}
          </div>
        </div>

        {sections.map((section) => (
          <section key={section.key} aria-label={section.title}>
            <div className="sa-tours-section__head">
              <span className="sa-tours-section__bar" aria-hidden />
              <h2 className="sa-tours-section__title font-display">{section.title}</h2>
              <span className="sa-tours-section__line" aria-hidden />
            </div>

            <div className="sa-tours-grid">
              {section.items.map((tournament) => (
                <TournamentCard key={tournament.id} tournament={tournament} />
              ))}
            </div>
          </section>
        ))}

        {sections.length === 0 && (
          <div className="sa-tours-empty">
            Nenhum torneio encontrado com os filtros atuais.
          </div>
        )}
      </div>
    </div>
  );
};
