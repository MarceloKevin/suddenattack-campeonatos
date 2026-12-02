import type { Slot } from './match-rules';
import type { VetoTurn } from './veto';

export interface ViewerContext {
  isAdmin: boolean;
  /** Lado em que o usuário está escalado (lineup/reserva, ou sorteado no time MIX). */
  playerSlot: Slot | null;
  /** Lado do time de que o usuário é capitão (times MIX não têm capitão). */
  captainSlot: Slot | null;
}

export interface MatchContext {
  bothTeamsDefined: boolean;
  isBye: boolean;
  completed: boolean;
  adminCalled: boolean;
  vetoTurn: VetoTurn | null;
}

export interface MatchPermissions {
  canChat: boolean;
  canUploadEvidence: boolean;
  canManage: boolean;
  canCallAdmin: boolean;
  canVeto: boolean;
}

/**
 * Chat e provas: escalados dos dois times e admins. Chamar admin: só escalados, uma vez por
 * partida. Veto: capitão do lado da vez (ou admin, conduzindo pelo lado da vez).
 */
export function matchPermissions(viewer: ViewerContext, match: MatchContext): MatchPermissions {
  const playable = match.bothTeamsDefined && !match.isBye;
  const participant = viewer.playerSlot !== null;
  const turn = match.vetoTurn;
  return {
    canChat: playable && (participant || viewer.isAdmin),
    canUploadEvidence: playable && (participant || viewer.isAdmin),
    canManage: viewer.isAdmin,
    canCallAdmin: playable && participant && !match.adminCalled,
    canVeto:
      playable &&
      !match.completed &&
      turn !== null &&
      (viewer.isAdmin || viewer.captainSlot === turn.side),
  };
}

/** Lado em que o usuário age no veto: o do time de que é capitão; admin age pelo lado da vez. */
export function vetoSideFor(viewer: ViewerContext, turn: VetoTurn): Slot | null {
  if (viewer.captainSlot) return viewer.captainSlot;
  return viewer.isAdmin ? turn.side : null;
}
