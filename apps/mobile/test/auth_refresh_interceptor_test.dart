import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/core/network/auth_refresh_interceptor.dart';
import 'package:neira_mobile/core/storage/token_storage.dart';

void main() {
  test('AuthRefreshInterceptor rotates tokens on 401 and replays original request', () async {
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
          expect(oldRefresh, 'initial_refresh_token');
          return (
            accessToken: 'fresh_access_token',
            refreshToken: 'rotated_refresh_token',
          );
        },
      ),
    );

    final response = await dio.get<Map<String, dynamic>>('/feed/following');
    expect(response.statusCode, 200);
    expect(response.data?['success'], true);
    expect(refreshCallCount, 1);
    expect(await storage.getAccessToken(), 'fresh_access_token');
    expect(await storage.getRefreshToken(), 'rotated_refresh_token');
  });
}
