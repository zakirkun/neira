import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/features/engagement/data/engagement_repository.dart';

void main() {
  test('WatchTelemetryBuffer flushes automatically at threshold and detects fast skips', () async {
    final flushedBatches = <List<WatchTelemetryEvent>>[];
    final buffer = WatchTelemetryBuffer(
      flushThreshold: 3,
      onFlush: (batch) async => flushedBatches.add(batch),
    );

    await buffer.record(
      videoId: 'v1',
      watchDurationMs: 800,
      videoDurationMs: 15000,
    );
    await buffer.record(
      videoId: 'v2',
      watchDurationMs: 15000,
      videoDurationMs: 15000,
      didLoop: true,
    );
    expect(buffer.pendingCount, 2);
    expect(flushedBatches, isEmpty);

    await buffer.record(
      videoId: 'v3',
      watchDurationMs: 7500,
      videoDurationMs: 15000,
    );

    expect(buffer.pendingCount, 0);
    expect(flushedBatches.length, 1);
    expect(flushedBatches.first.length, 3);
    expect(flushedBatches.first[0].didSkipFast, isTrue);
    expect(flushedBatches.first[1].didLoop, isTrue);
    expect(flushedBatches.first[2].completionRatio, 0.5);
  });

  test('WatchTelemetryBuffer re-queues failed flushes safely', () async {
    var shouldFail = true;
    final buffer = WatchTelemetryBuffer(
      flushThreshold: 2,
      onFlush: (_) async {
        if (shouldFail) throw Exception('offline');
      },
    );

    await buffer.record(videoId: 'v1', watchDurationMs: 5000, videoDurationMs: 10000);
    await buffer.record(videoId: 'v2', watchDurationMs: 5000, videoDurationMs: 10000);
    expect(buffer.pendingCount, 2);

    shouldFail = false;
    await buffer.flush();
    expect(buffer.pendingCount, 0);
  });
}
