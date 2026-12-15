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
  int openGeneration = 0;
  final ValueNotifier<bool> firstFrameRendered = ValueNotifier<bool>(false);
  final ValueNotifier<String?> playbackError = ValueNotifier<String?>(null);

  StreamSubscription<Duration>? _positionSub;
  StreamSubscription<String>? _errorSub;

  void attachSubscriptions({
    required StreamSubscription<Duration> positionSub,
    required StreamSubscription<String> errorSub,
  }) {
    _positionSub = positionSub;
    _errorSub = errorSub;
  }

  Future<void> dispose() async {
    await _positionSub?.cancel();
    await _errorSub?.cancel();
    firstFrameRendered.dispose();
    playbackError.dispose();
    await player.dispose();
  }
}

/// Manages strictly 3 recycled `media_kit` player instances paired with [LocalHlsCacheProxy],
/// 150ms rapid-swipe debouncing, route-visibility pausing, instant mute/pause on off-screen
/// transitions, Data Saver HLS resolution capping, and lifecycle/memory-pressure eviction.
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
  Future<void>? _initFuture;
  List<String?> _lastHlsUrls = const [];
  int _activeIndex = 0;
  bool _isPausedByUser = false;
  bool _isFeedVisible = true;
  bool _dataSaverEnabled = false;
  double _playbackRate = 1.0;
  bool _initialized = false;
  bool _disposed = false;

  int get activeIndex => _activeIndex;
  bool get isPausedByUser => _isPausedByUser;
  bool get isFeedVisible => _isFeedVisible;
  bool get dataSaverEnabled => _dataSaverEnabled;
  double get playbackRate => _playbackRate;
  int get allocatedPlayerCount => _slots.length;
  int get cachedMediaBytes => _proxy?.cachedBytes ?? 0;

  void setNetworkQuality(NetworkQualityTier tier) {
    performanceMonitor.setNetworkTier(tier);
    _syncProxyResolutionCap();
    if (!performanceMonitor.prefetchPolicy.prefetchEnabled) {
      _proxy?.cancelPrefetch();
    }
    notifyListeners();
  }

  void setDataSaverEnabled(bool enabled) {
    if (_dataSaverEnabled == enabled) return;
    _dataSaverEnabled = enabled;
    _syncProxyResolutionCap();
    notifyListeners();
  }

  void _syncProxyResolutionCap() {
    final policyMax = performanceMonitor.prefetchPolicy.maxTargetHeightPx;
    final cap = _dataSaverEnabled ? (policyMax < 480 ? policyMax : 480) : policyMax;
    _proxy?.setMaxTargetHeightPx(cap);
  }

  /// Controls whether the feed surface is currently the visible foreground route/tab.
  /// Pauses all decoders immediately whenever the user switches tabs or pushes a child screen.
  void setFeedVisibility(bool visible) {
    if (_isFeedVisible == visible) return;
    _isFeedVisible = visible;
    if (!visible) {
      _debounceTimer?.cancel();
      _proxy?.cancelPrefetch();
      unawaited(pauseAll());
    } else if (!_isPausedByUser) {
      final activeSlot = slotForIndex(_activeIndex);
      if (activeSlot != null) {
        unawaited(activeSlot.player.setVolume(100));
        unawaited(activeSlot.player.setRate(_playbackRate));
        unawaited(activeSlot.player.play());
      } else if (_lastHlsUrls.isNotEmpty) {
        onPageChanged(index: _activeIndex, hlsUrls: _lastHlsUrls);
      }
    }
    notifyListeners();
  }

  Future<void> clearVideoCache() async {
    _proxy?.cancelPrefetch();
    await _proxy?.clearCache();
    notifyListeners();
  }

  /// Single-flight initialization so concurrent callers never create duplicate
  /// native `media_kit` players or bind multiple loopback HTTP servers.
  Future<void> ensureInitialized() {
    if (_initialized || !enableNativePlayback || _disposed) {
      return Future<void>.value();
    }
    return _initFuture ??= _doInitialize();
  }

  Future<void> _doInitialize() async {
    try {
      final tempDir = await getTemporaryDirectory();
      final cacheDir = Directory(p.join(tempDir.path, 'neira_hls_cache'));
      _proxy = LocalHlsCacheProxy(cacheDir: cacheDir);
      _syncProxyResolutionCap();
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
            _markFirstFrameReady(slot);
          }
        });

        final posSub = player.stream.position.listen((pos) {
          if (pos > Duration.zero && !slot.firstFrameRendered.value) {
            _markFirstFrameReady(slot);
          }
        });

        final errSub = player.stream.error.listen((message) {
          if (message.trim().isNotEmpty) {
            slot.playbackError.value = message;
          }
        });

        slot.attachSubscriptions(positionSub: posSub, errorSub: errSub);
        _slots[slotId] = slot;
      }

      _initialized = true;
      notifyListeners();
    } catch (_) {
      _initFuture = null;
      rethrow;
    }
  }

  void _markFirstFrameReady(ManagedPlayerSlot slot) {
    if (_disposed || slot.firstFrameRendered.value) return;
    slot.firstFrameRendered.value = true;
    if (slot.boundFeedIndex == _activeIndex && _lastSwipeStartedAt != null) {
      final elapsedMs =
          DateTime.now().difference(_lastSwipeStartedAt!).inMicroseconds /
              1000.0;
      performanceMonitor.recordSwipeTtff(elapsedMs);
      _lastSwipeStartedAt = null;
    }
  }

  ManagedPlayerSlot? slotForIndex(int feedIndex) {
    for (final slot in _slots.values) {
      if (slot.boundFeedIndex == feedIndex) return slot;
    }
    return null;
  }

  /// Called immediately when the vertical `PageView` changes active index or feed list reloads.
  void onPageChanged({
    required int index,
    required List<String?> hlsUrls,
    bool forceReset = false,
  }) {
    _activeIndex = index;
    _lastHlsUrls = List<String?>.from(hlsUrls);
    _lastSwipeStartedAt = DateTime.now();
    _isPausedByUser = false;
    _playbackRate = 1.0;

    if (forceReset) {
      for (final slot in _slots.values) {
        slot.boundFeedIndex = null;
        slot.boundUrl = null;
        slot.firstFrameRendered.value = false;
        slot.playbackError.value = null;
        unawaited(slot.player.setVolume(0));
        unawaited(slot.player.pause());
      }
    } else {
      // Immediately mute and pause every non-active slot to guarantee zero audio ghosting
      for (final slot in _slots.values) {
        if (slot.boundFeedIndex != index) {
          unawaited(slot.player.setVolume(0));
          unawaited(slot.player.pause());
        }
      }
    }

    _debounceTimer?.cancel();
    if (!_isFeedVisible || hlsUrls.isEmpty) {
      notifyListeners();
      return;
    }

    _debounceTimer = Timer(swipeDebounceDuration, () {
      unawaited(_reconcilePool(index: index, hlsUrls: hlsUrls));
    });
    notifyListeners();
  }

  Future<void> _reconcilePool({
    required int index,
    required List<String?> hlsUrls,
  }) async {
    if (_disposed || !enableNativePlayback || !_isFeedVisible) return;
    await ensureInitialized();
    if (_disposed || !_isFeedVisible) return;

    final window = planner.computeWindow(activeIndex: index, itemCount: hlsUrls.length);
    for (final assignment in window) {
      final slot = _slots[assignment.slotId];
      if (slot == null) continue;

      final rawUrl = hlsUrls[assignment.feedIndex];
      if (rawUrl == null || rawUrl.isEmpty) {
        slot.boundFeedIndex = assignment.feedIndex;
        slot.boundUrl = null;
        slot.firstFrameRendered.value = false;
        slot.playbackError.value = null;
        await slot.player.pause();
        continue;
      }

      final parsedUri = Uri.tryParse(rawUrl);
      final proxied = (parsedUri != null &&
              _proxy != null &&
              _proxy!.isOriginAllowed(parsedUri))
          ? _proxy!.rewriteUrl(parsedUri).toString()
          : rawUrl;
      final isActive = assignment.role == PlayerSlotRole.active;

      if (slot.boundFeedIndex != assignment.feedIndex || slot.boundUrl != proxied) {
        slot.boundFeedIndex = assignment.feedIndex;
        slot.boundUrl = proxied;
        slot.openGeneration += 1;
        final gen = slot.openGeneration;
        slot.firstFrameRendered.value = false;
        slot.playbackError.value = null;

        await slot.player.setVolume(isActive ? 100 : 0);
        await slot.player.setRate(1.0);
        await slot.player.open(
          Media(proxied),
          play: isActive && !_isPausedByUser && _isFeedVisible,
        );

        // Recycled slots often keep the same non-null VideoController.rect value
        // (same 9:16 dimensions), so await waitUntilFirstFrameRendered per open().
        unawaited(
          slot.controller.waitUntilFirstFrameRendered.then((_) {
            if (!_disposed && slot.openGeneration == gen) {
              _markFirstFrameReady(slot);
            }
          }).catchError((_) {}),
        );
      } else if (isActive) {
        await slot.player.setVolume(100);
        await slot.player.setRate(_playbackRate);
        if (!_isPausedByUser && _isFeedVisible) {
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
        final nextUri = Uri.tryParse(nextRaw);
        if (nextUri != null && (_proxy?.isOriginAllowed(nextUri) ?? false)) {
          unawaited(
            _proxy?.prefetchNextVideo(
              nextUri,
              maxSegments: policy.prefetchSegmentCount,
            ),
          );
        }
      }
    }

    notifyListeners();
  }

  Future<void> retryActive() async {
    final slot = slotForIndex(_activeIndex);
    final url = slot?.boundUrl;
    if (slot == null || url == null || url.isEmpty) return;
    slot.playbackError.value = null;
    slot.firstFrameRendered.value = false;
    slot.openGeneration += 1;
    final gen = slot.openGeneration;
    await slot.player.setVolume(100);
    await slot.player.open(Media(url), play: !_isPausedByUser && _isFeedVisible);
    unawaited(
      slot.controller.waitUntilFirstFrameRendered.then((_) {
        if (!_disposed && slot.openGeneration == gen) {
          _markFirstFrameReady(slot);
        }
      }).catchError((_) {}),
    );
  }

  Future<void> seekActive(Duration position) async {
    final slot = slotForIndex(_activeIndex);
    if (slot == null) return;
    await slot.player.seek(position);
  }

  Future<void> togglePlayPause() async {
    _isPausedByUser = !_isPausedByUser;
    final activeSlot = slotForIndex(_activeIndex);
    if (activeSlot != null) {
      if (_isPausedByUser) {
        await activeSlot.player.pause();
      } else {
        await activeSlot.player.setVolume(100);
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
    } else if (state == AppLifecycleState.resumed &&
        _isFeedVisible &&
        !_isPausedByUser) {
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
