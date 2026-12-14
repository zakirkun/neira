import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/app.dart';
import 'package:neira_mobile/core/media/video_player_pool_manager.dart';

void main() {
  testWidgets('NeiraApp renders vertical FeedScreen with Banda Neira showcase & gestures',
      (tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: NeiraApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('For You'), findsOneWidget);
    expect(find.text('@banda_stories'), findsOneWidget);
    expect(find.textContaining('Benteng Belgica'), findsOneWidget);

    // Tap Play/Pause (wait > kDoubleTapTimeout 300ms for single-tap disambiguation)
    await tester.tap(find.byType(PageView));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byIcon(Icons.play_arrow_rounded), findsOneWidget);

    // Tap like heart increments count optimistically with 0ms lag
    await tester.tap(find.byIcon(Icons.favorite_border_rounded));
    await tester.pump();
    expect(find.byIcon(Icons.favorite_rounded), findsOneWidget);

    // Tap Comments opens CommentsBottomSheet with Pinned badge
    await tester.tap(find.byIcon(Icons.mode_comment_outlined));
    await tester.pumpAndSettle();
    expect(find.text('Pinned'), findsOneWidget);
    expect(find.text('Liked by creator'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.close_rounded));
    await tester.pumpAndSettle();

    // Navigate to Creator Studio and select Banda Sunset filter preset
    await tester.tap(find.text('Create'));
    await tester.pumpAndSettle();
    expect(find.text('Neira Studio'), findsOneWidget);

    await tester.tap(find.text('Banda Sunset'));
    await tester.pump();
    expect(find.textContaining('Filter: Banda Sunset'), findsOneWidget);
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
