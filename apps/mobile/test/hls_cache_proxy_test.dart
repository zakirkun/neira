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

  test('rewriteHlsPlaylist prunes higher resolution variants when Data Saver maxTargetHeightPx is set', () {
    const master = '''
#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=480x854
480p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=720x1280
720p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1080x1920
1080p/index.m3u8
''';

    final rewritten = rewriteHlsPlaylist(
      playlistContent: master,
      playlistUri: Uri.parse('http://10.0.2.2:8080/media/videos/v1/master.m3u8'),
      toProxyUri: (u) => u,
      maxTargetHeightPx: 900,
    );

    expect(rewritten, contains('480p/index.m3u8'));
    expect(rewritten, isNot(contains('720p/index.m3u8')));
    expect(rewritten, isNot(contains('1080p/index.m3u8')));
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

  test('LocalHlsCacheProxy blocks disallowed SSRF origins with 403 and supports RFC Range requests', () async {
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

    final proxy = LocalHlsCacheProxy(
      cacheDir: dir,
      allowedOrigins: {'http://127.0.0.1:${upstream.port}'},
    );
    await proxy.start();
    addTearDown(() => proxy.stop());

    final client = HttpClient();
    addTearDown(() => client.close(force: true));

    // Disallowed SSRF host -> 403 Forbidden
    final evilUri = proxy.rewriteUrl(Uri.parse('http://169.254.169.254/latest/meta-data/'));
    final evilReq = await client.getUrl(evilUri);
    final evilRes = await evilReq.close();
    await evilRes.drain<void>();
    expect(evilRes.statusCode, HttpStatus.forbidden);

    final remoteUri = Uri.parse('http://127.0.0.1:${upstream.port}/videos/v1/480p/seg_0001.m4s');
    final proxiedUri = proxy.rewriteUrl(remoteUri);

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

    // Suffix byte range (bytes=-4) -> last 4 bytes ('CDEF')
    final req3 = await client.getUrl(proxiedUri);
    req3.headers.set(HttpHeaders.rangeHeader, 'bytes=-4');
    final res3 = await req3.close();
    final body3 = await utf8.decodeStream(res3);
    expect(res3.statusCode, HttpStatus.partialContent);
    expect(body3, 'CDEF');

    // Out-of-bounds range -> 416 Range Not Satisfiable
    final req4 = await client.getUrl(proxiedUri);
    req4.headers.set(HttpHeaders.rangeHeader, 'bytes=999-1000');
    final res4 = await req4.close();
    await res4.drain<void>();
    expect(res4.statusCode, HttpStatus.requestedRangeNotSatisfiable);
  });
}
