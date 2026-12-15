import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../data/places_repository.dart';
import '../domain/place_models.dart';

class PlacesScreen extends ConsumerStatefulWidget {
  const PlacesScreen({super.key});

  @override
  ConsumerState<PlacesScreen> createState() => _PlacesScreenState();
}

class _PlacesScreenState extends ConsumerState<PlacesScreen> {
  List<PlaceItem> _places = const [];
  List<CuratedCollectionItem> _collections = const [];
  bool _nearbyOnly = false;
  bool _loading = true;
  String? _error;

  double _lat = -4.5246;
  double _lng = 129.8960;
  double _radiusKm = 80;

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = ref.read(placesRepositoryProvider);
      final results = await Future.wait([
        _nearbyOnly
            ? repo.fetchNearbyPlaces(
                lat: _lat,
                lng: _lng,
                radiusKm: _radiusKm,
              )
            : repo.fetchFeaturedPlaces(),
        repo.fetchCuratedCollections(),
      ]);
      if (!mounted) return;
      setState(() {
        _places = results[0] as List<PlaceItem>;
        _collections = results[1] as List<CuratedCollectionItem>;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load Banda Neira places right now.';
      });
    }
  }

  Future<void> _editNearbyCoordinates() async {
    final latCtrl = TextEditingController(text: _lat.toStringAsFixed(4));
    final lngCtrl = TextEditingController(text: _lng.toStringAsFixed(4));
    final radCtrl = TextEditingController(text: _radiusKm.toStringAsFixed(0));

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Nearby Search Coordinates'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: latCtrl,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
                signed: true,
              ),
              decoration: const InputDecoration(
                labelText: 'Latitude',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: lngCtrl,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
                signed: true,
              ),
              decoration: const InputDecoration(
                labelText: 'Longitude',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: radCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Radius (km)',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Apply'),
          ),
        ],
      ),
    );

    final nextLat = double.tryParse(latCtrl.text.trim());
    final nextLng = double.tryParse(lngCtrl.text.trim());
    final nextRad = double.tryParse(radCtrl.text.trim());
    latCtrl.dispose();
    lngCtrl.dispose();
    radCtrl.dispose();

    if (ok == true && mounted) {
      setState(() {
        if (nextLat != null && nextLat >= -90 && nextLat <= 90) _lat = nextLat;
        if (nextLng != null && nextLng >= -180 && nextLng <= 180) {
          _lng = nextLng;
        }
        if (nextRad != null && nextRad > 0 && nextRad <= 500) {
          _radiusKm = nextRad;
        }
        _nearbyOnly = true;
      });
      await _loadData();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Banda Neira Places'),
        actions: [
          IconButton(
            tooltip: 'Search',
            icon: const Icon(Icons.search_rounded),
            onPressed: () => context.push('/search'),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadData,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Archipelago Hero Card
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(18),
                gradient: const LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [
                    Color(0xFF0E4D55),
                    NeiraTheme.surfaceElevated,
                    Color(0xFF3A1F18),
                  ],
                ),
                border: Border.all(
                  color: NeiraTheme.oceanTeal.withValues(alpha: 0.35),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      Icon(
                        Icons.explore_rounded,
                        color: NeiraTheme.oceanTeal,
                        size: 18,
                      ),
                      SizedBox(width: 6),
                      Text(
                        'NEIRA TRAILS · ARCHIPELAGO DISCOVERY',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.8,
                          color: NeiraTheme.oceanTeal,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Explore Banda Neira & Island Stories',
                    style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Watch geo-tagged short videos from heritage forts, volcanic reefs, and local spice trails.',
                    style: TextStyle(fontSize: 13, color: Colors.white70),
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      FilterChip(
                        avatar: const Icon(Icons.my_location_rounded, size: 16),
                        label: Text(
                          _nearbyOnly
                              ? 'Nearby (${_radiusKm.round()}km)'
                              : 'Near You',
                        ),
                        selected: _nearbyOnly,
                        onSelected: (selected) {
                          setState(() => _nearbyOnly = selected);
                          _loadData();
                        },
                      ),
                      ActionChip(
                        avatar: const Icon(Icons.tune_rounded, size: 16),
                        label: const Text('Set Location'),
                        onPressed: _editNearbyCoordinates,
                      ),
                    ],
                  ),
                ],
              ),
            ),

            if (_loading) ...[
              const SizedBox(height: 36),
              const Center(child: CircularProgressIndicator()),
            ] else if (_error != null) ...[
              const SizedBox(height: 28),
              Center(
                child: Column(
                  children: [
                    Text(
                      _error!,
                      style: const TextStyle(color: Colors.white60),
                    ),
                    const SizedBox(height: 10),
                    FilledButton(
                      onPressed: _loadData,
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            ] else ...[
              if (_collections.isNotEmpty) ...[
                const SizedBox(height: 22),
                const Text(
                  'Curated Story Collections',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 10),
                SizedBox(
                  height: 132,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: _collections.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 12),
                    itemBuilder: (context, idx) {
                      final col = _collections[idx];
                      return InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: () => context.push(
                          '/collections/${col.slug}',
                          extra: col,
                        ),
                        child: Container(
                          width: 240,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: NeiraTheme.surfaceElevated,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: Colors.white12),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                col.regionTag?.toUpperCase() ?? 'CURATED',
                                style: const TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  color: NeiraTheme.spiceCoral,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                col.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 15,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                col.subtitle ?? '',
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: Colors.white60,
                                ),
                              ),
                              const Spacer(),
                              Row(
                                mainAxisAlignment:
                                    MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(
                                    '${col.videosCount} stories',
                                    style: const TextStyle(
                                      fontSize: 11.5,
                                      color: NeiraTheme.oceanTeal,
                                    ),
                                  ),
                                  const Icon(
                                    Icons.arrow_forward_rounded,
                                    size: 15,
                                    color: NeiraTheme.oceanTeal,
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ],
              const SizedBox(height: 22),
              Text(
                _nearbyOnly ? 'Nearby Places' : 'Featured Places',
                style:
                    const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 10),
              if (_places.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 24),
                  child: Center(
                    child: Text(
                      'No places found for this region yet.',
                      style: TextStyle(color: Colors.white54),
                    ),
                  ),
                )
              else
                ..._places.map(
                  (place) => Card(
                    color: NeiraTheme.surfaceElevated,
                    margin: const EdgeInsets.only(bottom: 10),
                    child: ListTile(
                      leading: CircleAvatar(
                        backgroundColor:
                            NeiraTheme.oceanTeal.withValues(alpha: 0.18),
                        child: const Icon(
                          Icons.place_rounded,
                          color: NeiraTheme.oceanTeal,
                        ),
                      ),
                      title: Row(
                        children: [
                          Flexible(
                            child: Text(
                              place.name,
                              overflow: TextOverflow.ellipsis,
                              style:
                                  const TextStyle(fontWeight: FontWeight.w600),
                            ),
                          ),
                          if (place.isVerified) ...[
                            const SizedBox(width: 4),
                            const Icon(
                              Icons.verified_rounded,
                              size: 15,
                              color: NeiraTheme.oceanTeal,
                            ),
                          ],
                        ],
                      ),
                      subtitle: Text(
                        place.distanceKm != null
                            ? '${place.region} · ${place.distanceKm!.toStringAsFixed(1)} km · ${place.videosCount} videos'
                            : '${place.region} · ${place.videosCount} videos',
                        style: const TextStyle(
                          fontSize: 12.5,
                          color: Colors.white60,
                        ),
                      ),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () =>
                          context.push('/places/${place.slug}', extra: place),
                    ),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}
