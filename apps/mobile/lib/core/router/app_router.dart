import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/auth/domain/auth_models.dart';
import '../../features/auth/presentation/auth_controller.dart';
import '../../features/auth/presentation/forgot_password_screen.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/auth/presentation/onboarding_wizard_screen.dart';
import '../../features/contacts/presentation/find_contacts_screen.dart';
import '../../features/creator_studio/presentation/creator_studio_screen.dart';
import '../../features/discovery/domain/place_models.dart';
import '../../features/discovery/presentation/collection_detail_screen.dart';
import '../../features/discovery/presentation/hashtag_screen.dart';
import '../../features/discovery/presentation/place_detail_screen.dart';
import '../../features/discovery/presentation/places_screen.dart';
import '../../features/discovery/presentation/search_screen.dart';
import '../../features/dm/presentation/chat_room_screen.dart';
import '../../features/dm/presentation/inbox_screen.dart';
import '../../features/feed/presentation/feed_screen.dart';
import '../../features/feed/presentation/video_detail_screen.dart';
import '../../features/profile/presentation/active_sessions_screen.dart';
import '../../features/profile/presentation/edit_profile_screen.dart';
import '../../features/profile/presentation/profile_screen.dart';
import '../../features/security/presentation/security_settings_screen.dart';
import '../../features/sounds/presentation/sound_detail_screen.dart';
import '../../features/splash/presentation/splash_screen.dart';
import '../media/video_player_pool_manager.dart';

final initialRouteProvider = Provider<String>((ref) => '/splash');

/// Routes requiring an authenticated user session.
bool _isProtectedRoute(String path) {
  return path == '/create' ||
      path.startsWith('/create/') ||
      path == '/inbox' ||
      path.startsWith('/inbox/') ||
      path.startsWith('/dm/') ||
      path.startsWith('/chat/') ||
      path == '/security' ||
      path == '/contacts/find' ||
      path == '/profile/edit' ||
      path == '/profile/sessions';
}

class _RouterAuthRefreshNotifier extends ChangeNotifier {
  void trigger() => notifyListeners();
}

final appRouterProvider = Provider<GoRouter>((ref) {
  final initialLocation = ref.watch(initialRouteProvider);
  final pool = ref.watch(videoPlayerPoolProvider);
  final refreshNotifier = _RouterAuthRefreshNotifier();

  ref.listen<AuthState>(authControllerProvider, (prev, next) {
    if (prev?.isAuthenticated != next.isAuthenticated) {
      refreshNotifier.trigger();
    }
  });
  ref.onDispose(refreshNotifier.dispose);

  final router = GoRouter(
    initialLocation: initialLocation,
    refreshListenable: refreshNotifier,
    redirect: (context, state) {
      final path = state.uri.path;
      final isAuthenticated = ref.read(authControllerProvider).isAuthenticated;

      if (!isAuthenticated && _isProtectedRoute(path)) {
        final from = Uri.encodeQueryComponent(state.uri.toString());
        return '/login?from=$from';
      }
      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: '/forgot-password',
        builder: (context, state) => const ForgotPasswordScreen(),
      ),
      GoRoute(
        path: '/security',
        builder: (context, state) => const SecuritySettingsScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => OnboardingWizardScreen(
          initialGooglePrefill: state.extra is GooglePrefillProfile
              ? state.extra as GooglePrefillProfile
              : null,
        ),
      ),
      GoRoute(
        path: '/contacts/find',
        builder: (context, state) => const FindContactsScreen(),
      ),
      GoRoute(
        path: '/search',
        builder: (context, state) => const SearchScreen(),
      ),
      GoRoute(
        path: '/v/:id',
        builder: (context, state) => VideoDetailScreen(
          videoId: state.pathParameters['id'] ?? '',
        ),
      ),
      GoRoute(
        path: '/sounds/:id',
        builder: (context, state) => SoundDetailScreen(
          soundId: state.pathParameters['id'] ?? 'sound',
          title: state.uri.queryParameters['title'] ?? 'Original Sound',
        ),
      ),
      GoRoute(
        path: '/places/:slug',
        builder: (context, state) => PlaceDetailScreen(
          slug: state.pathParameters['slug'] ?? 'benteng-belgica',
          initialPlace:
              state.extra is PlaceItem ? state.extra as PlaceItem : null,
        ),
      ),
      GoRoute(
        path: '/collections/:slug',
        builder: (context, state) => CollectionDetailScreen(
          slug: state.pathParameters['slug'] ?? '',
          initialCollection: state.extra is CuratedCollectionItem
              ? state.extra as CuratedCollectionItem
              : null,
        ),
      ),
      GoRoute(
        path: '/hashtags/:tag',
        builder: (context, state) => HashtagScreen(
          tag: state.pathParameters['tag'] ?? '',
        ),
      ),
      GoRoute(
        path: '/@:username',
        builder: (context, state) => ProfileScreen(
          username: state.pathParameters['username'],
        ),
      ),
      GoRoute(
        path: '/profile/edit',
        builder: (context, state) => const EditProfileScreen(),
      ),
      GoRoute(
        path: '/profile/sessions',
        builder: (context, state) => const ActiveSessionsScreen(),
      ),
      GoRoute(
        path: '/dm/:conversationId',
        builder: (context, state) => ChatRoomScreen(
          conversationId: state.pathParameters['conversationId'] ?? 'conv',
          peerUsername: state.uri.queryParameters['peer'] ?? 'neira_user',
          peerId: state.uri.queryParameters['peerId'],
        ),
      ),
      GoRoute(
        path: '/chat/:conversationId',
        builder: (context, state) => ChatRoomScreen(
          conversationId: state.pathParameters['conversationId'] ?? 'conv',
          peerUsername: state.uri.queryParameters['peer'] ?? 'neira_user',
          peerId: state.uri.queryParameters['peerId'],
        ),
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return _NeiraShellScaffold(navigationShell: navigationShell);
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/feed',
                builder: (context, state) => const FeedScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/places',
                builder: (context, state) => const PlacesScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/create',
                builder: (context, state) => CreatorStudioScreen(
                  initialSoundId: state.uri.queryParameters['soundId'],
                  initialSoundTitle: state.uri.queryParameters['soundTitle'],
                  initialPlaceId: state.uri.queryParameters['placeId'],
                  initialPlaceName: state.uri.queryParameters['placeName'],
                  initialRemixType: state.uri.queryParameters['remix'],
                  initialParentVideoId:
                      state.uri.queryParameters['parentVideoId'],
                  initialReplyCommentId:
                      state.uri.queryParameters['replyCommentId'],
                ),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/inbox',
                builder: (context, state) => InboxScreen(
                  shareVideoId: state.uri.queryParameters['shareVideoId'],
                  shareCaption: state.uri.queryParameters['caption'],
                ),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/profile',
                builder: (context, state) => const ProfileScreen(),
              ),
            ],
          ),
        ],
      ),
    ],
  );

  // Pause active feed audio whenever navigating away from /feed (including pushing
  // child screens like /search, /sounds/:id, /places/:slug, /dm/:id, or switching tabs).
  void syncPoolVisibility() {
    final location = router.routerDelegate.currentConfiguration.uri.path;
    final feedActive = location == '/feed' || location.startsWith('/v/');
    pool.setFeedVisibility(feedActive);
  }

  router.routerDelegate.addListener(syncPoolVisibility);
  ref.onDispose(() {
    router.routerDelegate.removeListener(syncPoolVisibility);
  });

  return router;
});

class _NeiraShellScaffold extends ConsumerWidget {
  const _NeiraShellScaffold({required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      body: navigationShell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: navigationShell.currentIndex,
        onDestinationSelected: (index) {
          // Immediately pause playback when leaving Home tab (index 0)
          ref.read(videoPlayerPoolProvider).setFeedVisibility(index == 0);
          navigationShell.goBranch(
            index,
            initialLocation: index == navigationShell.currentIndex,
          );
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home_rounded),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.explore_outlined),
            selectedIcon: Icon(Icons.explore_rounded),
            label: 'Places',
          ),
          NavigationDestination(
            icon: Icon(Icons.add_box_outlined),
            selectedIcon: Icon(Icons.add_box_rounded),
            label: 'Create',
          ),
          NavigationDestination(
            icon: Icon(Icons.chat_bubble_outline_rounded),
            selectedIcon: Icon(Icons.chat_bubble_rounded),
            label: 'Inbox',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}
