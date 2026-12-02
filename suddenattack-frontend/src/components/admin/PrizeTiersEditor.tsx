import React from 'react';
import { AlertTriangle, ChevronDown, FileText, Gift, Plus, Star, Trash2, Trophy } from 'lucide-react';
import { TournamentPrizeTier } from '../../types';
import { FormField, describedBy } from './FormField';
import './CreateTournament.css';

export const PRIZE_TEXT_LIMIT = 500;

export const newPrizeTierId = () =>
  `prize-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const isSinglePlace = (tier: TournamentPrizeTier) =>
  tier.type === 'single' || tier.from === tier.to;

export const formatPrizePlaceLabel = (tier: TournamentPrizeTier) =>
  isSinglePlace(tier) ? `${tier.from}º COLOCADO` : `${tier.from}º AO ${tier.to}º COLOCADO`;

/** Intervalos com posição final menor que a inicial, indexados pelo id da faixa */
export const validatePrizeTierRanges = (tiers: TournamentPrizeTier[]) => {
  const errors: Record<string, string> = {};
  for (const tier of tiers) {
    if (tier.type === 'range' && tier.to < tier.from) {
      errors[tier.id] = 'A posição final deve ser maior ou igual à posição inicial.';
    }
  }
  return errors;
};

export const prizeTierFieldId = (tierId: string, field: 'type' | 'from' | 'to' | 'reward' | 'points') =>
  `prize-tier-${tierId}-${field}`;

interface PrizeTiersEditorProps {
  tiers: TournamentPrizeTier[];
  onTiersChange: React.Dispatch<React.SetStateAction<TournamentPrizeTier[]>>;
  summary: string;
  onSummaryChange: (value: string) => void;
  tierErrors?: Record<string, string>;
  listError?: string;
  /** Chamado a cada edição de faixa (id da faixa editada ou removida, ou undefined ao adicionar) */
  onTierEdited?: (tierId?: string) => void;
}

export const PrizeTiersEditor: React.FC<PrizeTiersEditorProps> = ({
  tiers,
  onTiersChange,
  summary,
  onSummaryChange,
  tierErrors = {},
  listError,
  onTierEdited,
}) => {
  const updateTier = (id: string, patch: Partial<TournamentPrizeTier>) => {
    onTierEdited?.(id);
    onTiersChange((prev) =>
      prev.map((tier) => {
        if (tier.id !== id) return tier;
        const next = { ...tier, ...patch };
        if (patch.type === 'single') next.to = next.from;
        if (patch.from !== undefined && next.type === 'single') next.to = patch.from;
        return next;
      })
    );
  };

  const addTier = (type: 'single' | 'range') => {
    onTierEdited?.();
    onTiersChange((prev) => {
      const last = prev[prev.length - 1];
      const nextFrom = last ? Math.max(last.from, last.to) + 1 : 1;
      return [
        ...prev,
        {
          id: newPrizeTierId(),
          type,
          from: nextFrom,
          to: type === 'range' ? nextFrom + 3 : nextFrom,
          reward: '',
          points: 0,
        },
      ];
    });
  };

  const removeTier = (id: string) => {
    onTierEdited?.(id);
    onTiersChange((prev) => prev.filter((tier) => tier.id !== id));
  };

  return (
    <section className="sa-ct sa-ct-card sa-ct-card--gold" aria-labelledby="prize-section-title">
      <div className="sa-ct-card__head">
        <Trophy className="sa-ct-card__head-icon" aria-hidden />
        <div>
          <span className="sa-ct-card__eyebrow">Premiação</span>
          <h2 className="sa-ct-card__title font-display" id="prize-section-title">
            Tabela de premiação
          </h2>
        </div>
      </div>
      <p className="sa-ct-card__desc">
        Configure a premiação do torneio. Você pode definir prêmios por colocação, faixas de
        colocação ou ambos. Cada faixa precisa de um prêmio, de pontos de ranking ou dos dois.
      </p>

      <div className="sa-ct-stack">
        <FormField id="prize-summary" label="Resumo da premiação (exibido nos cards)">
          <div className="sa-ct-control">
            <FileText className="sa-ct-control__icon" aria-hidden />
            <input
              id="prize-summary"
              type="text"
              value={summary}
              onChange={(e) => onSummaryChange(e.target.value)}
              maxLength={PRIZE_TEXT_LIMIT}
              placeholder="Ex: 1º lugar: R$ 500,00 + medalha | 2º lugar: R$ 300,00 | 3º lugar: R$ 200,00"
              className="sa-ct-input"
              aria-describedby="prize-summary-count"
            />
          </div>
          <span className="sa-ct-counter" id="prize-summary-count">
            {summary.length}/{PRIZE_TEXT_LIMIT}
          </span>
        </FormField>

        <div
          id="prize-list"
          className="sa-ct-prizes"
          tabIndex={-1}
          aria-describedby={describedBy(listError && 'prize-list-error')}
        >
          {tiers.map((tier, index) => {
            const tierError = tierErrors[tier.id];
            const single = tier.type === 'single';
            const placeLabel = formatPrizePlaceLabel(tier);
            return (
              <article
                key={tier.id}
                className={`sa-ct-prize ${tierError ? 'has-error' : ''} ${
                  tier.from === 1 && tier.to === 1 ? 'is-first' : ''
                }`}
                aria-label={placeLabel}
              >
                <div className="sa-ct-prize__head">
                  <span className="sa-ct-prize__rank" aria-hidden>
                    {index + 1}
                  </span>
                  <div className="sa-ct-prize__title">
                    <span className="sa-ct-prize__place font-display">{placeLabel}</span>
                    <span className="sa-ct-badge">
                      {single ? 'Prêmio individual' : 'Prêmio por faixa'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="sa-ct-prize__remove"
                    onClick={() => removeTier(tier.id)}
                    disabled={tiers.length <= 1}
                    aria-label={`Remover premiação do ${placeLabel.toLowerCase()}`}
                    title={
                      tiers.length <= 1
                        ? 'A tabela precisa de ao menos uma premiação'
                        : 'Remover premiação'
                    }
                  >
                    <Trash2 aria-hidden />
                  </button>
                </div>

                <div
                  className={`sa-ct-grid sa-ct-grid--3 sa-ct-grid--prize ${
                    single ? '' : 'is-range'
                  }`}
                >
                  <FormField id={prizeTierFieldId(tier.id, 'type')} label="Tipo">
                    <div className="sa-ct-control">
                      <select
                        id={prizeTierFieldId(tier.id, 'type')}
                        value={tier.type}
                        onChange={(e) =>
                          updateTier(tier.id, { type: e.target.value as 'single' | 'range' })
                        }
                        className="sa-ct-input sa-ct-input--select sa-ct-input--plain"
                      >
                        <option value="single">Posição única</option>
                        <option value="range">Intervalo de posições</option>
                      </select>
                      <ChevronDown className="sa-ct-control__chevron" aria-hidden />
                    </div>
                  </FormField>

                  <FormField
                    id={prizeTierFieldId(tier.id, 'from')}
                    label={single ? 'Colocação' : 'Posição inicial'}
                    className={single ? 'sa-ct-span-2' : ''}
                  >
                    <input
                      id={prizeTierFieldId(tier.id, 'from')}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={128}
                      value={tier.from}
                      onChange={(e) => updateTier(tier.id, { from: Number(e.target.value) || 1 })}
                      className="sa-ct-input sa-ct-input--plain"
                    />
                  </FormField>

                  {!single && (
                    <FormField
                      id={prizeTierFieldId(tier.id, 'to')}
                      label="Posição final"
                      error={tierError}
                    >
                      <input
                        id={prizeTierFieldId(tier.id, 'to')}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={128}
                        value={tier.to}
                        onChange={(e) => updateTier(tier.id, { to: Number(e.target.value) || 1 })}
                        className="sa-ct-input sa-ct-input--plain"
                        aria-invalid={Boolean(tierError)}
                        aria-describedby={describedBy(
                          tierError && `${prizeTierFieldId(tier.id, 'to')}-error`
                        )}
                      />
                    </FormField>
                  )}

                  <FormField
                    id={prizeTierFieldId(tier.id, 'reward')}
                    label="Prêmio"
                    className="sa-ct-span-2"
                  >
                    <div className="sa-ct-control">
                      <Gift className="sa-ct-control__icon" aria-hidden />
                      <input
                        id={prizeTierFieldId(tier.id, 'reward')}
                        type="text"
                        value={tier.reward}
                        onChange={(e) => updateTier(tier.id, { reward: e.target.value })}
                        placeholder="Ex: R$ 500,00 + medalha"
                        className="sa-ct-input"
                      />
                    </div>
                  </FormField>

                  <FormField
                    id={prizeTierFieldId(tier.id, 'points')}
                    label={single ? 'Pontos' : 'Pontos (por time)'}
                  >
                    <div className="sa-ct-control">
                      <Star className="sa-ct-control__icon" aria-hidden />
                      <input
                        id={prizeTierFieldId(tier.id, 'points')}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={tier.points ?? 0}
                        onChange={(e) =>
                          updateTier(tier.id, { points: Math.max(0, Number(e.target.value) || 0) })
                        }
                        placeholder="Ex: 100"
                        className="sa-ct-input"
                      />
                    </div>
                  </FormField>
                </div>
              </article>
            );
          })}
        </div>

        {listError && (
          <p className="sa-ct-error" id="prize-list-error">
            <AlertTriangle aria-hidden />
            {listError}
          </p>
        )}

        <div className="sa-ct-add">
          <button type="button" className="sa-ct-add__btn" onClick={() => addTier('single')}>
            <Plus aria-hidden />
            Adicionar posição
          </button>
          <button type="button" className="sa-ct-add__btn" onClick={() => addTier('range')}>
            <Plus aria-hidden />
            Adicionar intervalo
          </button>
        </div>
      </div>
    </section>
  );
};
