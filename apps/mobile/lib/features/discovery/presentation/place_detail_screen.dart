import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../domain/place_models.dart';

class PlaceDetailScreen extends StatelessWidget {
  const PlaceDetailScreen({
    super.key,
    required this.slug,
    this.initialPlace,
  });

  final String slug;
  final PlaceItem? initialPlace;

  @override
  Widget build(BuildContext context) {
    final place = initialPlace ??
        kBandaNeiraShowcasePlaces.firstWhere(
          (p) => p.slug == slug,
          orElse: () => kBandaNeiraShowcasePlaces.first,
        );

    return Scaffold(
      appBar: AppBar(title: Text(place.name)),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(18),
              gradient: const LinearGradient(
                colors: [Color(0xFF0E3A43), NeiraTheme.surfaceElevated],
              ),
              border: Border.all(color: Colors.white12),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Chip(
                      label: Text(place.category, style: const TextStyle(fontSize: 11)),
                      visualDensity: VisualDensity.compact,
                    ),
                    const SizedBox(width: 8),
                    Text(
                      '${place.latitude.toStringAsFixed(4)}, ${place.longitude.toStringAsFixed(4)}',
                      style: const TextStyle(fontSize: 11.5, color: Colors.white54),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Text(
                  place.name,
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
                ),
                Text(place.region, style: const TextStyle(color: NeiraTheme.oceanTeal)),
                if (place.description != null) ...[
                  const SizedBox(height: 12),
                  Text(place.description!, style: const TextStyle(height: 1.45)),
                ],
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: () => context.go('/create'),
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
            '${place.videosCount} Videos from ${place.name}',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 12),
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 3,
              crossAxisSpacing: 6,
              mainAxisSpacing: 6,
              childAspectRatio: 9 / 16,
            ),
            itemCount: 6,
            itemBuilder: (context, idx) => Container(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(10),
                color: NeiraTheme.surfaceElevated,
                border: Border.all(color: Colors.white10),
              ),
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.play_arrow_rounded, color: Colors.white70),
                    Text(
                      '#${idx + 1}',
                      style: const TextStyle(fontSize: 11, color: Colors.white54),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
