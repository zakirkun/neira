import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/core/network/auth_refresh_interceptor.dart';
import 'package:neira_mobile/core/network/client_boot_token_store.dart';
import 'package:neira_mobile/core/network/device_identity_service.dart';
import 'package:neira_mobile/core/network/dio_client.dart';
import 'package:neira_mobile/core/storage/token_storage.dart';

void main() {
  test('AuthRefreshInterceptor rotates tokens once across concurrent 401s and replays all requests', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((req) async {
      final auth = req.headers.value(HttpHeaders.authorizationHeader);
      if (auth == 'Bearer fresh_access_token') {
        req.response.statusCode = HttpStatus.ok;
        req.response.headers.contentType = ContentType.json;
        req.response.write(jsonEncode({'success': true, 'data': {'ok': true}}));
      } else {
        req.response.statusCode = HttpStatus.unauthorized;
        req.response.headers.contentType = ContentType.json;
        req.response.write(jsonEncode({'success': false, 'error': {'code': 'TOKEN_EXPIRED'}}));
      }
      await req.response.close();
    });
    addTearDown(() => server.close(force: true));

    final storage = InMemoryTokenStorage();
    await storage.saveTokens(
      accessToken: 'expired_access_token',
      refreshToken: 'initial_refresh_token',
    );

    final dio = Dio(BaseOptions(baseUrl: 'http://127.0.0.1:${server.port}'));
    var refreshCallCount = 0;

    dio.interceptors.add(
      AuthRefreshInterceptor(
        tokenStorage: storage,
        dio: dio,
        refreshTokens: (oldRefresh) async {
          refreshCallCount += 1;
          await Future<void>.delayed(const Duration(milliseconds: 25));
          expect(oldRefresh, 'initial_refresh_token');
          return (
            accessToken: 'fresh_access_token',
            refreshToken: 'rotated_refresh_token',
          );
        },
      ),
    );

    // Fire 3 concurrent requests with the expired token
    final responses = await Future.wait([
      dio.get<Map<String, dynamic>>('/feed/following'),
      dio.get<Map<String, dynamic>>('/users/me'),
      dio.get<Map<String, dynamic>>('/notifications'),
    ]);

    for (final response in responses) {
      expect(response.statusCode, 200);
      expect(response.data?['success'], true);
    }
    expect(refreshCallCount, 1);
    expect(await storage.getAccessToken(), 'fresh_access_token');
    expect(await storage.getRefreshToken(), 'rotated_refresh_token');
  });

  test('DeviceBootTokenInterceptor auto-renews boot token on 403 and re-signs with fresh nonce', () async {
    var bootCalls = 0;
    final seenNonces = <String>[];

    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((req) async {
      if (req.uri.path == '/auth/client-token') {
        bootCalls += 1;
        req.response.statusCode = HttpStatus.ok;
        req.response.headers.contentType = ContentType.json;
        req.response.write(jsonEncode({
          'success': true,
          'data': {
            'clientToken': 'ngw_v2_token_$bootCalls',
            'tokenId': 'tid_$bootCalls',
            'expiresInSec': 900,
          },
        }));
        await req.response.close();
        return;
      }

      final token = req.headers.value(kClientBootTokenHeader);
      final nonce = req.headers.value(kClientNonceHeader);
      if (nonce != null) seenNonces.add(nonce);

      if (token == 'ngw_v2_token_1') {
        req.response.statusCode = HttpStatus.forbidden;
        req.response.headers.contentType = ContentType.json;
        req.response.write(jsonEncode({
          'success': false,
          'error': {'code': 'CLIENT_BOOT_TOKEN_EXPIRED', 'message': 'Expired'},
        }));
      } else if (token == 'ngw_v2_token_2') {
        req.response.statusCode = HttpStatus.ok;
        req.response.headers.contentType = ContentType.json;
        req.response.write(jsonEncode({'success': true, 'data': {'replayed': true}}));
      } else {
        req.response.statusCode = HttpStatus.forbidden;
      }
      await req.response.close();
    });
    addTearDown(() => server.close(force: true));

    final baseUrl = 'http://127.0.0.1:${server.port}';
    final dio = Dio(BaseOptions(baseUrl: baseUrl));
    final attestationDio = Dio(BaseOptions(baseUrl: baseUrl));
    final store = ClientBootTokenStore();
    final identity = DeviceIdentityService(
      storage: InMemoryDeviceIdentityStorage(),
    );

    dio.interceptors.add(
      DeviceBootTokenInterceptor(
        bootTokenStore: store,
        deviceIdentity: identity,
        dio: dio,
        attestationDio: attestationDio,
      ),
    );

    final res = await dio.get<Map<String, dynamic>>('/feed/fyp');
    expect(res.statusCode, 200);
    expect(res.data?['data']?['replayed'], true);
    expect(bootCalls, 2);
    expect(seenNonces.length, 2);
    expect(seenNonces[0], isNot(equals(seenNonces[1])));
  });
}
