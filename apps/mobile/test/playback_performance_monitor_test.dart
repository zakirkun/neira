import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/core/media/playback_performance_monitor.dart';

void main() {
  test('PlaybackPerformanceMonitor computes p50/p95 TTFF and enforces 300ms SLO target', () {
    final monitor = PlaybackPerformanceMonitor(maxSamples: 100, sloP95TargetMs: 300.0);

    for (var i = 0; i < 95; i++) {
      monitor.recordSwipeTtff(120.0 + (i % 60));
    }
    for (var i = 0; i < 5; i++) {
      monitor.recordSwipeTtff(240.0 + i * 10);
    }

    expect(monitor.sampleCount, 100);
    expect(monitor.p50Ms, lessThan(200));
    expect(monitor.p95Ms, lessThanOrEqualTo(300));
    expect(monitor.meetsSlo, isTrue);

    // Injecting slow spikes pushes p95 above 300ms SLO
    for (var i = 0; i < 10; i++) {
      monitor.recordSwipeTtff(480.0);
    }
    expect(monitor.sampleCount, 100); // Rolling window cap enforced
    expect(monitor.meetsSlo, isFalse);

    monitor.recordMemoryEviction();
    expect(monitor.memoryEvictionCount, 1);
  });

  test('AdaptivePrefetchPolicy scales down smoothly across Wi-Fi -> 4G -> 3G -> Offline', () {
    final wifi = AdaptivePrefetchPolicy.forNetwork(NetworkQualityTier.wifi);
    final g4 = AdaptivePrefetchPolicy.forNetwork(NetworkQualityTier.cellular4g);
    final g3 = AdaptivePrefetchPolicy.forNetwork(NetworkQualityTier.cellular3g);
    final offline = AdaptivePrefetchPolicy.forNetwork(NetworkQualityTier.offline);

    expect(wifi.prefetchEnabled, isTrue);
    expect(wifi.maxTargetHeightPx, 1080);
    expect(g4.maxTargetHeightPx, 720);
    expect(g3.prefetchSegmentCount, 1);
    expect(g3.maxTargetHeightPx, 480);
    expect(offline.prefetchEnabled, isFalse);
    expect(offline.prefetchSegmentCount, 0);
  });
}
