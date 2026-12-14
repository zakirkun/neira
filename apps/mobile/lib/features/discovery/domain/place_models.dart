class PlaceItem {
  const PlaceItem({
    required this.id,
    required this.slug,
    required this.name,
    required this.region,
    required this.category,
    required this.latitude,
    required this.longitude,
    this.description,
    this.coverUrl,
    this.distanceKm,
    this.isVerified = false,
    this.isFeatured = false,
    this.videosCount = 0,
  });

  final String id;
  final String slug;
  final String name;
  final String region;
  final String category;
  final double latitude;
  final double longitude;
  final String? description;
  final String? coverUrl;
  final double? distanceKm;
  final bool isVerified;
  final bool isFeatured;
  final int videosCount;

  factory PlaceItem.fromJson(Map<String, dynamic> json) {
    return PlaceItem(
      id: json['id'] as String,
      slug: json['slug'] as String,
      name: json['name'] as String,
      region: json['region'] as String? ?? 'Maluku, ID',
      category: json['category'] as String? ?? 'ISLAND',
      latitude: (json['latitude'] as num?)?.toDouble() ?? -4.5246,
      longitude: (json['longitude'] as num?)?.toDouble() ?? 129.896,
      description: json['description'] as String?,
      coverUrl: json['coverUrl'] as String?,
      distanceKm: (json['distanceKm'] as num?)?.toDouble(),
      isVerified: json['isVerified'] as bool? ?? false,
      isFeatured: json['isFeatured'] as bool? ?? false,
      videosCount: (json['videosCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class CuratedCollectionItem {
  const CuratedCollectionItem({
    required this.id,
    required this.slug,
    required this.title,
    this.subtitle,
    this.regionTag,
    this.videosCount = 0,
  });

  final String id;
  final String slug;
  final String title;
  final String? subtitle;
  final String? regionTag;
  final int videosCount;

  factory CuratedCollectionItem.fromJson(Map<String, dynamic> json) {
    return CuratedCollectionItem(
      id: json['id'] as String,
      slug: json['slug'] as String,
      title: json['title'] as String,
      subtitle: json['subtitle'] as String?,
      regionTag: json['regionTag'] as String?,
      videosCount: (json['videosCount'] as num?)?.toInt() ?? 0,
    );
  }
}

const List<PlaceItem> kBandaNeiraShowcasePlaces = [
  PlaceItem(
    id: 'place-belgica',
    slug: 'benteng-belgica',
    name: 'Benteng Belgica',
    region: 'Banda Neira, Maluku',
    category: 'HERITAGE',
    latitude: -4.5246,
    longitude: 129.8992,
    description:
        '17th-century pentagonal fortress overlooking Banda Harbor and volcanic Mount Gunung Api.',
    isVerified: true,
    isFeatured: true,
    videosCount: 412,
  ),
  PlaceItem(
    id: 'place-gunung-api',
    slug: 'gunung-api-banda',
    name: 'Gunung Api Banda',
    region: 'Kepulauan Banda, Maluku',
    category: 'NATURE',
    latitude: -4.5231,
    longitude: 129.8814,
    description:
        'Iconic island volcano rising directly out of crystal-clear lava-flow coral reefs.',
    isVerified: true,
    isFeatured: true,
    videosCount: 329,
  ),
  PlaceItem(
    id: 'place-pulau-rhun',
    slug: 'pulau-rhun',
    name: 'Pulau Rhun',
    region: 'Kepulauan Banda, Maluku',
    category: 'ISLAND',
    latitude: -4.5582,
    longitude: 129.6836,
    description:
        'Historic nutmeg spice island traded for Manhattan in 1667, home to fragrant forest trails.',
    isVerified: true,
    isFeatured: true,
    videosCount: 198,
  ),
  PlaceItem(
    id: 'place-pulau-hatta',
    slug: 'pulau-hatta',
    name: 'Pulau Hatta',
    region: 'Kepulauan Banda, Maluku',
    category: 'ISLAND',
    latitude: -4.5936,
    longitude: 130.0369,
    description:
        'White-sand serenity and vibrant turquoise snorkeling walls at the eastern edge of Banda.',
    isVerified: true,
    isFeatured: false,
    videosCount: 164,
  ),
];

const List<CuratedCollectionItem> kBandaNeiraShowcaseCollections = [
  CuratedCollectionItem(
    id: 'col-spice-route',
    slug: 'spice-route-heritage',
    title: 'Spice Route Heritage',
    subtitle: 'Forts, nutmeg groves & colonial stone lanes of Banda Neira',
    regionTag: 'Banda Neira',
    videosCount: 24,
  ),
  CuratedCollectionItem(
    id: 'col-lava-reefs',
    slug: 'gunung-api-reefs',
    title: 'Gunung Api & Lava Reefs',
    subtitle: 'Free-diving over thriving volcanic coral walls',
    regionTag: 'Maluku',
    videosCount: 18,
  ),
];
