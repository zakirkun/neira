import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/app.dart';
import 'package:neira_mobile/core/media/video_player_pool_manager.dart';
import 'package:neira_mobile/core/router/app_router.dart';

void main() {
  testWidgets('NeiraApp navigates Feed -> Comments -> Studio -> Places -> DM Chat cleanly',
      (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          initialRouteProvider.overrideWithValue('/feed'),
        ],
        child: const NeiraApp(),
      ),
    );
    await tester.pumpAndSettle();

    // 1. Feed Screen + Banda Neira Showcase + Gestures
    expect(find.text('For You'), findsOneWidget);
    expect(find.text('@banda_stories'), findsOneWidget);

    await tester.tap(find.byType(PageView));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byIcon(Icons.play_arrow_rounded), findsOneWidget);

    await tester.tap(find.byIcon(Icons.favorite_border_rounded));
    await tester.pump();
    expect(find.byIcon(Icons.favorite_rounded), findsOneWidget);

    // 2. Comments Bottom Sheet with Video Reply option
    await tester.tap(find.byIcon(Icons.mode_comment_outlined));
    await tester.pumpAndSettle();
    expect(find.text('Pinned'), findsOneWidget);
    expect(find.text('Reply with Video'), findsWidgets);

    await tester.tap(find.byIcon(Icons.close_rounded));
    await tester.pumpAndSettle();

    // 3. Banda Neira Places & Curated Trails
    await tester.tap(find.text('Places').last);
    await tester.pumpAndSettle();
    expect(find.text('Curated Story Collections'), findsOneWidget);
    expect(find.text('Spice Route Heritage'), findsOneWidget);
    expect(find.text('Benteng Belgica'), findsOneWidget);

    // 4. Inbox -> Messages -> 1-on-1 Chat Room with Shared Neira Video Card
    await tester.tap(find.text('Inbox'));
    await tester.pumpAndSettle();
    expect(find.text('@spice_routes'), findsOneWidget);

    await tester.tap(find.text('@spice_routes'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Fort Belgica'), findsWidgets);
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
