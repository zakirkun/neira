import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/auth/domain/auth_models.dart';
import '../../features/auth/presentation/forgot_password_screen.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/auth/presentation/onboarding_wizard_screen.dart';
import '../../features/contacts/presentation/find_contacts_screen.dart';
import '../../features/creator_studio/presentation/creator_studio_screen.dart';
import '../../features/discovery/domain/place_models.dart';
import '../../features/discovery/presentation/place_detail_screen.dart';
import '../../features/discovery/presentation/places_screen.dart';
import '../../features/discovery/presentation/search_screen.dart';
import '../../features/dm/presentation/chat_room_screen.dart';
import '../../features/dm/presentation/inbox_screen.dart';
import '../../features/feed/presentation/feed_screen.dart';
import '../../features/profile/presentation/profile_screen.dart';
import '../../features/security/presentation/security_settings_screen.dart';
import '../../features/sounds/presentation/sound_detail_screen.dart';
import '../../features/splash/presentation/splash_screen.dart';

final initialRouteProvider = Provider<String>((ref) => '/splash');

final appRouterProvider = Provider<GoRouter>((ref) {
  final initialLocation = ref.watch(initialRouteProvider);
  return GoRouter(
    initialLocation: initialLocation,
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
          initialPlace: state.extra is PlaceItem ? state.extra as PlaceItem : null,
        ),
      ),
      GoRoute(
        path: '/dm/:conversationId',
        builder: (context, state) => ChatRoomScreen(
          conversationId: state.pathParameters['conversationId'] ?? 'conv',
          peerUsername: state.uri.queryParameters['peer'] ?? 'neira_user',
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
                builder: (context, state) => const CreatorStudioScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/inbox',
                builder: (context, state) => const InboxScreen(),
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
});

class _NeiraShellScaffold extends StatelessWidget {
  const _NeiraShellScaffold({required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: navigationShell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: navigationShell.currentIndex,
        onDestinationSelected: (index) {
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
