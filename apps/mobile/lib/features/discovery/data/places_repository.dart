import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../../feed/domain/video_feed_item.dart';
import '../domain/place_models.dart';

class PlacesRepository {
  PlacesRepository(this._dio);

  final Dio _dio;

  Future<List<PlaceItem>> fetchFeaturedPlaces({int limit = 25}) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/places/featured',
      queryParameters: {'limit': limit},
    );
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(PlaceItem.fromJson)
        .toList(growable: false);
  }

  Future<List<PlaceItem>> fetchNearbyPlaces({
    required double lat,
    required double lng,
    double radiusKm = 50,
    int limit = 25,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/places/nearby',
      queryParameters: {
        'lat': lat,
        'lng': lng,
        'radiusKm': radiusKm,
        'limit': limit,
      },
    );
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(PlaceItem.fromJson)
        .toList(growable: false);
  }

  Future<PlaceItem> fetchPlaceBySlug(String slug) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/places/${Uri.encodeComponent(slug)}',
    );
    return PlaceItem.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<List<VideoFeedItem>> fetchPlaceVideos(
    String slug, {
    int limit = 24,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/places/${Uri.encodeComponent(slug)}/videos',
      queryParameters: {'limit': limit},
    );
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(VideoFeedItem.fromJson)
        .toList(growable: false);
  }

  Future<List<CuratedCollectionItem>> fetchCuratedCollections({
    int limit = 20,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/collections',
      queryParameters: {'limit': limit},
    );
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(CuratedCollectionItem.fromJson)
        .toList(growable: false);
  }

  Future<CuratedCollectionDetail> fetchCollectionBySlug(String slug) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/collections/${Uri.encodeComponent(slug)}',
    );
    return CuratedCollectionDetail.fromJson(
      res.data!['data'] as Map<String, dynamic>,
    );
  }
}

final placesRepositoryProvider = Provider<PlacesRepository>((ref) {
  return PlacesRepository(ref.watch(dioProvider));
});
