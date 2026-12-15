import 'dart:async';
import 'dart:io';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:media_kit/media_kit.dart';

import '../../../core/theme/neira_theme.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../creator_studio/presentation/studio_controller.dart';
import '../../feed/domain/video_feed_item.dart';
import '../data/sounds_repository.dart';

class SoundDetailScreen extends ConsumerStatefulWidget {
  const SoundDetailScreen({
    super.key,
    required this.soundId,
    required this.title,
    this.artistName = 'Neira Creator',
  });

  final String soundId;
  final String title;
  final String artistName;

  @override
  ConsumerState<SoundDetailScreen> createState() => _SoundDetailScreenState();
}

class _SoundDetailScreenState extends ConsumerState<SoundDetailScreen> {
  SoundItem? _sound;
  List<VideoFeedItem> _videos = const [];
  bool _loading = true;
  String? _error;
  bool _isSaved = false;
  bool _isPlayingPreview = false;

  Player? _audioPlayer;
  StreamSubscription<bool>? _playingSub;

  static const _fallbackWaveform = [
    0.25, 0.55, 0.80, 0.60, 0.95, 0.72, 0.40, 0.88,
    0.65, 0.50, 0.92, 0.76, 0.45, 0.68, 0.85, 0.38,
    0.58, 0.79, 0.62, 0.30,
  ];

  bool get _canUseNativeAudio =>
      !kIsWeb && !Platform.environment.containsKey('FLUTTER_TEST');

  @override
  void initState() {
    super.initState();
    _loadSound();
  }

  @override
  void dispose() {
    _playingSub?.cancel();
    unawaited(_audioPlayer?.dispose());
    super.dispose();
  }

  Future<void> _loadSound() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = ref.read(soundsRepositoryProvider);
      final results = await Future.wait([
        repo.getSoundById(widget.soundId),
        repo.getSoundVideos(widget.soundId),
      ]);
      if (!mounted) return;
      final sound = results[0] as SoundItem;
      final videos = results[1] as List<VideoFeedItem>;
      setState(() {
        _sound = sound;
        _videos = videos;
        _isSaved = sound.isSaved;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load sound details.';
      });
    }
  }

  Future<void> _togglePreviewPlayback() async {
    final sound = _sound;
    if (sound == null) return;
    if (sound.isMuted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('This audio track has been muted due to copyright.'),
        ),
      );
      return;
    }

    final url = sound.audioUrl;
    if (url == null || url.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Audio preview stream unavailable.')),
      );
      return;
    }

    if (!_canUseNativeAudio) {
      setState(() => _isPlayingPreview = !_isPlayingPreview);
      return;
    }

    if (_audioPlayer == null) {
      _audioPlayer = Player();
      await _audioPlayer!.setPlaylistMode(PlaylistMode.single);
      _playingSub = _audioPlayer!.stream.playing.listen((playing) {
        if (mounted) setState(() => _isPlayingPreview = playing);
      });
      await _audioPlayer!.open(Media(url), play: true);
    } else if (_isPlayingPreview) {
      await _audioPlayer!.pause();
    } else {
      await _audioPlayer!.play();
    }
  }

  Future<void> _toggleSave() async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Sign in to save favorite sounds.')),
      );
      return;
    }
    final nextSaved = !_isSaved;
    setState(() => _isSaved = nextSaved);
    try {
      await ref
          .read(soundsRepositoryProvider)
          .setSaved(widget.soundId, save: nextSaved);
    } catch (_) {
      if (mounted) {
        setState(() => _isSaved = !nextSaved);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Failed to update saved sounds.')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final sound = _sound;
    final title = sound?.title ?? widget.title;
    final artist = sound?.authorUsername != null
        ? '@${sound!.authorUsername}'
        : widget.artistName;
    final waveform =
        (sound != null && sound.waveformPeaks.isNotEmpty)
            ? sound.waveformPeaks
            : _fallbackWaveform;

    return Scaffold(
      appBar: AppBar(title: const Text('Sound')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null && sound == null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: const TextStyle(color: Colors.white60)),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: _loadSound,
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _loadSound,
                  child: ListView(
                    padding: const EdgeInsets.all(20),
                    children: [
                      Row(
                        children: [
                          GestureDetector(
                            onTap: _togglePreviewPlayback,
                            child: Container(
                              width: 80,
                              height: 80,
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(14),
                                gradient: const LinearGradient(
                                  colors: [
                                    NeiraTheme.oceanTeal,
                                    NeiraTheme.spiceCoral,
                                  ],
                                ),
                                image: sound?.coverUrl != null
                                    ? DecorationImage(
                                        image: CachedNetworkImageProvider(
                                          sound!.coverUrl!,
                                        ),
                                        fit: BoxFit.cover,
                                      )
                                    : null,
                              ),
                              child: Container(
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(14),
                                  color: Colors.black38,
                                ),
                                child: Icon(
                                  (sound?.isMuted ?? false)
                                      ? Icons.volume_off_rounded
                                      : (_isPlayingPreview
                                          ? Icons.pause_rounded
                                          : Icons.play_arrow_rounded),
                                  size: 38,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 16),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  title,
                                  style: const TextStyle(
                                    fontSize: 18,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '$artist · ${sound?.usageCount ?? _videos.length} videos',
                                  style: const TextStyle(color: Colors.white60),
                                ),
                                const SizedBox(height: 8),
                                OutlinedButton.icon(
                                  onPressed: _toggleSave,
                                  icon: Icon(
                                    _isSaved
                                        ? Icons.bookmark_rounded
                                        : Icons.bookmark_border_rounded,
                                    size: 16,
                                  ),
                                  label: Text(
                                    _isSaved
                                        ? 'Saved to Sounds'
                                        : 'Add to Favorites',
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      if (sound?.isMuted ?? false) ...[
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: Colors.orange.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Text(
                            'Audio removed due to copyright moderation.',
                            style: TextStyle(color: Colors.orangeAccent, fontSize: 12),
                          ),
                        ),
                      ],
                      const SizedBox(height: 20),
                      // Waveform peak visualization
                      SizedBox(
                        height: 44,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: waveform.take(28).map((peak) {
                            return Container(
                              width: 5,
                              height: (peak * 40).clamp(6, 40),
                              decoration: BoxDecoration(
                                color: _isPlayingPreview
                                    ? NeiraTheme.oceanTeal
                                    : Colors.white30,
                                borderRadius: BorderRadius.circular(4),
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                      const SizedBox(height: 20),
                      FilledButton.icon(
                        onPressed: (sound?.isMuted ?? false)
                            ? null
                            : () {
                                ref
                                    .read(studioControllerProvider.notifier)
                                    .selectSound(
                                      soundId: widget.soundId,
                                      title: title,
                                    );
                                final enc = Uri.encodeComponent(title);
                                context.go(
                                  '/create?soundId=${widget.soundId}&soundTitle=$enc',
                                );
                              },
                        icon: const Icon(Icons.videocam_rounded),
                        label: const Text('Use This Sound'),
                      ),
                      const SizedBox(height: 24),
                      Text(
                        'Videos using this sound (${_videos.length})',
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 12),
                      if (_videos.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 28),
                          child: Center(
                            child: Text(
                              'No published videos use this sound yet.',
                              style: TextStyle(color: Colors.white54),
                            ),
                          ),
                        )
                      else
                        GridView.builder(
                          shrinkWrap: true,
                          physics: const NeverScrollableScrollPhysics(),
                          gridDelegate:
                              const SliverGridDelegateWithFixedCrossAxisCount(
                            crossAxisCount: 3,
                            crossAxisSpacing: 6,
                            mainAxisSpacing: 6,
                            childAspectRatio: 9 / 16,
                          ),
                          itemCount: _videos.length,
                          itemBuilder: (context, idx) {
                            final v = _videos[idx];
                            return GestureDetector(
                              onTap: () => context.push('/v/${v.id}'),
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(10),
                                child: Stack(
                                  fit: StackFit.expand,
                                  children: [
                                    if (v.posterUrl != null)
                                      CachedNetworkImage(
                                        imageUrl: v.posterUrl!,
                                        fit: BoxFit.cover,
                                        errorWidget: (_, _, _) => Container(
                                          color: NeiraTheme.surfaceElevated,
                                        ),
                                      )
                                    else
                                      Container(
                                        color: NeiraTheme.surfaceElevated,
                                        child: const Icon(
                                          Icons.play_arrow_rounded,
                                          color: Colors.white54,
                                        ),
                                      ),
                                    Positioned(
                                      left: 6,
                                      bottom: 6,
                                      child: Row(
                                        children: [
                                          const Icon(
                                            Icons.play_arrow_rounded,
                                            size: 14,
                                            color: Colors.white,
                                          ),
                                          Text(
                                            '${v.viewsCount}',
                                            style: const TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                    ],
                  ),
                ),
    );
  }
}
