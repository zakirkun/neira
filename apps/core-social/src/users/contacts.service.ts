import { Injectable } from '@nestjs/common';
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { hashPhoneForContactMatch, pepperContactPhoneHash } from '@neira/common';
import type { MatchedContactUserDto } from '@neira/contracts';
import { socialDb } from '../db/client';
import { follows, userBlocks, users } from '../db/schema';
import { parseWithSchema } from '../auth/auth.validation';

const contactMatchSchema = z.object({
  phoneHashes: z.array(z.string().regex(/^[a-f0-9]{64}$/i)).max(500).optional(),
  phones: z.array(z.string().max(32)).max(500).optional(),
  defaultCountryCode: z.string().max(6).default('62'),
});

/**
 * Pure helper combining pre-hashed SHA-256 values and raw phone numbers into deduplicated
 * privacy-preserving SHA-256 contact hashes (max 500 per request).
 */
export function collectContactHashes(input: {
  phoneHashes?: string[];
  phones?: string[];
  defaultCountryCode?: string;
}): string[] {
  const unique = new Set<string>();
  for (const h of input.phoneHashes ?? []) {
    const clean = h.trim().toLowerCase();
    if (/^[a-f0-9]{64}$/.test(clean)) unique.add(clean);
  }
  for (const rawPhone of input.phones ?? []) {
    try {
      unique.add(hashPhoneForContactMatch(rawPhone, input.defaultCountryCode ?? '62'));
    } catch {
      // Skip malformed contact entries gracefully
    }
  }
  return Array.from(unique).slice(0, 500);
}

@Injectable()
export class ContactsService {
  async matchContacts(viewerId: string, rawBody: unknown): Promise<MatchedContactUserDto[]> {
    const dto = parseWithSchema(contactMatchSchema, rawBody ?? {});
    const hashes = collectContactHashes(dto);
    if (hashes.length === 0) return [];

    // Match server-peppered hashes (v2) as well as legacy unpeppered hashes for smooth migration
    const lookupHashes = new Set<string>();
    const storedToClientHash = new Map<string, string>();
    for (const clientHash of hashes) {
      const peppered = pepperContactPhoneHash(clientHash);
      lookupHashes.add(peppered);
      lookupHashes.add(clientHash);
      storedToClientHash.set(peppered, clientHash);
      storedToClientHash.set(clientHash, clientHash);
    }

    const matchedUsers = await socialDb
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        isVerified: users.isVerified,
        phoneHash: users.phoneHash,
      })
      .from(users)
      .where(
        and(
          inArray(users.phoneHash, Array.from(lookupHashes)),
          eq(users.status, 'ACTIVE'),
          ne(users.id, viewerId),
        ),
      )
      .limit(200);

    if (matchedUsers.length === 0) return [];

    const candidateIds = matchedUsers.map((u) => u.id);

    const [blockedRows, followedRows] = await Promise.all([
      socialDb
        .select({ blockerId: userBlocks.blockerId, blockedId: userBlocks.blockedId })
        .from(userBlocks)
        .where(
          or(
            and(eq(userBlocks.blockerId, viewerId), inArray(userBlocks.blockedId, candidateIds)),
            and(inArray(userBlocks.blockerId, candidateIds), eq(userBlocks.blockedId, viewerId)),
          ),
        ),
      socialDb
        .select({ followingId: follows.followingId })
        .from(follows)
        .where(
          and(
            eq(follows.followerId, viewerId),
            eq(follows.status, 'ACTIVE'),
            inArray(follows.followingId, candidateIds),
          ),
        ),
    ]);

    const blockedSet = new Set<string>();
    for (const b of blockedRows) {
      blockedSet.add(b.blockerId === viewerId ? b.blockedId : b.blockerId);
    }
    const followingSet = new Set(followedRows.map((f) => f.followingId));

    return matchedUsers
      .filter((u) => !blockedSet.has(u.id) && Boolean(u.phoneHash))
      .map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarUrl: u.avatarUrl,
        isVerified: u.isVerified,
        isFollowing: followingSet.has(u.id),
        phoneHash: storedToClientHash.get(u.phoneHash!) ?? u.phoneHash!,
      }));
  }
}
