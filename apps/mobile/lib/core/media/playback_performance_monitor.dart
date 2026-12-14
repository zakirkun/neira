import 'dart:collection';

enum NetworkQualityTier { wifi, cellular4g, cellular3g, offline }

class AdaptivePrefetchPolicy {
  const AdaptivePrefetchPolicy({
    required this.prefetchEnabled,
    required this.prefetchSegmentCount,
    required this.maxTargetHeightPx,
  });

  final bool prefetchEnabled;
  final int prefetchSegmentCount;
  final int maxTargetHeightPx;

  static AdaptivePrefetchPolicy forNetwork(NetworkQualityTier tier) {
    switch (tier) {
      case NetworkQualityTier.wifi:
        return const AdaptivePrefetchPolicy(
          prefetchEnabled: true,
          prefetchSegmentCount: 2,
          maxTargetHeightPx: 1080,
        );
      case NetworkQualityTier.cellular4g:
        return const AdaptivePrefetchPolicy(
          prefetchEnabled: true,
          prefetchSegmentCount: 2,
          maxTargetHeightPx: 720,
        );
      case NetworkQualityTier.cellular3g:
        return const AdaptivePrefetchPolicy(
          prefetchEnabled: true,
          prefetchSegmentCount: 1,
          maxTargetHeightPx: 480,
        );
      case NetworkQualityTier.offline:
        return const AdaptivePrefetchPolicy(
          prefetchEnabled: false,
          prefetchSegmentCount: 0,
          maxTargetHeightPx: 360,
        );
    }
  }
}

/// Tracks mobile swipe-to-first-frame (TTFF) latency against Neira's `< 300ms` p95 SLO,
/// network-adaptive prefetch behavior, and memory-pressure eviction counts.
class PlaybackPerformanceMonitor {
  PlaybackPerformanceMonitor({
    this.maxSamples = 100,
    this.sloP95TargetMs = 300.0,
  });

  final int maxSamples;
  final double sloP95TargetMs;

  final ListQueue<double> _ttffSamplesMs = ListQueue<double>();
  NetworkQualityTier _networkTier = NetworkQualityTier.wifi;
  int _memoryEvictionCount = 0;

  NetworkQualityTier get networkTier => _networkTier;
  AdaptivePrefetchPolicy get prefetchPolicy =>
      AdaptivePrefetchPolicy.forNetwork(_networkTier);
  int get sampleCount => _ttffSamplesMs.length;
  int get memoryEvictionCount => _memoryEvictionCount;

  void setNetworkTier(NetworkQualityTier tier) {
    _networkTier = tier;
  }

  void recordSwipeTtff(double milliseconds) {
    if (milliseconds < 0 || !milliseconds.isFinite) return;
    if (_ttffSamplesMs.length >= maxSamples) {
      _ttffSamplesMs.removeFirst();
    }
    _ttffSamplesMs.addLast(milliseconds);
  }

  void recordMemoryEviction() {
    _memoryEvictionCount += 1;
  }

  double get p50Ms => _percentile(0.50);
  double get p95Ms => _percentile(0.95);
  bool get meetsSlo => _ttffSamplesMs.isEmpty || p95Ms <= sloP95TargetMs;

  double _percentile(double p) {
    if (_ttffSamplesMs.isEmpty) return 0;
    final sorted = _ttffSamplesMs.toList()..sort();
    final idx = ((sorted.length - 1) * p).ceil().clamp(0, sorted.length - 1);
    return sorted[idx];
  }
}
