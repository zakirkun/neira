import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTING_KEYS } from '@neira/contracts';
import {
  compareModerationPriority,
  evaluateStrikeEscalation,
  mapActionToRoutingKey,
} from './moderation.util';

test('compareModerationPriority sorts URGENT -> HIGH -> MEDIUM -> LOW and oldest first', () => {
  const items = [
    { id: '1', priority: 'LOW', createdAt: new Date('2026-12-14T10:00:00Z') },
    { id: '2', priority: 'URGENT', createdAt: new Date('2026-12-14T11:00:00Z') },
    { id: '3', priority: 'URGENT', createdAt: new Date('2026-12-14T09:00:00Z') },
    { id: '4', priority: 'HIGH', createdAt: new Date('2026-12-14T08:00:00Z') },
  ];

  items.sort(compareModerationPriority);
  assert.deepEqual(
    items.map((i) => i.id),
    ['3', '2', '4', '1'],
  );
});

test('evaluateStrikeEscalation and mapActionToRoutingKey enforce Trust & Safety rules', () => {
  assert.equal(evaluateStrikeEscalation(1).recommendedStatus, 'ACTIVE');
  assert.equal(evaluateStrikeEscalation(3).recommendedStatus, 'SUSPENDED');
  assert.equal(evaluateStrikeEscalation(3).suspendHours, 72);
  assert.equal(evaluateStrikeEscalation(5).recommendedStatus, 'BANNED');

  assert.equal(mapActionToRoutingKey('REMOVE_VIDEO'), ROUTING_KEYS.MODERATION_VIDEO_REMOVED);
  assert.equal(
    mapActionToRoutingKey('SHADOW_RESTRICT'),
    ROUTING_KEYS.MODERATION_VIDEO_SHADOW_RESTRICTED,
  );
  assert.equal(mapActionToRoutingKey('BAN_USER'), ROUTING_KEYS.MODERATION_USER_SUSPENDED);
  assert.equal(mapActionToRoutingKey('MUTE_SOUND'), ROUTING_KEYS.MODERATION_SOUND_MUTED);
  assert.equal(mapActionToRoutingKey('DISMISS'), null);
});
