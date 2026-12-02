import {
  MAPS_TO_PLAY,
  MatchRuleError,
  sideForStep,
  type DecisionStatus,
  type MatchFormat,
  type Slot,
  type VetoAction,
} from './match-rules';

/** Decisão gravada (uma linha de MatchMap). `order` = posição na sequência do veto. */
export interface VetoDecision {
  mapId: string;
  order: number;
  status: DecisionStatus;
  pickedBy: Slot | null;
}

export interface VetoTurn {
  step: number;
  action: VetoAction;
  side: Slot;
}

/**
 * Sequência do veto (sem o mapa decisivo), alternando os lados a cada ação a partir do time 1:
 * bans = pool − mapas da série; picks = mapas da série − 1. MD1 só bane; MD3/MD5 abrem com até
 * 2 bans, depois os picks, depois os bans restantes. O mapa que sobra é o decisivo.
 * Ex. (pool de 7): MD1 = 6 bans; MD3 = ban, ban, pick, pick, ban, ban; MD5 = ban, ban, 4 picks.
 */
export function vetoSequence(format: MatchFormat, poolSize: number): VetoAction[] {
  const toPlay = MAPS_TO_PLAY[format];
  if (poolSize < toPlay || poolSize < 1) {
    throw new MatchRuleError('VETO_POOL_TOO_SMALL', { needed: toPlay, format });
  }
  const bans = poolSize - toPlay;
  const picks = toPlay - 1;
  if (bans === 0 && picks === 0) return ['pick'];
  const opening = format === 'MD1' ? bans : Math.min(2, bans);
  return [
    ...Array<VetoAction>(opening).fill('ban'),
    ...Array<VetoAction>(picks).fill('pick'),
    ...Array<VetoAction>(bans - opening).fill('ban'),
  ];
}

export interface VetoState {
  /** Próxima ação esperada; null quando o veto terminou. */
  turn: VetoTurn | null;
  complete: boolean;
  /** Mapas do pool ainda livres, na ordem do pool. */
  available: string[];
}

export function vetoState(
  format: MatchFormat,
  pool: readonly string[],
  decisions: readonly VetoDecision[],
): VetoState {
  const sequence = vetoSequence(format, pool.length);
  const decided = new Set(decisions.map((d) => d.mapId));
  const available = pool.filter((id) => !decided.has(id));
  // O decisivo é gravado junto com a última ação, então basta contar as decisões.
  const done = decisions.length;
  const total = sequence.length + (pool.length - sequence.length === 1 ? 1 : 0);
  const action = done < sequence.length ? sequence[done] : undefined;
  return {
    turn: action ? { step: done + 1, action, side: sideForStep(done) } : null,
    complete: done >= total,
    available,
  };
}

/**
 * Aplica uma ação do veto na ordem do formato. Devolve as decisões novas a gravar: a própria
 * ação e, se ela fecha a sequência, o mapa decisivo (o que sobrou, sem lado).
 */
export function applyVetoAction(
  format: MatchFormat,
  pool: readonly string[],
  decisions: readonly VetoDecision[],
  input: { mapId: string; action: VetoAction; side: Slot },
): VetoDecision[] {
  const state = vetoState(format, pool, decisions);
  if (!state.turn) throw new MatchRuleError('VETO_COMPLETE');
  if (input.side !== state.turn.side) throw new MatchRuleError('VETO_NOT_YOUR_TURN');
  if (input.action !== state.turn.action) {
    throw new MatchRuleError('VETO_WRONG_ACTION', { action: state.turn.action });
  }
  if (!pool.includes(input.mapId)) throw new MatchRuleError('VETO_MAP_NOT_IN_POOL');
  if (!state.available.includes(input.mapId)) throw new MatchRuleError('VETO_MAP_TAKEN');

  const nextOrder = Math.max(0, ...decisions.map((d) => d.order)) + 1;
  const created: VetoDecision[] = [
    {
      mapId: input.mapId,
      order: nextOrder,
      status:
        input.action === 'pick'
          ? 'PICKED'
          : input.side === 'TEAM1'
            ? 'BANNED_TEAM1'
            : 'BANNED_TEAM2',
      pickedBy: input.action === 'pick' ? input.side : null,
    },
  ];
  const remaining = state.available.filter((id) => id !== input.mapId);
  const sequence = vetoSequence(format, pool.length);
  if (state.turn.step === sequence.length && remaining.length === 1) {
    created.push({ mapId: remaining[0]!, order: nextOrder + 1, status: 'PICKED', pickedBy: null });
  }
  return created;
}
