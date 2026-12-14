import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/core/media/local_hls_cache_proxy.dart';

void main() {
  test('LruDiskCache enforces maxBytes ceiling and preserves recently accessed entries', () async {
    final dir = await Directory.systemTemp.createTemp('neira_lru_test_');
    addTearDown(() => dir.delete(recursive: true));

    final cache = LruDiskCache(cacheDir: dir, maxBytes: 10);
    await cache.init();

    await cache.putBytes('https://cdn.neira.app/a.m4s', [1, 2, 3, 4]); // 4B
    await cache.putBytes('https://cdn.neira.app/b.m4s', [5, 6, 7, 8]); // 8B total
    // Touch 'a' so 'b' becomes oldest LRU entry
    expect(await cache.getFile('https://cdn.neira.app/a.m4s'), isNotNull);

    await cache.putBytes('https://cdn.neira.app/c.m4s', [9, 10, 11, 12]); // Evicts 'b'

    expect(cache.totalBytes, lessThanOrEqualTo(10));
    expect(await cache.getFile('https://cdn.neira.app/b.m4s'), isNull);
    expect(await cache.getFile('https://cdn.neira.app/a.m4s'), isNotNull);
    expect(await cache.getFile('https://cdn.neira.app/c.m4s'), isNotNull);
  });

  test('rewriteHlsPlaylist rewrites EXT-X-MAP init.mp4 and relative .m4s segments via proxy', () {
    const playlist = '''
#EXTM3U
#EXT-X-VERSION:7
#EXT-X-MAP:URI="init.mp4"
#EXTINF:2.000,
seg_0001.m4s
#EXTINF:2.000,
seg_0002.m4s
#EXT-X-ENDLIST
''';

    final rewritten = rewriteHlsPlaylist(
      playlistContent: playlist,
      playlistUri: Uri.parse('https://media.neira.app/videos/v1/480p/index.m3u8'),
      toProxyUri: (u) => Uri.parse('http://127.0.0.1:9999/proxy?url=${Uri.encodeQueryComponent(u.toString())}'),
    );

    expect(rewritten, contains('URI="http://127.0.0.1:9999/proxy?url='));
    expect(rewritten, contains('init.mp4'));
    expect(rewritten, contains('seg_0001.m4s'));
    expect(rewritten, contains('seg_0002.m4s'));
  });

  test('extractPrefetchTargets picks init.mp4 plus first 2 segments for fast startup', () {
    const variantPlaylist = '''
#EXTM3U
#EXT-X-MAP:URI="init.mp4"
#EXTINF:2.0,
seg_0001.m4s
#EXTINF:2.0,
seg_0002.m4s
#EXTINF:2.0,
seg_0003.m4s
''';

    final targets = extractPrefetchTargets(
      playlistContent: variantPlaylist,
      playlistUri: Uri.parse('https://media.neira.app/videos/v1/480p/index.m3u8'),
      maxSegments: 2,
    );

    expect(targets.map((u) => u.pathSegments.last).toList(), [
      'init.mp4',
      'seg_0001.m4s',
      'seg_0002.m4s',
    ]);
  });

  test('LocalHlsCacheProxy caches upstream bytes and serves 206 HTTP Range requests', () async {
    final upstream = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    var upstreamHits = 0;
    upstream.listen((req) async {
      upstreamHits += 1;
      final payload = utf8.encode('0123456789ABCDEF');
      req.response.statusCode = HttpStatus.ok;
      req.response.add(payload);
      await req.response.close();
    });
    addTearDown(() => upstream.close(force: true));

    final dir = await Directory.systemTemp.createTemp('neira_proxy_test_');
    addTearDown(() => dir.delete(recursive: true));

    final proxy = LocalHlsCacheProxy(cacheDir: dir);
    await proxy.start();
    addTearDown(() => proxy.stop());

    final remoteUri = Uri.parse('http://127.0.0.1:${upstream.port}/videos/v1/480p/seg_0001.m4s');
    final proxiedUri = proxy.rewriteUrl(remoteUri);

    final client = HttpClient();
    addTearDown(() => client.close(force: true));

    // First request -> miss (hits upstream once)
    final req1 = await client.getUrl(proxiedUri);
    final res1 = await req1.close();
    final body1 = await utf8.decodeStream(res1);
    expect(res1.statusCode, HttpStatus.ok);
    expect(body1, '0123456789ABCDEF');
    expect(upstreamHits, 1);

    // Second request with Range header -> served from local disk cache (0 additional upstream hits)
    final req2 = await client.getUrl(proxiedUri);
    req2.headers.set(HttpHeaders.rangeHeader, 'bytes=4-9');
    final res2 = await req2.close();
    final body2 = await utf8.decodeStream(res2);
    expect(res2.statusCode, HttpStatus.partialContent);
    expect(body2, '456789');
    expect(upstreamHits, 1);
  });
}
