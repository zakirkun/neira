import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../data/places_repository.dart';
import '../domain/place_models.dart';

class CollectionDetailScreen extends ConsumerStatefulWidget {
  const CollectionDetailScreen({
    super.key,
    required this.slug,
    this.initialCollection,
  });

  final String slug;
  final CuratedCollectionItem? initialCollection;

  @override
  ConsumerState<CollectionDetailScreen> createState() =>
      _CollectionDetailScreenState();
}

class _CollectionDetailScreenState
    extends ConsumerState<CollectionDetailScreen> {
  CuratedCollectionDetail? _detail;
  bool _loading = true;
  String? _error;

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
      final fetched = await ref
          .read(placesRepositoryProvider)
          .fetchCollectionBySlug(widget.slug);
      if (!mounted) return;
      setState(() {
        _detail = fetched;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load this curated collection.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final col = _detail?.collection ?? widget.initialCollection;
    final videos = _detail?.videos ?? const [];

    return Scaffold(
      appBar: AppBar(title: Text(col?.title ?? 'Collection')),
      body: _loading && col == null
          ? const Center(child: CircularProgressIndicator())
          : _error != null && col == null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: const TextStyle(color: Colors.white60)),
                      const SizedBox(height: 12),
                      FilledButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      if (col != null)
                        Container(
                          padding: const EdgeInsets.all(18),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(16),
                            gradient: const LinearGradient(
                              colors: [
                                Color(0xFF0E4D55),
                                NeiraTheme.surfaceElevated,
                              ],
                            ),
                            border: Border.all(color: Colors.white12),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                col.regionTag?.toUpperCase() ?? 'CURATED TRAIL',
                                style: const TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.bold,
                                  color: NeiraTheme.spiceCoral,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                col.title,
                                style: const TextStyle(
                                  fontSize: 22,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              if (col.subtitle != null &&
                                  col.subtitle!.isNotEmpty) ...[
                                const SizedBox(height: 6),
                                Text(
                                  col.subtitle!,
                                  style: const TextStyle(
                                    color: Colors.white70,
                                    height: 1.4,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      const SizedBox(height: 20),
                      Text(
                        'Stories (${videos.length})',
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 10),
                      if (_loading)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 28),
                          child: Center(child: CircularProgressIndicator()),
                        )
                      else if (videos.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 28),
                          child: Center(
                            child: Text(
                              'No stories in this collection yet.',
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
                          itemCount: videos.length,
                          itemBuilder: (context, idx) {
                            final v = videos[idx];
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
