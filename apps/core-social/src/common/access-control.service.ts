import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, or } from 'drizzle-orm';
import { socialDb } from '../db/client';
import { follows, userBlocks, videos } from '../db/schema';

export interface AccessibleVideoSummary {
  id: string;
  authorId: string;
  status: string;
  visibility: string;
  allowComments: boolean;
  allowDownload: boolean;
  posterUrl: string | null;
  likesCount: number;
  bookmarksCount: number;
  sharesCount: number;
}

@Injectable()
export class AccessControlService {
  async isBlockedEitherWay(userA: string, userB: string): Promise<boolean> {
    if (userA === userB) return false;
    const [row] = await socialDb
      .select({ blockerId: userBlocks.blockerId })
      .from(userBlocks)
      .where(
        or(
          and(eq(userBlocks.blockerId, userA), eq(userBlocks.blockedId, userB)),
          and(eq(userBlocks.blockerId, userB), eq(userBlocks.blockedId, userA)),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  async getBlockedUserIds(viewerId?: string): Promise<Set<string>> {
    const blocked = new Set<string>();
    if (!viewerId) return blocked;
    const rows = await socialDb
      .select({ blockerId: userBlocks.blockerId, blockedId: userBlocks.blockedId })
      .from(userBlocks)
      .where(or(eq(userBlocks.blockerId, viewerId), eq(userBlocks.blockedId, viewerId)));
    for (const row of rows) {
      blocked.add(row.blockerId === viewerId ? row.blockedId : row.blockerId);
    }
    return blocked;
  }

  async getActiveFollowingSet(viewerId: string, candidateAuthorIds: string[]): Promise<Set<string>> {
    if (candidateAuthorIds.length === 0) return new Set();
    const rows = await socialDb
      .select({ followingId: follows.followingId })
      .from(follows)
      .where(
        and(
          eq(follows.followerId, viewerId),
          eq(follows.status, 'ACTIVE'),
          inArray(follows.followingId, candidateAuthorIds),
        ),
      );
    return new Set(rows.map((r) => r.followingId));
  }

  async assertVideoAccessible(
    videoId: string,
    viewerId?: string,
    opts?: { requirePublished?: boolean },
  ): Promise<AccessibleVideoSummary> {
    const [row] = await socialDb
      .select({
        id: videos.id,
        authorId: videos.authorId,
        status: videos.status,
        visibility: videos.visibility,
        deletedAt: videos.deletedAt,
        allowComments: videos.allowComments,
        allowDownload: videos.allowDownload,
        posterUrl: videos.posterUrl,
        likesCount: videos.likesCount,
        bookmarksCount: videos.bookmarksCount,
        sharesCount: videos.sharesCount,
      })
      .from(videos)
      .where(eq(videos.id, videoId))
      .limit(1);

    if (!row || row.deletedAt || row.status === 'REMOVED') {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    const isAuthor = Boolean(viewerId && viewerId === row.authorId);
    if (opts?.requirePublished && row.status !== 'PUBLISHED') {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }
    if (!isAuthor && row.status !== 'PUBLISHED') {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    if (!isAuthor) {
      if (row.visibility === 'PRIVATE') {
        throw new ForbiddenException({
          code: 'VIDEO_PRIVATE',
          message: 'This video is private',
        });
      }

      if (viewerId && (await this.isBlockedEitherWay(viewerId, row.authorId))) {
        throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
      }

      if (row.visibility === 'FOLLOWERS') {
        if (!viewerId) {
          throw new ForbiddenException({
            code: 'VIDEO_FOLLOWERS_ONLY',
            message: 'Sign in and follow this creator to view this video',
          });
        }
        const [follow] = await socialDb
          .select({ followerId: follows.followerId })
          .from(follows)
          .where(
            and(
              eq(follows.followerId, viewerId),
              eq(follows.followingId, row.authorId),
              eq(follows.status, 'ACTIVE'),
            ),
          )
          .limit(1);
        if (!follow) {
          throw new ForbiddenException({
            code: 'VIDEO_FOLLOWERS_ONLY',
            message: 'Only approved followers can view this video',
          });
        }
      }
    }

    return {
      id: row.id,
      authorId: row.authorId,
      status: row.status,
      visibility: row.visibility,
      allowComments: row.allowComments,
      allowDownload: row.allowDownload,
      posterUrl: row.posterUrl,
      likesCount: row.likesCount,
      bookmarksCount: row.bookmarksCount,
      sharesCount: row.sharesCount,
    };
  }
}
