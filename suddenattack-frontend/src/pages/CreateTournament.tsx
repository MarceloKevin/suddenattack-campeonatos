import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  TournamentFormat,
  TournamentPrizeTier,
  TournamentStructure,
  TOURNAMENT_FORMAT_LABELS,
  TOURNAMENT_STRUCTURE_LABELS,
  DEFAULT_PHASE_FORMATS,
  isDoubleElimStructure,
  isGroupsStructure,
  isMixStructure,
  MIX_TEAM_SIZE,
  formatTierPrize,
} from '../types';
import {
  Trophy,
  Calendar,
  Users,
  Shield,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Network,
  FileText,
  Gamepad2,
  ChevronDown,
  Loader2,
  Shuffle,
} from 'lucide-react';
import { FormField as Field, describedBy } from '../components/admin/FormField';
import { TournamentBannerField } from '../components/admin/TournamentBannerField';
import { isoToTournamentDate } from '../utils/tournamentDates';
import {
  PrizeTiersEditor,
  PRIZE_TEXT_LIMIT as TEXT_LIMIT,
  newPrizeTierId as newTierId,
  prizeTierFieldId,
  validatePrizeTierRanges,
} from '../components/admin/PrizeTiersEditor';
import '../components/admin/AdminDashboard.css';
import '../components/admin/CreateTournament.css';

type PrizeDraft = TournamentPrizeTier;

type FieldKey = 'name' | 'startDate' | 'endDate' | 'maxTeams' | 'prizes';

interface FormErrors {
  fields: Partial<Record<FieldKey, string>>;
  tiers: Record<string, string>;
}

const EMPTY_ERRORS: FormErrors = { fields: {}, tiers: {} };

const FORMAT_OPTIONS = Object.keys(TOURNAMENT_FORMAT_LABELS) as TournamentFormat[];

const createDefaultTiers = (): PrizeDraft[] => [
  {
    id: newTierId(),
    type: 'single',
    from: 1,
    to: 1,
    reward: 'R$ 1.000 + 50k player',
    points: 100,
  },
  {
    id: newTierId(),
    type: 'single',
    from: 2,
    to: 2,
    reward: '100k de cache',
    points: 80,
  },
  {
    id: newTierId(),
    type: 'single',
    from: 3,
    to: 3,
    reward: '50k de cache',
    points: 60,
  },
  {
    id: newTierId(),
    type: 'range',
    from: 4,
    to: 8,
    reward: '',
    points: 40,
  },
  {
    id: newTierId(),
    type: 'range',
    from: 9,
    to: 32,
    reward: '',
    points: 20,
  },
];

const findRewardForPlace = (tiers: PrizeDraft[], place: number) => {
  const match = tiers.find((tier) => {
    const from = Math.min(tier.from, tier.to);
    const to = Math.max(tier.from, tier.to);
    return place >= from && place <= to;
  });
  return match ? formatTierPrize(match) : '';
};

interface FormatSelectProps {
  id: string;
  label: string;
  value: TournamentFormat;
  onChange: (value: TournamentFormat) => void;
}

const FormatSelect: React.FC<FormatSelectProps> = ({ id, label, value, onChange }) => (
  <Field id={id} label={label} required>
    <div className="sa-ct-control">
      <Gamepad2 className="sa-ct-control__icon" aria-hidden />
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as TournamentFormat)}
        className="sa-ct-input sa-ct-input--select"
      >
        {FORMAT_OPTIONS.map((key) => (
          <option key={key} value={key}>
            {TOURNAMENT_FORMAT_LABELS[key]}
          </option>
        ))}
      </select>
      <ChevronDown className="sa-ct-control__chevron" aria-hidden />
    </div>
  </Field>
);

export const CreateTournament: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser, createTournament } = useAuth();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [banner, setBanner] = useState('');
  const [startDate, setStartDate] = useState('2026-11-05');
  const [endDate, setEndDate] = useState('2026-11-15');
  const [maxTeams, setMaxTeams] = useState('16');
  const [structure, setStructure] = useState<TournamentStructure>('groups_single_elim');
  const [groupFormat, setGroupFormat] = useState<TournamentFormat>('MD1');
  const [knockoutFormat, setKnockoutFormat] = useState<TournamentFormat>('MD3');
  const [finalFormat, setFinalFormat] = useState<TournamentFormat>('MD5');
  const [winnersFinalFormat, setWinnersFinalFormat] = useState<TournamentFormat>(
    DEFAULT_PHASE_FORMATS.winnersFinal
  );
  const [losersFinalFormat, setLosersFinalFormat] = useState<TournamentFormat>(
    DEFAULT_PHASE_FORMATS.losersFinal
  );
  const [prizePoolSummary, setPrizePoolSummary] = useState('Premiação em cache, pontos e reais');
  const [errors, setErrors] = useState<FormErrors>(EMPTY_ERRORS);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [prizeTiers, setPrizeTiers] = useState<PrizeDraft[]>(createDefaultTiers);

  const isAdmin = currentUser?.isAdmin;
  const hasGroups = isGroupsStructure(structure);
  const isDoubleElim = isDoubleElimStructure(structure);
  const isMix = isMixStructure(structure);
  const errorCount =
    Object.values(errors.fields).filter(Boolean).length + Object.keys(errors.tiers).length;

  const clearFieldError = (key: FieldKey) => {
    if (!errors.fields[key]) return;
    setErrors((prev) => ({ ...prev, fields: { ...prev.fields, [key]: undefined } }));
  };

  const clearTierError = (id: string) => {
    if (!errors.tiers[id]) return;
    setErrors((prev) => {
      const tiers = { ...prev.tiers };
      delete tiers[id];
      return { ...prev, tiers };
    });
  };

  const handleTierEdited = (id?: string) => {
    clearFieldError('prizes');
    if (id) clearTierError(id);
  };

  const validate = (): FormErrors => {
    const fields: FormErrors['fields'] = {};
    const tiers = validatePrizeTierRanges(prizeTiers);

    if (!name.trim()) fields.name = 'Informe o nome do torneio.';
    if (!startDate) fields.startDate = 'Informe a data de início.';
    if (!endDate) fields.endDate = 'Informe a data de término.';
    if (startDate && endDate && endDate < startDate) {
      fields.endDate = 'A data de término deve ser igual ou posterior à data de início.';
    }

    const parsedMaxTeams = Number(maxTeams);
    const minLimit = isMix ? MIX_TEAM_SIZE * 2 : 2;
    if (!Number.isInteger(parsedMaxTeams) || parsedMaxTeams < minLimit) {
      fields.maxTeams = `Informe um número inteiro maior ou igual a ${minLimit}.`;
    }

    const hasFilledTier = prizeTiers.some(
      (tier) => tier.reward.trim().length > 0 || (Number(tier.points) || 0) > 0
    );
    if (!hasFilledTier) {
      fields.prizes = 'Adicione ao menos uma premiação com prêmio ou pontos preenchidos.';
    }

    return { fields, tiers };
  };

  const focusFirstError = (result: FormErrors) => {
    const order: string[] = [
      ...(['name', 'startDate', 'endDate', 'maxTeams'] as const)
        .filter((key) => result.fields[key])
        .map((key) => `ct-${key}`),
      ...prizeTiers
        .filter((tier) => result.tiers[tier.id])
        .map((tier) => prizeTierFieldId(tier.id, 'to')),
      ...(result.fields.prizes ? ['prize-list'] : []),
    ];
    const first = order[0] && document.getElementById(order[0]);
    if (first) {
      first.focus({ preventScroll: true });
      first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const result = validate();
    const hasErrors =
      Object.values(result.fields).some(Boolean) || Object.keys(result.tiers).length > 0;
    setErrors(result);
    if (hasErrors) {
      focusFirstError(result);
      return;
    }

    const cleaned = prizeTiers
      .map((tier) => {
        const from = Math.max(1, Math.min(tier.from, tier.to));
        const to = Math.max(1, Math.max(tier.from, tier.to));
        return {
          ...tier,
          from,
          to: tier.type === 'single' ? from : to,
          reward: tier.reward.trim(),
          points: Math.max(0, Math.floor(Number(tier.points) || 0)),
        };
      })
      .filter((tier) => tier.reward.length > 0 || tier.points > 0)
      .sort((a, b) => a.from - b.from || a.to - b.to);

    setSubmitting(true);
    const newId = createTournament({
      name,
      description: description || 'Torneio oficial Sudden Attack com eliminação direta.',
      banner: banner || undefined,
      startDate: isoToTournamentDate(startDate),
      endDate: isoToTournamentDate(endDate),
      ...(isMix
        ? {
            maxPlayers: Number(maxTeams),
            maxTeams: Math.floor(Number(maxTeams) / MIX_TEAM_SIZE),
          }
        : { maxTeams: Number(maxTeams) }),
      structure,
      prizePool: prizePoolSummary.trim() || formatTierPrize(cleaned[0]),
      firstPlacePrize: findRewardForPlace(cleaned, 1) || formatTierPrize(cleaned[0]),
      secondPlacePrize: findRewardForPlace(cleaned, 2) || '—',
      thirdPlacePrize: findRewardForPlace(cleaned, 3) || '—',
      prizeTiers: cleaned,
      format: knockoutFormat,
      phaseFormats: {
        groups: groupFormat,
        knockout: knockoutFormat,
        final: finalFormat,
        ...(isDoubleElim
          ? { winnersFinal: winnersFinalFormat, losersFinal: losersFinalFormat }
          : {}),
      },
      status: 'open',
    });

    setSuccess(true);
    setTimeout(() => {
      navigate(`/torneios/${newId}`);
    }, 800);
  };

  const formatFields: FormatSelectProps[] = [
    ...(hasGroups
      ? [
          {
            id: 'ct-format-groups',
            label: 'Formato dos jogos (fase de grupos)',
            value: groupFormat,
            onChange: setGroupFormat,
          },
        ]
      : []),
    {
      id: 'ct-format-knockout',
      label: 'Formato dos jogos (mata-mata)',
      value: knockoutFormat,
      onChange: setKnockoutFormat,
    },
    ...(isDoubleElim
      ? [
          {
            id: 'ct-format-winners-final',
            label: 'Final winner (chave superior)',
            value: winnersFinalFormat,
            onChange: setWinnersFinalFormat,
          },
          {
            id: 'ct-format-losers-final',
            label: 'Final lower (chave inferior)',
            value: losersFinalFormat,
            onChange: setLosersFinalFormat,
          },
        ]
      : []),
    {
      id: 'ct-format-final',
      label: isDoubleElim ? 'Formato da grande final' : 'Formato da final',
      value: finalFormat,
      onChange: setFinalFormat,
    },
  ];

  return (
    <div className="sa-admin sa-ct">
      <div className="sa-admin__bg" aria-hidden>
        <div className="sa-admin__bg-base" />
        <div className="sa-admin__bg-grid" />
      </div>

      <div className="sa-ct__inner">
        <Link to="/torneios" className="sa-ct-back">
          <ArrowLeft aria-hidden />
          Voltar para torneios
        </Link>

        {!isAdmin && (
          <div className="sa-ct-alert sa-ct-alert--warn" role="note">
            <AlertTriangle aria-hidden />
            <span>
              <strong>Atenção:</strong> você está visualizando o formulário administrativo sem estar
              em modo Admin. Você ainda pode salvar o torneio para teste.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="sa-ct-form">
          <header className="sa-ct-header">
            <span className="sa-ct-header__eyebrow">
              <Shield aria-hidden />
              Painel do administrador
            </span>
            <h1 className="sa-ct-header__title font-display">Criar torneio</h1>
            <p className="sa-ct-header__subtitle">
              Preencha as informações abaixo para criar um novo torneio de Sudden Attack.
            </p>
          </header>

          {/* DADOS DO TORNEIO */}
          <section className="sa-ct-card" aria-labelledby="ct-section-data">
            <h2 className="sa-ct-card__title font-display" id="ct-section-data">
              <Trophy aria-hidden />
              Dados do torneio
            </h2>

            <div className="sa-ct-stack">
              <Field id="ct-name" label="Nome do torneio" required error={errors.fields.name}>
                <div className="sa-ct-control">
                  <Trophy className="sa-ct-control__icon" aria-hidden />
                  <input
                    id="ct-name"
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="Ex: Sudden Attack Championship 2026"
                    className="sa-ct-input"
                    required
                    aria-invalid={Boolean(errors.fields.name)}
                    aria-describedby={describedBy(errors.fields.name && 'ct-name-error')}
                  />
                </div>
              </Field>

              <Field id="ct-description" label="Descrição do torneio">
                <div className="sa-ct-control sa-ct-control--textarea">
                  <FileText className="sa-ct-control__icon" aria-hidden />
                  <textarea
                    id="ct-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Descreva brevemente sobre o torneio, regras, formato e outras informações relevantes..."
                    rows={4}
                    maxLength={TEXT_LIMIT}
                    className="sa-ct-input sa-ct-textarea"
                    aria-describedby="ct-description-count"
                  />
                </div>
                <span className="sa-ct-counter" id="ct-description-count">
                  {description.length}/{TEXT_LIMIT}
                </span>
              </Field>

              <TournamentBannerField id="ct-banner" value={banner} onChange={setBanner} />

              <div className="sa-ct-grid sa-ct-grid--2">
                <Field
                  id="ct-startDate"
                  label="Data de início"
                  required
                  error={errors.fields.startDate}
                >
                  <div className="sa-ct-control">
                    <Calendar className="sa-ct-control__icon" aria-hidden />
                    <input
                      id="ct-startDate"
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        clearFieldError('startDate');
                        clearFieldError('endDate');
                      }}
                      className="sa-ct-input sa-ct-input--date"
                      required
                      aria-invalid={Boolean(errors.fields.startDate)}
                      aria-describedby={describedBy(
                        errors.fields.startDate && 'ct-startDate-error'
                      )}
                    />
                  </div>
                </Field>

                <Field
                  id="ct-endDate"
                  label="Data de término"
                  required
                  error={errors.fields.endDate}
                >
                  <div className="sa-ct-control">
                    <Calendar className="sa-ct-control__icon" aria-hidden />
                    <input
                      id="ct-endDate"
                      type="date"
                      value={endDate}
                      min={startDate || undefined}
                      onChange={(e) => {
                        setEndDate(e.target.value);
                        clearFieldError('endDate');
                      }}
                      className="sa-ct-input sa-ct-input--date"
                      required
                      aria-invalid={Boolean(errors.fields.endDate)}
                      aria-describedby={describedBy(errors.fields.endDate && 'ct-endDate-error')}
                    />
                  </div>
                </Field>
              </div>

              <div className="sa-ct-grid sa-ct-grid--2">
                <Field id="ct-structure" label="Estrutura do torneio" required>
                  <div className="sa-ct-control">
                    <Network className="sa-ct-control__icon" aria-hidden />
                    <select
                      id="ct-structure"
                      value={structure}
                      onChange={(e) => setStructure(e.target.value as TournamentStructure)}
                      className="sa-ct-input sa-ct-input--select"
                    >
                      {(Object.keys(TOURNAMENT_STRUCTURE_LABELS) as TournamentStructure[]).map(
                        (key) => (
                          <option key={key} value={key}>
                            {TOURNAMENT_STRUCTURE_LABELS[key]}
                          </option>
                        )
                      )}
                    </select>
                    <ChevronDown className="sa-ct-control__chevron" aria-hidden />
                  </div>
                </Field>

                <Field
                  id="ct-maxTeams"
                  label={isMix ? 'Quantidade máxima de jogadores' : 'Quantidade máxima de times'}
                  required
                  error={errors.fields.maxTeams}
                >
                  <div className="sa-ct-control">
                    <Users className="sa-ct-control__icon" aria-hidden />
                    <input
                      id="ct-maxTeams"
                      type="number"
                      inputMode="numeric"
                      min={isMix ? MIX_TEAM_SIZE * 2 : 2}
                      step={1}
                      value={maxTeams}
                      onChange={(e) => {
                        setMaxTeams(e.target.value);
                        clearFieldError('maxTeams');
                      }}
                      placeholder={isMix ? 'Ex: 40' : 'Ex: 16'}
                      className="sa-ct-input"
                      required
                      aria-invalid={Boolean(errors.fields.maxTeams)}
                      aria-describedby={describedBy(errors.fields.maxTeams && 'ct-maxTeams-error')}
                    />
                  </div>
                </Field>
              </div>

              {isMix && (
                <div className="sa-ct-alert sa-ct-alert--info" role="note">
                  <Shuffle aria-hidden />
                  <span>
                    <strong>Torneio MIX:</strong> os jogadores se inscrevem individualmente e
                    aguardam aprovação. Depois, na edição do torneio, você sorteia os times de{' '}
                    {MIX_TEAM_SIZE} entre os aprovados e gera a chave mata-mata.
                  </span>
                </div>
              )}

              <div className="sa-ct-grid sa-ct-grid--3">
                {formatFields.map((field) => (
                  <FormatSelect key={field.id} {...field} />
                ))}
              </div>
            </div>
          </section>

          <PrizeTiersEditor
            tiers={prizeTiers}
            onTiersChange={setPrizeTiers}
            summary={prizePoolSummary}
            onSummaryChange={setPrizePoolSummary}
            tierErrors={errors.tiers}
            listError={errors.fields.prizes}
            onTierEdited={handleTierEdited}
          />

          <div aria-live="polite">
            {errorCount > 0 && (
              <div className="sa-ct-alert sa-ct-alert--error" role="alert">
                <AlertTriangle aria-hidden />
                <span>
                  {errorCount === 1
                    ? 'Há 1 campo que precisa de atenção.'
                    : `Há ${errorCount} campos que precisam de atenção.`}{' '}
                  Revise os itens destacados acima.
                </span>
              </div>
            )}
            {success && (
              <div className="sa-ct-alert sa-ct-alert--success" role="status">
                <CheckCircle2 aria-hidden />
                <span>Torneio criado com sucesso! Redirecionando para a página do campeonato...</span>
              </div>
            )}
          </div>

          <div className="sa-ct-actions">
            <Link to="/torneios" className="sa-ct-btn sa-ct-btn--ghost">
              Cancelar
            </Link>
            <button
              type="submit"
              className="sa-ct-btn sa-ct-btn--primary"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting ? (
                <Loader2 className="sa-ct-spin" aria-hidden />
              ) : (
                <Trophy aria-hidden />
              )}
              {submitting ? 'Criando torneio...' : 'Criar torneio'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
