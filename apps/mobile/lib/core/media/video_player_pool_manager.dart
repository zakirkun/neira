import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'local_hls_cache_proxy.dart';
import 'playback_performance_monitor.dart';

/// Sliding-window slot allocation model for Neira's strict 3-player `media_kit` pool.
///
/// Guarantees that at most [maxPoolSize] (3) native hardware decoders exist at any
/// time across an arbitrarily long vertical feed: Previous (N-1), Active (N), Next (N+1).
enum PlayerSlotRole { previous, active, next }

class PoolSlotAssignment {
  const PoolSlotAssignment({
    required this.slotId,
    required this.feedIndex,
    required this.role,
  });

  final int slotId;
  final int feedIndex;
  final PlayerSlotRole role;
}

class VideoPlayerPoolPlanner {
  const VideoPlayerPoolPlanner({this.maxPoolSize = 3});

  final int maxPoolSize;

  List<PoolSlotAssignment> computeWindow({
    required int activeIndex,
    required int itemCount,
  }) {
    if (itemCount <= 0 || activeIndex < 0 || activeIndex >= itemCount) {
      return const [];
    }

    final assignments = <PoolSlotAssignment>[];
    final candidates = <(int, PlayerSlotRole)>[
      if (activeIndex - 1 >= 0) (activeIndex - 1, PlayerSlotRole.previous),
      (activeIndex, PlayerSlotRole.active),
      if (activeIndex + 1 < itemCount) (activeIndex + 1, PlayerSlotRole.next),
    ];

    for (final (index, role) in candidates) {
      assignments.add(
        PoolSlotAssignment(
          slotId: index % maxPoolSize,
          feedIndex: index,
          role: role,
        ),
      );
    }

    return assignments;
  }
}

class ManagedPlayerSlot {
  ManagedPlayerSlot({
    required this.slotId,
    required this.player,
    required this.controller,
  });

  final int slotId;
  final Player player;
  final VideoController controller;

  int? boundFeedIndex;
  String? boundUrl;
  final ValueNotifier<bool> firstFrameRendered = ValueNotifier<bool>(false);

  Future<void> dispose() async {
    firstFrameRendered.dispose();
    await player.dispose();
  }
}

/// Manages strictly 3 recycled `media_kit` player instances paired with [LocalHlsCacheProxy],
/// 150ms rapid-swipe debouncing, instant mute/pause on off-screen transitions, and
/// lifecycle/memory-pressure eviction.
class VideoPlayerPoolManager extends ChangeNotifier with WidgetsBindingObserver {
  VideoPlayerPoolManager({
    this.planner = const VideoPlayerPoolPlanner(maxPoolSize: 3),
    this.enableNativePlayback = true,
    this.swipeDebounceDuration = const Duration(milliseconds: 150),
  }) {
    if (enableNativePlayback) {
      WidgetsBinding.instance.addObserver(this);
    }
  }

  final VideoPlayerPoolPlanner planner;
  final bool enableNativePlayback;
  final Duration swipeDebounceDuration;
  final PlaybackPerformanceMonitor performanceMonitor =
      PlaybackPerformanceMonitor();

  final Map<int, ManagedPlayerSlot> _slots = {};
  LocalHlsCacheProxy? _proxy;
  Timer? _debounceTimer;
  DateTime? _lastSwipeStartedAt;
  int _activeIndex = 0;
  bool _isPausedByUser = false;
  double _playbackRate = 1.0;
  bool _initialized = false;
  bool _disposed = false;

  int get activeIndex => _activeIndex;
  bool get isPausedByUser => _isPausedByUser;
  double get playbackRate => _playbackRate;
  int get allocatedPlayerCount => _slots.length;
  int get cachedMediaBytes => _proxy?.cachedBytes ?? 0;

  void setNetworkQuality(NetworkQualityTier tier) {
    performanceMonitor.setNetworkTier(tier);
    if (!performanceMonitor.prefetchPolicy.prefetchEnabled) {
      _proxy?.cancelPrefetch();
    }
    notifyListeners();
  }

  Future<void> clearVideoCache() async {
    _proxy?.cancelPrefetch();
    await _proxy?.clearCache();
    notifyListeners();
  }

  Future<void> ensureInitialized() async {
    if (_initialized || !enableNativePlayback || _disposed) return;
    _initialized = true;

    final tempDir = await getTemporaryDirectory();
    final cacheDir = Directory(p.join(tempDir.path, 'neira_hls_cache'));
    _proxy = LocalHlsCacheProxy(cacheDir: cacheDir);
    await _proxy!.start();

    for (var slotId = 0; slotId < planner.maxPoolSize; slotId++) {
      final player = Player(
        configuration: const PlayerConfiguration(
          bufferSize: 16 * 1024 * 1024, // Tight 16MB decoder buffer for fast swipes
        ),
      );
      await player.setPlaylistMode(PlaylistMode.single);
      final controller = VideoController(player);
      final slot = ManagedPlayerSlot(
        slotId: slotId,
        player: player,
        controller: controller,
      );

      controller.rect.addListener(() {
        if (controller.rect.value != null && !slot.firstFrameRendered.value) {
          slot.firstFrameRendered.value = true;
          if (slot.boundFeedIndex == _activeIndex && _lastSwipeStartedAt != null) {
            final elapsedMs = DateTime.now()
                .difference(_lastSwipeStartedAt!)
                .inMicroseconds /
                1000.0;
            performanceMonitor.recordSwipeTtff(elapsedMs);
            _lastSwipeStartedAt = null;
          }
        }
      });

      _slots[slotId] = slot;
    }
    notifyListeners();
  }

  ManagedPlayerSlot? slotForIndex(int feedIndex) {
    for (final slot in _slots.values) {
      if (slot.boundFeedIndex == feedIndex) return slot;
    }
    return null;
  }

  /// Called immediately when the vertical `PageView` changes active index.
  void onPageChanged({
    required int index,
    required List<String?> hlsUrls,
  }) {
    _activeIndex = index;
    _lastSwipeStartedAt = DateTime.now();
    _isPausedByUser = false;
    _playbackRate = 1.0;

    // Immediately mute and pause every non-active slot to guarantee zero audio ghosting
    for (final slot in _slots.values) {
      if (slot.boundFeedIndex != index) {
        unawaited(slot.player.setVolume(0));
        unawaited(slot.player.pause());
      }
    }

    _debounceTimer?.cancel();
    _debounceTimer = Timer(swipeDebounceDuration, () {
      unawaited(_reconcilePool(index: index, hlsUrls: hlsUrls));
    });
    notifyListeners();
  }

  Future<void> _reconcilePool({
    required int index,
    required List<String?> hlsUrls,
  }) async {
    if (_disposed || !enableNativePlayback) return;
    await ensureInitialized();
    if (_disposed) return;

    final window = planner.computeWindow(activeIndex: index, itemCount: hlsUrls.length);
    for (final assignment in window) {
      final slot = _slots[assignment.slotId];
      if (slot == null) continue;

      final rawUrl = hlsUrls[assignment.feedIndex];
      if (rawUrl == null || rawUrl.isEmpty) continue;

      final proxied = _proxy?.rewriteUrl(Uri.parse(rawUrl)).toString() ?? rawUrl;
      final isActive = assignment.role == PlayerSlotRole.active;

      if (slot.boundFeedIndex != assignment.feedIndex || slot.boundUrl != proxied) {
        slot.boundFeedIndex = assignment.feedIndex;
        slot.boundUrl = proxied;
        slot.firstFrameRendered.value = false;
        await slot.player.setVolume(isActive ? 100 : 0);
        await slot.player.setRate(1.0);
        await slot.player.open(Media(proxied), play: isActive && !_isPausedByUser);
      } else if (isActive) {
        await slot.player.setVolume(100);
        await slot.player.setRate(_playbackRate);
        if (!_isPausedByUser) {
          await slot.player.play();
        }
      } else {
        await slot.player.setVolume(0);
        await slot.player.pause();
      }
    }

    // Proactively prefetch N+1 manifest + init.mp4 + CMAF segments when network policy allows
    final policy = performanceMonitor.prefetchPolicy;
    if (policy.prefetchEnabled && index + 1 < hlsUrls.length) {
      final nextRaw = hlsUrls[index + 1];
      if (nextRaw != null && nextRaw.isNotEmpty) {
        unawaited(
          _proxy?.prefetchNextVideo(
            Uri.parse(nextRaw),
            maxSegments: policy.prefetchSegmentCount,
          ),
        );
      }
    }

    notifyListeners();
  }

  Future<void> togglePlayPause() async {
    _isPausedByUser = !_isPausedByUser;
    final activeSlot = slotForIndex(_activeIndex);
    if (activeSlot != null) {
      if (_isPausedByUser) {
        await activeSlot.player.pause();
      } else {
        await activeSlot.player.play();
      }
    }
    notifyListeners();
  }

  Future<void> setPlaybackRate(double rate) async {
    _playbackRate = rate;
    final activeSlot = slotForIndex(_activeIndex);
    if (activeSlot != null) {
      await activeSlot.player.setRate(rate);
    }
    notifyListeners();
  }

  Future<void> pauseAll() async {
    for (final slot in _slots.values) {
      await slot.player.setVolume(0);
      await slot.player.pause();
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.inactive) {
      unawaited(pauseAll());
    } else if (state == AppLifecycleState.resumed && !_isPausedByUser) {
      final activeSlot = slotForIndex(_activeIndex);
      if (activeSlot != null) {
        unawaited(activeSlot.player.setVolume(100));
        unawaited(activeSlot.player.play());
      }
    }
  }

  @override
  void didHaveMemoryPressure() {
    performanceMonitor.recordMemoryEviction();
    _proxy?.cancelPrefetch();
    PaintingBinding.instance.imageCache.clear();
    for (final slot in _slots.values) {
      if (slot.boundFeedIndex != _activeIndex) {
        slot.boundFeedIndex = null;
        slot.boundUrl = null;
        slot.firstFrameRendered.value = false;
        unawaited(slot.player.stop());
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _debounceTimer?.cancel();
    if (enableNativePlayback) {
      WidgetsBinding.instance.removeObserver(this);
    }
    for (final slot in _slots.values) {
      unawaited(slot.dispose());
    }
    _slots.clear();
    unawaited(_proxy?.stop());
    super.dispose();
  }
}

final videoPlayerPoolProvider = Provider<VideoPlayerPoolManager>((ref) {
  final manager = VideoPlayerPoolManager(
    enableNativePlayback: !kIsWeb && !Platform.environment.containsKey('FLUTTER_TEST'),
  );
  ref.onDispose(manager.dispose);
  return manager;
});
