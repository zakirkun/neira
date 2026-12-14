import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../domain/place_models.dart';

class PlacesRepository {
  PlacesRepository(this._dio);

  final Dio _dio;

  Future<List<PlaceItem>> fetchFeaturedPlaces() async {
    final res = await _dio.get<Map<String, dynamic>>('/places/featured');
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list.cast<Map<String, dynamic>>().map(PlaceItem.fromJson).toList();
  }

  Future<List<PlaceItem>> fetchNearbyPlaces({
    required double lat,
    required double lng,
    double radiusKm = 50,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/places/nearby',
      queryParameters: {'lat': lat, 'lng': lng, 'radiusKm': radiusKm},
    );
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list.cast<Map<String, dynamic>>().map(PlaceItem.fromJson).toList();
  }

  Future<List<CuratedCollectionItem>> fetchCuratedCollections() async {
    final res = await _dio.get<Map<String, dynamic>>('/collections');
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list.cast<Map<String, dynamic>>().map(CuratedCollectionItem.fromJson).toList();
  }
}

final placesRepositoryProvider = Provider<PlacesRepository>((ref) {
  return PlacesRepository(ref.watch(dioProvider));
});
