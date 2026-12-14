import 'dart:convert';
import 'dart:typed_data';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:media_kit_video/media_kit_video.dart';
import 'package:thumbhash/thumbhash.dart' as th;

import '../../../../core/media/video_player_pool_manager.dart';
import '../../../../core/theme/neira_theme.dart';
import '../../domain/video_feed_item.dart';

/// 4-Layer Zero-Black-Frame Vertical Video Tile:
///  Layer 0: Instant 0ms ThumbHash decoded placeholder (or Banda Neira oceanic gradient)
///  Layer 1: Cached WebP poster first-frame image
///  Layer 2: Hardware-accelerated `media_kit` Video surface with 120ms first-frame crossfade
///  Layer 3: Gesture surface (Tap pause, Double-tap heart burst, Long-press 2x speed) + Action Rail + Metadata
class FeedVideoTile extends StatefulWidget {
  const FeedVideoTile({
    super.key,
    required this.item,
    required this.slot,
    required this.isPaused,
    required this.playbackRate,
    required this.onTapPlayPause,
    required this.onDoubleTapLike,
    required this.onToggleLike,
    required this.onToggleBookmark,
    required this.onOpenComments,
    required this.onOpenSound,
    required this.onSpeedBoostStart,
    required this.onSpeedBoostEnd,
  });

  final VideoFeedItem item;
  final ManagedPlayerSlot? slot;
  final bool isPaused;
  final double playbackRate;
  final VoidCallback onTapPlayPause;
  final VoidCallback onDoubleTapLike;
  final VoidCallback onToggleLike;
  final VoidCallback onToggleBookmark;
  final VoidCallback onOpenComments;
  final VoidCallback onOpenSound;
  final VoidCallback onSpeedBoostStart;
  final VoidCallback onSpeedBoostEnd;

  @override
  State<FeedVideoTile> createState() => _FeedVideoTileState();
}

class _FeedVideoTileState extends State<FeedVideoTile> with SingleTickerProviderStateMixin {
  Offset? _heartTapPosition;
  late final AnimationController _heartAnimController;
  Uint8List? _decodedThumbHashBmp;

  @override
  void initState() {
    super.initState();
    _heartAnimController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 520),
    );
    _decodeThumbHash();
  }

  @override
  void didUpdateWidget(covariant FeedVideoTile oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.item.thumbhash != widget.item.thumbhash) {
      _decodeThumbHash();
    }
  }

  void _decodeThumbHash() {
    final raw = widget.item.thumbhash;
    if (raw == null || raw.isEmpty) {
      _decodedThumbHashBmp = null;
      return;
    }
    try {
      final hashBytes = Uint8List.fromList(base64Decode(raw));
      final rgba = th.thumbHashToRGBA(hashBytes);
      _decodedThumbHashBmp = th.rgbaToBmp(rgba);
    } catch (_) {
      _decodedThumbHashBmp = null;
    }
  }

  @override
  void dispose() {
    _heartAnimController.dispose();
    super.dispose();
  }

  void _handleDoubleTapDown(TapDownDetails details) {
    _heartTapPosition = details.localPosition;
  }

  void _handleDoubleTap() {
    widget.onDoubleTapLike();
    _heartAnimController.forward(from: 0);
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final slot = widget.slot;

    return Stack(
      fit: StackFit.expand,
      children: [
        // Video Surface + Full-Screen Playback Gesture Layer (behind Action Rail for 0ms rail tap response)
        Positioned.fill(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTapPlayPause,
            onDoubleTapDown: _handleDoubleTapDown,
            onDoubleTap: _handleDoubleTap,
            onLongPressStart: (_) => widget.onSpeedBoostStart(),
            onLongPressEnd: (_) => widget.onSpeedBoostEnd(),
            child: Stack(
              fit: StackFit.expand,
              children: [
                // Layer 0: 0ms ThumbHash or Banda Neira oceanic gradient fallback
                if (_decodedThumbHashBmp != null)
                  Image.memory(
                    _decodedThumbHashBmp!,
                    fit: BoxFit.cover,
                    gaplessPlayback: true,
                  )
                else
                  const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          Color(0xFF0E2A38),
                          NeiraTheme.obsidian,
                          Color(0xFF1A1412),
                        ],
                      ),
                    ),
                  ),

                // Layer 1: Cached WebP poster frame
                if (item.posterUrl != null && item.posterUrl!.isNotEmpty)
                  CachedNetworkImage(
                    imageUrl: item.posterUrl!,
                    fit: BoxFit.cover,
                    fadeInDuration: const Duration(milliseconds: 90),
                    errorWidget: (_, _, _) => const SizedBox.shrink(),
                  ),

                // Layer 2: Hardware-accelerated media_kit Video with 120ms crossfade
                if (slot != null)
                  ValueListenableBuilder<bool>(
                    valueListenable: slot.firstFrameRendered,
                    builder: (context, ready, child) {
                      return AnimatedOpacity(
                        opacity: ready ? 1.0 : 0.0,
                        duration: const Duration(milliseconds: 120),
                        child: child,
                      );
                    },
                    child: Video(
                      controller: slot.controller,
                      controls: NoVideoControls,
                      fit: BoxFit.cover,
                    ),
                  ),

                // Subtle bottom readability vignette
                const IgnorePointer(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        stops: [0.0, 0.55, 1.0],
                        colors: [
                          Color(0x55000000),
                          Colors.transparent,
                          Color(0xCC000000),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),

          // Center Pause Icon Indicator
          if (widget.isPaused)
            const Center(
              child: Icon(
                Icons.play_arrow_rounded,
                size: 76,
                color: Color(0xCCFFFFFF),
              ),
            ),

          // 2x Speed Pill on Long-Press
          if (widget.playbackRate > 1.05)
            Positioned(
              top: 96,
              left: 0,
              right: 0,
              child: Center(
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  decoration: BoxDecoration(
                    color: Colors.black54,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    '${widget.playbackRate.toStringAsFixed(1)}x Speed',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
            ),

          // Double-tap Heart Burst Animation
          if (_heartTapPosition != null)
            AnimatedBuilder(
              animation: _heartAnimController,
              builder: (context, _) {
                final t = _heartAnimController.value;
                if (t == 0 || t == 1) return const SizedBox.shrink();
                final scale = 0.6 + (t < 0.4 ? t * 2.0 : 0.8 + (t - 0.4) * 0.4);
                final opacity = t < 0.6 ? 1.0 : (1.0 - (t - 0.6) / 0.4).clamp(0.0, 1.0);
                return Positioned(
                  left: _heartTapPosition!.dx - 44,
                  top: _heartTapPosition!.dy - 44,
                  child: IgnorePointer(
                    child: Opacity(
                      opacity: opacity,
                      child: Transform.scale(
                        scale: scale,
                        child: const Icon(
                          Icons.favorite_rounded,
                          size: 88,
                          color: NeiraTheme.spiceCoral,
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),

          // Right-hand Vertical Action Rail
          Positioned(
            right: 12,
            bottom: 36,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                CircleAvatar(
                  radius: 22,
                  backgroundColor: NeiraTheme.oceanTeal,
                  child: Text(
                    item.authorDisplayName.isNotEmpty
                        ? item.authorDisplayName[0].toUpperCase()
                        : 'N',
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF042F2E),
                    ),
                  ),
                ),
                const SizedBox(height: 18),
                _ActionRailButton(
                  icon: item.hasLiked ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                  color: item.hasLiked ? NeiraTheme.spiceCoral : Colors.white,
                  label: _formatCount(item.likesCount),
                  onTap: widget.onToggleLike,
                ),
                const SizedBox(height: 16),
                _ActionRailButton(
                  icon: Icons.mode_comment_outlined,
                  label: _formatCount(item.commentsCount),
                  onTap: widget.onOpenComments,
                ),
                const SizedBox(height: 16),
                _ActionRailButton(
                  icon: item.hasBookmarked
                      ? Icons.bookmark_rounded
                      : Icons.bookmark_border_rounded,
                  color: item.hasBookmarked ? NeiraTheme.oceanTeal : Colors.white,
                  label: _formatCount(item.bookmarksCount),
                  onTap: widget.onToggleBookmark,
                ),
                const SizedBox(height: 16),
                _ActionRailButton(
                  icon: Icons.share_outlined,
                  label: _formatCount(item.sharesCount),
                  onTap: () {},
                ),
              ],
            ),
          ),

          // Bottom Creator, Place Pill, Caption & Sound Overlay
          Positioned(
            left: 14,
            right: 82,
            bottom: 24,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (item.placeName != null) ...[
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: Colors.black45,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: NeiraTheme.oceanTeal.withValues(alpha: 0.45)),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.place_rounded, size: 14, color: NeiraTheme.oceanTeal),
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            item.placeRegion != null
                                ? '${item.placeName} · ${item.placeRegion}'
                                : item.placeName!,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
                Row(
                  children: [
                    Text(
                      '@${item.authorUsername}',
                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                    ),
                    if (item.authorVerified) ...[
                      const SizedBox(width: 4),
                      const Icon(Icons.verified_rounded, size: 15, color: NeiraTheme.oceanTeal),
                    ],
                  ],
                ),
                if (item.caption != null && item.caption!.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(
                    item.caption!,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 13.5, height: 1.3),
                  ),
                ],
                if (item.soundTitle != null) ...[
                  const SizedBox(height: 8),
                  GestureDetector(
                    onTap: widget.onOpenSound,
                    child: Row(
                      children: [
                        const Icon(Icons.music_note_rounded, size: 14, color: Colors.white70),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            item.soundTitle!,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 12, color: Colors.white70),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),

          // Isolated Mini Progress Bar (rebuilds only itself on position ticks)
          if (slot != null)
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: _IsolatedProgressScrubber(slot: slot),
            ),
        ],
    );
  }

  String _formatCount(int n) {
    if (n >= 1000000) return '${(n / 1000000).toStringAsFixed(1)}M';
    if (n >= 1000) return '${(n / 1000).toStringAsFixed(1)}K';
    return '$n';
  }
}

class _ActionRailButton extends StatelessWidget {
  const _ActionRailButton({
    required this.icon,
    required this.label,
    required this.onTap,
    this.color = Colors.white,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 30, color: color),
          const SizedBox(height: 3),
          Text(
            label,
            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
          ),
        ],
      ),
    );
  }
}

class _IsolatedProgressScrubber extends StatelessWidget {
  const _IsolatedProgressScrubber({required this.slot});

  final ManagedPlayerSlot slot;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<Duration>(
      stream: slot.player.stream.position,
      builder: (context, snapshot) {
        final pos = snapshot.data ?? Duration.zero;
        final total = slot.player.state.duration;
        final ratio = total.inMilliseconds > 0
            ? (pos.inMilliseconds / total.inMilliseconds).clamp(0.0, 1.0)
            : 0.0;
        return LinearProgressIndicator(
          value: ratio,
          minHeight: 2.5,
          backgroundColor: Colors.white24,
          valueColor: const AlwaysStoppedAnimation<Color>(NeiraTheme.oceanTeal),
        );
      },
    );
  }
}
