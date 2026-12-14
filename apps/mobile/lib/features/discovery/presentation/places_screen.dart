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
  List<PlaceItem> _places = kBandaNeiraShowcasePlaces;
  List<CuratedCollectionItem> _collections = kBandaNeiraShowcaseCollections;
  bool _nearbyOnly = false;

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    try {
      final repo = ref.read(placesRepositoryProvider);
      final results = await Future.wait([
        _nearbyOnly
            ? repo.fetchNearbyPlaces(lat: -4.5246, lng: 129.8960, radiusKm: 80)
            : repo.fetchFeaturedPlaces(),
        repo.fetchCuratedCollections(),
      ]);
      if (!mounted) return;
      final fetchedPlaces = results[0] as List<PlaceItem>;
      final fetchedCols = results[1] as List<CuratedCollectionItem>;
      setState(() {
        if (fetchedPlaces.isNotEmpty) _places = fetchedPlaces;
        if (fetchedCols.isNotEmpty) _collections = fetchedCols;
      });
    } catch (_) {
      // Keep Banda Neira curated showcase in offline dev mode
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
      body: ListView(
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
                colors: [Color(0xFF0E4D55), NeiraTheme.surfaceElevated, Color(0xFF3A1F18)],
              ),
              border: Border.all(color: NeiraTheme.oceanTeal.withValues(alpha: 0.35)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Row(
                  children: [
                    Icon(Icons.explore_rounded, color: NeiraTheme.oceanTeal, size: 18),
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
                FilterChip(
                  avatar: const Icon(Icons.my_location_rounded, size: 16),
                  label: Text(_nearbyOnly ? 'Showing Near Banda Neira (80km)' : 'Near You'),
                  selected: _nearbyOnly,
                  onSelected: (selected) {
                    setState(() => _nearbyOnly = selected);
                    _loadData();
                  },
                ),
              ],
            ),
          ),

          const SizedBox(height: 22),
          const Text(
            'Curated Story Collections',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 10),
          SizedBox(
            height: 126,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: _collections.length,
              separatorBuilder: (_, _) => const SizedBox(width: 12),
              itemBuilder: (context, idx) {
                final col = _collections[idx];
                return Container(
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
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        col.subtitle ?? '',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12, color: Colors.white60),
                      ),
                      const Spacer(),
                      Text(
                        '${col.videosCount} stories',
                        style: const TextStyle(fontSize: 11.5, color: NeiraTheme.oceanTeal),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),

          const SizedBox(height: 22),
          const Text(
            'Featured Places',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 10),
          ..._places.map(
            (place) => Card(
              color: NeiraTheme.surfaceElevated,
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                leading: CircleAvatar(
                  backgroundColor: NeiraTheme.oceanTeal.withValues(alpha: 0.18),
                  child: const Icon(Icons.place_rounded, color: NeiraTheme.oceanTeal),
                ),
                title: Row(
                  children: [
                    Flexible(
                      child: Text(
                        place.name,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    if (place.isVerified) ...[
                      const SizedBox(width: 4),
                      const Icon(Icons.verified_rounded, size: 15, color: NeiraTheme.oceanTeal),
                    ],
                  ],
                ),
                subtitle: Text(
                  '${place.region} · ${place.videosCount} videos',
                  style: const TextStyle(fontSize: 12.5, color: Colors.white60),
                ),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => context.push('/places/${place.slug}', extra: place),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
