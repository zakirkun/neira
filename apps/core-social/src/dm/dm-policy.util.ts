import type { DmPrivacy } from '@neira/contracts';

/**
 * Deterministic sorted pair key guaranteeing a single 1-on-1 conversation row per user pair.
 */
export function buildCanonicalPairKey(userA: string, userB: string): string {
  if (!userA || !userB || userA === userB) {
    throw new Error('INVALID_DM_PAIR: Two distinct user IDs are required');
  }
  return userA < userB ? `${userA}:${userB}` : `${userB}:${userA}`;
}

export interface DmPolicyEvaluation {
  allowed: boolean;
  isRequest: boolean;
  reasonCode?: 'USER_BLOCKED' | 'DM_DISABLED';
}

/**
 * Enforces PRD FR-DM-04 privacy controls:
 * - Blocked in either direction -> denied (403)
 * - NONE -> denied (403)
 * - EVERYONE -> allowed straight into primary inbox
 * - MUTUALS -> mutual followers go to primary inbox; non-mutuals route to Message Requests
 */
export function evaluateDmPrivacyPolicy(params: {
  isBlocked: boolean;
  recipientDmPrivacy: DmPrivacy;
  isMutualFollow: boolean;
}): DmPolicyEvaluation {
  if (params.isBlocked) {
    return { allowed: false, isRequest: false, reasonCode: 'USER_BLOCKED' };
  }
  if (params.recipientDmPrivacy === 'NONE') {
    return { allowed: false, isRequest: false, reasonCode: 'DM_DISABLED' };
  }
  if (params.recipientDmPrivacy === 'EVERYONE') {
    return { allowed: true, isRequest: false };
  }
  // MUTUALS
  return {
    allowed: true,
    isRequest: !params.isMutualFollow,
  };
}
