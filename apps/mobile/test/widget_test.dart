import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/app.dart';
import 'package:neira_mobile/core/config/env_config.dart';
import 'package:neira_mobile/core/media/video_player_pool_manager.dart';
import 'package:neira_mobile/core/router/app_router.dart';
import 'package:neira_mobile/features/auth/domain/auth_models.dart';
import 'package:neira_mobile/features/auth/presentation/auth_controller.dart';
import 'package:neira_mobile/features/discovery/data/places_repository.dart';
import 'package:neira_mobile/features/discovery/domain/place_models.dart';
import 'package:neira_mobile/features/dm/data/dm_repository.dart';
import 'package:neira_mobile/features/dm/domain/dm_models.dart';
import 'package:neira_mobile/features/engagement/data/engagement_repository.dart';
import 'package:neira_mobile/features/feed/data/feed_repository.dart';
import 'package:neira_mobile/features/feed/domain/video_feed_item.dart';

class _AuthenticatedTestAuthController extends AuthController {
  @override
  AuthState build() => const AuthState(
        user: NeiraUser(
          id: 'usr-me',
          username: 'alya_banda',
          displayName: 'Alya Pratama',
          isVerified: true,
        ),
      );
}

class _FakeFeedRepository extends FeedRepository {
  _FakeFeedRepository() : super(Dio());

  @override
  Future<FeedPageResult> fetchFeed({
    required FeedTab tab,
    String? cursor,
    int limit = 10,
  }) async {
    return const FeedPageResult(
      items: [
        VideoFeedItem(
          id: 'vid-banda-1',
          authorId: 'usr-banda',
          authorUsername: 'banda_stories',
          authorDisplayName: 'Banda Neira Stories',
          authorVerified: true,
          caption: 'Golden hour drifting past Gunung Api and Fort Belgica #BandaNeira',
          soundId: 'snd-1',
          soundTitle: 'Original Sound - @banda_stories',
          placeId: 'place-belgica',
          placeSlug: 'benteng-belgica',
          placeName: 'Benteng Belgica',
          placeRegion: 'Banda Neira, Maluku',
          durationMs: 22000,
          likesCount: 1420,
          commentsCount: 2,
          bookmarksCount: 312,
          sharesCount: 95,
        ),
      ],
      nextCursor: null,
      hasMore: false,
    );
  }
}

class _FakeEngagementRepository extends EngagementRepository {
  _FakeEngagementRepository() : super(Dio());

  final List<String> likedVideoIds = [];

  @override
  Future<void> toggleLike(String videoId, {required bool like}) async {
    if (like) likedVideoIds.add(videoId);
  }

  @override
  Future<void> toggleBookmark(
    String videoId, {
    required bool bookmark,
    String? folderId,
  }) async {}

  @override
  Future<void> sendWatchBatch(List<WatchTelemetryEvent> events) async {}

  @override
  Future<List<CommentItem>> fetchComments(String videoId) async {
    return [
      CommentItem(
        id: 'c-1',
        videoId: videoId,
        authorId: 'usr-banda',
        authorUsername: 'banda_stories',
        authorDisplayName: 'Banda Neira Stories',
        body: 'Welcome to Banda Neira! Best sunset view is right from Fort Belgica.',
        isPinned: true,
        likedByCreator: true,
        likesCount: 48,
      ),
    ];
  }
}

class _FakePlacesRepository extends PlacesRepository {
  _FakePlacesRepository() : super(Dio());

  @override
  Future<List<PlaceItem>> fetchFeaturedPlaces({int limit = 25}) async {
    return const [
      PlaceItem(
        id: 'place-belgica',
        slug: 'benteng-belgica',
        name: 'Benteng Belgica',
        region: 'Banda Neira, Maluku',
        category: 'HERITAGE',
        latitude: -4.5246,
        longitude: 129.8992,
        isVerified: true,
        videosCount: 412,
      ),
    ];
  }

  @override
  Future<List<CuratedCollectionItem>> fetchCuratedCollections({
    int limit = 20,
  }) async {
    return const [
      CuratedCollectionItem(
        id: 'col-spice-route',
        slug: 'spice-route-heritage',
        title: 'Spice Route Heritage',
        subtitle: 'Forts, nutmeg groves & colonial stone lanes of Banda Neira',
        regionTag: 'Banda Neira',
        videosCount: 24,
      ),
    ];
  }
}

class _FakeDmRepository extends DmRepository {
  _FakeDmRepository() : super(Dio());

  @override
  Future<List<DmConversationSummary>> listConversations({
    bool requestsOnly = false,
    int limit = 30,
  }) async {
    if (requestsOnly) return const [];
    return const [
      DmConversationSummary(
        id: 'conv-banda-1',
        peerId: 'usr-spice',
        peerUsername: 'spice_routes',
        peerDisplayName: 'Nusantara Spice Routes',
        lastMessagePreview: 'Shared a Neira video · Fort Belgica Sunset',
        unreadCount: 1,
      ),
    ];
  }

  @override
  Future<List<DmMessageItem>> listMessages(
    String conversationId, {
    int limit = 50,
  }) async {
    return [
      DmMessageItem(
        id: 'msg-1',
        conversationId: conversationId,
        senderId: 'usr-spice',
        msgType: 'VIDEO_SHARE',
        body: 'Check out this sunset over Fort Belgica!',
        sharedVideo: const DmSharedVideoCard(
          id: 'vid-banda-1',
          authorUsername: 'banda_stories',
          caption: 'Golden hour at Fort Belgica',
        ),
        createdAt: DateTime(2026, 12, 14, 10, 0),
      ),
    ];
  }

  @override
  Future<void> markConversationRead(
    String conversationId,
    String lastReadMessageId,
  ) async {}

  @override
  Future<List<NotificationItem>> listNotifications({
    String category = 'ALL',
    int limit = 40,
  }) async {
    return const [];
  }
}

void main() {
  testWidgets(
    'NeiraApp wires live Feed -> Like -> Comments -> Places -> DM Chat cleanly',
    (tester) async {
      final fakeEngagement = _FakeEngagementRepository();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            initialRouteProvider.overrideWithValue('/feed'),
            authControllerProvider.overrideWith(
              _AuthenticatedTestAuthController.new,
            ),
            feedRepositoryProvider.overrideWithValue(_FakeFeedRepository()),
            engagementRepositoryProvider.overrideWithValue(fakeEngagement),
            placesRepositoryProvider.overrideWithValue(_FakePlacesRepository()),
            dmRepositoryProvider.overrideWithValue(_FakeDmRepository()),
          ],
          child: const NeiraApp(),
        ),
      );
      await tester.pumpAndSettle();

      // 1. Feed Screen loads from FeedRepository + gestures + persisted like
      expect(find.text('For You'), findsOneWidget);
      expect(find.text('@banda_stories'), findsOneWidget);

      await tester.tap(find.byType(PageView));
      await tester.pump(const Duration(milliseconds: 400));
      expect(find.byIcon(Icons.play_arrow_rounded), findsOneWidget);

      await tester.tap(find.byIcon(Icons.favorite_border_rounded));
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.favorite_rounded), findsOneWidget);
      expect(fakeEngagement.likedVideoIds, ['vid-banda-1']);

      // 2. Comments Bottom Sheet loads from EngagementRepository
      await tester.tap(find.byIcon(Icons.mode_comment_outlined));
      await tester.pumpAndSettle();
      expect(find.text('Pinned'), findsOneWidget);
      expect(find.text('Reply with Video'), findsWidgets);

      await tester.tap(find.byIcon(Icons.close_rounded));
      await tester.pumpAndSettle();

      // 3. Banda Neira Places & Curated Trails from PlacesRepository
      await tester.tap(find.text('Places').last);
      await tester.pumpAndSettle();
      expect(find.text('Curated Story Collections'), findsOneWidget);
      expect(find.text('Spice Route Heritage'), findsOneWidget);
      expect(find.text('Benteng Belgica'), findsOneWidget);

      // 4. Inbox -> Messages -> 1-on-1 Chat Room from DmRepository
      await tester.tap(find.text('Inbox'));
      await tester.pumpAndSettle();
      expect(find.text('@spice_routes'), findsOneWidget);

      await tester.tap(find.text('@spice_routes'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Fort Belgica'), findsWidgets);
    },
  );

  test('EnvConfig.resolveGatewayUrl rewrites localhost dev URLs for Android emulator', () {
    expect(
      EnvConfig.resolveGatewayUrl(
        'http://localhost:8080/media/videos/v1/master.m3u8',
        baseUrlOverride: 'http://10.0.2.2:8080/api/v1',
      ),
      'http://10.0.2.2:8080/media/videos/v1/master.m3u8',
    );
    expect(
      EnvConfig.resolveGatewayUrl(
        '/api/v1/media/upload/vid-1?token=abc',
        baseUrlOverride: 'http://10.0.2.2:8080/api/v1',
      ),
      'http://10.0.2.2:8080/api/v1/media/upload/vid-1?token=abc',
    );
  });

  test('VideoFeedItem.fromJson parses full author, sound, place, remix, and permission fields', () {
    final item = VideoFeedItem.fromJson({
      'id': 'vid-99',
      'caption': 'Diving Gunung Api',
      'hlsMasterUrl': 'http://localhost:8080/media/videos/vid-99/master.m3u8',
      'mp4FallbackUrl': 'http://localhost:8080/media/videos/vid-99/fallback.mp4',
      'remixType': 'DUET',
      'parentVideoId': 'vid-parent',
      'allowComments': false,
      'allowDuet': true,
      'allowStitch': false,
      'allowDownload': true,
      'author': {
        'id': 'author-1',
        'username': 'maluku_diver',
        'displayName': 'Maluku Diver',
        'isVerified': true,
      },
      'sound': {
        'id': 'sound-42',
        'title': 'Banda Breeze',
        'authorUsername': 'banda_music',
      },
      'place': {
        'id': 'place-1',
        'slug': 'gunung-api-banda',
        'name': 'Gunung Api Banda',
        'region': 'Maluku',
      },
    });

    expect(item.authorId, 'author-1');
    expect(item.soundId, 'sound-42');
    expect(item.placeId, 'place-1');
    expect(item.placeSlug, 'gunung-api-banda');
    expect(item.remixType, 'DUET');
    expect(item.parentVideoId, 'vid-parent');
    expect(item.allowComments, isFalse);
    expect(item.allowStitch, isFalse);
    expect(item.hlsMasterUrl, 'http://10.0.2.2:8080/media/videos/vid-99/master.m3u8');
  });

  test('VideoPlayerPoolPlanner caps active slots at 3 and recycles deterministically', () {
    const planner = VideoPlayerPoolPlanner(maxPoolSize: 3);

    final window0 = planner.computeWindow(activeIndex: 0, itemCount: 10);
    expect(window0.length, 2);
    expect(window0.map((s) => s.feedIndex).toList(), [0, 1]);

    final window5 = planner.computeWindow(activeIndex: 5, itemCount: 10);
    expect(window5.length, 3);
    expect(window5.map((s) => s.feedIndex).toList(), [4, 5, 6]);
    expect(window5.map((s) => s.slotId).toSet().length, 3);
  });
}
