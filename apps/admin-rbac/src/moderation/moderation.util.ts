import {
  ROUTING_KEYS,
  type ModerationActionType,
  type ModerationPriority,
  type RoutingKey,
} from '@neira/contracts';

const PRIORITY_RANK: Record<ModerationPriority, number> = {
  URGENT: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export function compareModerationPriority(
  a: { priority: string; createdAt: Date },
  b: { priority: string; createdAt: Date },
): number {
  const rankA = PRIORITY_RANK[a.priority as ModerationPriority] ?? 1;
  const rankB = PRIORITY_RANK[b.priority as ModerationPriority] ?? 1;
  if (rankA !== rankB) return rankB - rankA; // URGENT first
  return a.createdAt.getTime() - b.createdAt.getTime(); // Oldest first (FIFO SLA)
}

export function evaluateStrikeEscalation(totalSeverityPoints: number): {
  recommendedStatus: 'ACTIVE' | 'SUSPENDED' | 'BANNED';
  suspendHours?: number;
} {
  if (totalSeverityPoints >= 5) {
    return { recommendedStatus: 'BANNED' };
  }
  if (totalSeverityPoints >= 3) {
    return { recommendedStatus: 'SUSPENDED', suspendHours: 72 };
  }
  return { recommendedStatus: 'ACTIVE' };
}

export function mapActionToRoutingKey(actionType: ModerationActionType): RoutingKey | null {
  switch (actionType) {
    case 'REMOVE_VIDEO':
      return ROUTING_KEYS.MODERATION_VIDEO_REMOVED;
    case 'SHADOW_RESTRICT':
      return ROUTING_KEYS.MODERATION_VIDEO_SHADOW_RESTRICTED;
    case 'SUSPEND_USER':
    case 'BAN_USER':
      return ROUTING_KEYS.MODERATION_USER_SUSPENDED;
    case 'MUTE_SOUND':
      return ROUTING_KEYS.MODERATION_SOUND_MUTED;
    default:
      return null;
  }
}
