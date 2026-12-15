import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../../creator_studio/presentation/studio_controller.dart';
import '../../feed/domain/video_feed_item.dart';
import '../data/discovery_repository.dart';

class HashtagScreen extends ConsumerStatefulWidget {
  const HashtagScreen({super.key, required this.tag});

  final String tag;

  @override
  ConsumerState<HashtagScreen> createState() => _HashtagScreenState();
}

class _HashtagScreenState extends ConsumerState<HashtagScreen> {
  List<VideoFeedItem> _videos = const [];
  bool _loading = true;
  String? _error;

  String get _cleanTag => widget.tag.replaceFirst('#', '').trim();

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await ref
          .read(discoveryRepositoryProvider)
          .fetchHashtagVideos(_cleanTag);
      if (!mounted) return;
      setState(() {
        _videos = list;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load #$_cleanTag videos.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('#$_cleanTag')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: const TextStyle(color: Colors.white60)),
                      const SizedBox(height: 10),
                      FilledButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 64,
                            height: 64,
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(14),
                              color: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
                            ),
                            child: const Center(
                              child: Text(
                                '#',
                                style: TextStyle(
                                  fontSize: 32,
                                  fontWeight: FontWeight.bold,
                                  color: NeiraTheme.oceanTeal,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '#$_cleanTag',
                                  style: const TextStyle(
                                    fontSize: 20,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '${_videos.length} stories',
                                  style: const TextStyle(color: Colors.white60),
                                ),
                              ],
                            ),
                          ),
                          FilledButton.icon(
                            onPressed: () {
                              ref
                                  .read(studioControllerProvider.notifier)
                                  .setCaption('#$_cleanTag ');
                              context.go('/create');
                            },
                            icon: const Icon(Icons.videocam_rounded, size: 18),
                            label: const Text('Join'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 20),
                      if (_videos.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 36),
                          child: Center(
                            child: Text(
                              'No published stories under this hashtag yet.',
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
                                child: v.posterUrl != null
                                    ? CachedNetworkImage(
                                        imageUrl: v.posterUrl!,
                                        fit: BoxFit.cover,
                                        errorWidget: (_, _, _) => Container(
                                          color: NeiraTheme.surfaceElevated,
                                        ),
                                      )
                                    : Container(
                                        color: NeiraTheme.surfaceElevated,
                                        child: const Icon(
                                          Icons.play_arrow_rounded,
                                          color: Colors.white54,
                                        ),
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
