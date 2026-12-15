import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../../creator_studio/presentation/studio_controller.dart';
import '../../feed/domain/video_feed_item.dart';
import '../data/places_repository.dart';
import '../domain/place_models.dart';

class PlaceDetailScreen extends ConsumerStatefulWidget {
  const PlaceDetailScreen({
    super.key,
    required this.slug,
    this.initialPlace,
  });

  final String slug;
  final PlaceItem? initialPlace;

  @override
  ConsumerState<PlaceDetailScreen> createState() => _PlaceDetailScreenState();
}

class _PlaceDetailScreenState extends ConsumerState<PlaceDetailScreen> {
  PlaceItem? _place;
  List<VideoFeedItem> _videos = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _place = widget.initialPlace;
    _loadPlace();
  }

  Future<void> _loadPlace() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = ref.read(placesRepositoryProvider);
      final results = await Future.wait([
        repo.fetchPlaceBySlug(widget.slug),
        repo.fetchPlaceVideos(widget.slug),
      ]);
      if (!mounted) return;
      setState(() {
        _place = results[0] as PlaceItem;
        _videos = results[1] as List<VideoFeedItem>;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (_place == null) {
          _error = 'Unable to load place details.';
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final place = _place;

    return Scaffold(
      appBar: AppBar(title: Text(place?.name ?? widget.slug)),
      body: _loading && place == null
          ? const Center(child: CircularProgressIndicator())
          : _error != null && place == null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: const TextStyle(color: Colors.white60)),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: _loadPlace,
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _loadPlace,
                  child: ListView(
                    padding: const EdgeInsets.all(20),
                    children: [
                      if (place != null)
                        Container(
                          padding: const EdgeInsets.all(20),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(18),
                            gradient: const LinearGradient(
                              colors: [
                                Color(0xFF0E3A43),
                                NeiraTheme.surfaceElevated,
                              ],
                            ),
                            border: Border.all(color: Colors.white12),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Chip(
                                    label: Text(
                                      place.category,
                                      style: const TextStyle(fontSize: 11),
                                    ),
                                    visualDensity: VisualDensity.compact,
                                  ),
                                  const SizedBox(width: 8),
                                  Text(
                                    '${place.latitude.toStringAsFixed(4)}, ${place.longitude.toStringAsFixed(4)}',
                                    style: const TextStyle(
                                      fontSize: 11.5,
                                      color: Colors.white54,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 10),
                              Text(
                                place.name,
                                style: const TextStyle(
                                  fontSize: 24,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              Text(
                                place.region,
                                style:
                                    const TextStyle(color: NeiraTheme.oceanTeal),
                              ),
                              if (place.description != null) ...[
                                const SizedBox(height: 12),
                                Text(
                                  place.description!,
                                  style: const TextStyle(height: 1.45),
                                ),
                              ],
                              const SizedBox(height: 16),
                              Row(
                                children: [
                                  Expanded(
                                    child: FilledButton.icon(
                                      onPressed: () {
                                        ref
                                            .read(studioControllerProvider
                                                .notifier)
                                            .selectPlace(
                                              placeId: place.id,
                                              placeName: place.name,
                                            );
                                        final encName =
                                            Uri.encodeComponent(place.name);
                                        context.go(
                                          '/create?placeId=${place.id}&placeName=$encName',
                                        );
                                      },
                                      icon: const Icon(Icons.videocam_rounded),
                                      label: const Text('Film Here'),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      const SizedBox(height: 20),
                      Text(
                        '${place?.videosCount ?? _videos.length} Videos from ${place?.name ?? widget.slug}',
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 12),
                      if (_loading)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 28),
                          child: Center(child: CircularProgressIndicator()),
                        )
                      else if (_videos.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 28),
                          child: Center(
                            child: Text(
                              'No published videos tagged at this landmark yet.',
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
                                          color: Colors.white70,
                                        ),
                                      ),
                                    Positioned(
                                      left: 6,
                                      right: 6,
                                      bottom: 6,
                                      child: Text(
                                        '@${v.authorUsername}',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          fontSize: 10.5,
                                          fontWeight: FontWeight.w600,
                                          shadows: [
                                            Shadow(
                                              blurRadius: 4,
                                              color: Colors.black,
                                            ),
                                          ],
                                        ),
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
