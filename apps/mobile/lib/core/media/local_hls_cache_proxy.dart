import 'dart:async';
import 'dart:collection';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:path/path.dart' as p;

/// Disk-backed Least Recently Used (LRU) byte cache capped at [maxBytes] (default 250 MB).
class LruDiskCache {
  LruDiskCache({
    required this.cacheDir,
    this.maxBytes = 250 * 1024 * 1024,
  });

  final Directory cacheDir;
  final int maxBytes;

  final LinkedHashMap<String, _CacheEntry> _entries = LinkedHashMap();
  int _totalBytes = 0;

  int get totalBytes => _totalBytes;
  int get entryCount => _entries.length;

  Future<void> init() async {
    if (!await cacheDir.exists()) {
      await cacheDir.create(recursive: true);
      return;
    }
    final files = await cacheDir
        .list()
        .where((e) => e is File)
        .cast<File>()
        .toList();
    files.sort((a, b) => a.lastModifiedSync().compareTo(b.lastModifiedSync()));
    for (final file in files) {
      final len = await file.length();
      final key = p.basename(file.path);
      _entries[key] = _CacheEntry(file: file, bytes: len);
      _totalBytes += len;
    }
    await _evictIfNeeded();
  }

  String _keyForUrl(String url) => sha256.convert(utf8.encode(url)).toString();

  Future<File?> getFile(String url) async {
    final key = _keyForUrl(url);
    final entry = _entries.remove(key);
    if (entry == null) return null;
    if (!await entry.file.exists()) {
      _totalBytes = (_totalBytes - entry.bytes).clamp(0, maxBytes);
      return null;
    }
    // Promote to MRU tail
    _entries[key] = entry;
    return entry.file;
  }

  Future<File> putBytes(String url, List<int> bytes) async {
    if (!await cacheDir.exists()) {
      await cacheDir.create(recursive: true);
    }
    final key = _keyForUrl(url);
    final existing = _entries.remove(key);
    if (existing != null) {
      _totalBytes -= existing.bytes;
    }

    final file = File(p.join(cacheDir.path, key));
    await file.writeAsBytes(bytes, flush: true);

    _entries[key] = _CacheEntry(file: file, bytes: bytes.length);
    _totalBytes += bytes.length;
    await _evictIfNeeded();
    return file;
  }

  Future<void> clear() async {
    final toDelete = _entries.values.map((e) => e.file).toList();
    _entries.clear();
    _totalBytes = 0;
    for (final f in toDelete) {
      if (await f.exists()) {
        await f.delete().catchError((_) => f);
      }
    }
  }

  Future<void> _evictIfNeeded() async {
    while (_totalBytes > maxBytes && _entries.isNotEmpty) {
      final oldestKey = _entries.keys.first;
      final oldest = _entries.remove(oldestKey)!;
      _totalBytes -= oldest.bytes;
      if (await oldest.file.exists()) {
        await oldest.file.delete().catchError((_) => oldest.file);
      }
    }
  }
}

class _CacheEntry {
  const _CacheEntry({required this.file, required this.bytes});
  final File file;
  final int bytes;
}

/// Rewrites every segment, variant playlist, and `#EXT-X-MAP:URI="..."` reference inside
/// an HLS `.m3u8` manifest to route back through the local loopback cache proxy.
String rewriteHlsPlaylist({
  required String playlistContent,
  required Uri playlistUri,
  required Uri Function(Uri remoteUri) toProxyUri,
}) {
  final lines = const LineSplitter().convert(playlistContent);
  final mapUriRegex = RegExp(r'URI="([^"]+)"');

  final rewritten = lines.map((line) {
    final trimmed = line.trim();
    if (trimmed.isEmpty) return line;

    if (trimmed.startsWith('#')) {
      if (trimmed.contains('URI="')) {
        return line.replaceAllMapped(mapUriRegex, (match) {
          final rawRef = match.group(1)!;
          final resolved = playlistUri.resolve(rawRef);
          return 'URI="${toProxyUri(resolved)}"';
        });
      }
      return line;
    }

    final resolved = playlistUri.resolve(trimmed);
    return toProxyUri(resolved).toString();
  });

  return rewritten.join('\n');
}

/// Extracts the first variant URI from a master playlist, or the `init.mp4` + first
/// [maxSegments] segment URIs from a variant media playlist for proactive N+1 prefetching.
List<Uri> extractPrefetchTargets({
  required String playlistContent,
  required Uri playlistUri,
  int maxSegments = 2,
}) {
  final lines = const LineSplitter().convert(playlistContent);
  final targets = <Uri>[];
  final mapUriRegex = RegExp(r'URI="([^"]+)"');

  for (final line in lines) {
    final trimmed = line.trim();
    if (trimmed.isEmpty) continue;

    if (trimmed.startsWith('#EXT-X-MAP')) {
      final match = mapUriRegex.firstMatch(trimmed);
      if (match != null) {
        targets.add(playlistUri.resolve(match.group(1)!));
      }
      continue;
    }

    if (trimmed.startsWith('#')) continue;

    final resolved = playlistUri.resolve(trimmed);
    targets.add(resolved);
    if (targets.length >= maxSegments + 1) break;
  }

  return targets;
}

/// Loopback HTTP proxy (`127.0.0.1`) serving cached HLS manifests & CMAF `.m4s` segments
/// with HTTP Range support and cancellable background `N+1` prefetching.
class LocalHlsCacheProxy {
  LocalHlsCacheProxy({
    required Directory cacheDir,
    int maxCacheBytes = 250 * 1024 * 1024,
    Dio? httpClient,
  })  : _cache = LruDiskCache(cacheDir: cacheDir, maxBytes: maxCacheBytes),
        _dio = httpClient ??
            Dio(
              BaseOptions(
                connectTimeout: const Duration(seconds: 6),
                receiveTimeout: const Duration(seconds: 15),
                responseType: ResponseType.bytes,
              ),
            );

  final LruDiskCache _cache;
  final Dio _dio;
  HttpServer? _server;
  CancelToken? _prefetchCancelToken;

  bool get isRunning => _server != null;
  int? get port => _server?.port;
  int get cachedBytes => _cache.totalBytes;

  Future<void> start() async {
    if (_server != null) return;
    await _cache.init();
    _server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    unawaited(_serveLoop(_server!));
  }

  Uri rewriteUrl(Uri remoteUri) {
    final boundPort = _server?.port;
    if (boundPort == null) return remoteUri;
    return Uri(
      scheme: 'http',
      host: InternetAddress.loopbackIPv4.address,
      port: boundPort,
      path: '/proxy',
      queryParameters: {'url': remoteUri.toString()},
    );
  }

  /// Proactively prefetches master.m3u8 -> first variant (480p fast-start) -> init.mp4 + first [maxSegments] segments.
  Future<void> prefetchNextVideo(Uri masterUri, {int maxSegments = 2}) async {
    cancelPrefetch();
    if (maxSegments <= 0) return;
    final cancelToken = CancelToken();
    _prefetchCancelToken = cancelToken;

    try {
      final masterBytes = await _fetchOrReadCache(masterUri, cancelToken: cancelToken);
      if (masterBytes == null || cancelToken.isCancelled) return;

      final masterText = utf8.decode(masterBytes, allowMalformed: true);
      final variantCandidates = extractPrefetchTargets(
        playlistContent: masterText,
        playlistUri: masterUri,
        maxSegments: 1,
      );
      if (variantCandidates.isEmpty || cancelToken.isCancelled) return;

      final firstVariantUri = variantCandidates.first;
      final variantBytes = await _fetchOrReadCache(firstVariantUri, cancelToken: cancelToken);
      if (variantBytes == null || cancelToken.isCancelled) return;

      final variantText = utf8.decode(variantBytes, allowMalformed: true);
      final mediaTargets = extractPrefetchTargets(
        playlistContent: variantText,
        playlistUri: firstVariantUri,
        maxSegments: maxSegments,
      );

      for (final targetUri in mediaTargets) {
        if (cancelToken.isCancelled) break;
        await _fetchOrReadCache(targetUri, cancelToken: cancelToken);
      }
    } catch (_) {
      // Best-effort background prefetch; active playback handles cold fetches seamlessly
    }
  }

  void cancelPrefetch() {
    if (_prefetchCancelToken != null && !_prefetchCancelToken!.isCancelled) {
      _prefetchCancelToken!.cancel('User swiped to another video');
    }
    _prefetchCancelToken = null;
  }

  Future<void> clearCache() => _cache.clear();

  Future<void> _serveLoop(HttpServer server) async {
    await for (final request in server) {
      unawaited(_handleRequest(request));
    }
  }

  Future<void> _handleRequest(HttpRequest request) async {
    try {
      final rawUrl = request.uri.queryParameters['url'];
      if (rawUrl == null || rawUrl.isEmpty) {
        request.response.statusCode = HttpStatus.badRequest;
        await request.response.close();
        return;
      }

      final remoteUri = Uri.parse(rawUrl);
      final bytes = await _fetchOrReadCache(remoteUri);
      if (bytes == null) {
        request.response.statusCode = HttpStatus.badGateway;
        await request.response.close();
        return;
      }

      final lowerPath = remoteUri.path.toLowerCase();
      if (lowerPath.endsWith('.m3u8')) {
        final content = utf8.decode(bytes, allowMalformed: true);
        final rewritten = rewriteHlsPlaylist(
          playlistContent: content,
          playlistUri: remoteUri,
          toProxyUri: rewriteUrl,
        );
        final outBytes = utf8.encode(rewritten);
        request.response.statusCode = HttpStatus.ok;
        request.response.headers.set(HttpHeaders.contentTypeHeader, 'application/vnd.apple.mpegurl');
        request.response.headers.contentLength = outBytes.length;
        request.response.add(outBytes);
        await request.response.close();
        return;
      }

      final contentType = lowerPath.endsWith('.m4s')
          ? 'video/iso.segment'
          : lowerPath.endsWith('.mp4')
              ? 'video/mp4'
              : 'application/octet-stream';

      final rangeHeader = request.headers.value(HttpHeaders.rangeHeader);
      request.response.headers.set(HttpHeaders.acceptRangesHeader, 'bytes');
      request.response.headers.set(HttpHeaders.contentTypeHeader, contentType);

      if (rangeHeader != null && rangeHeader.startsWith('bytes=')) {
        final parts = rangeHeader.substring(6).split('-');
        final start = int.tryParse(parts[0]) ?? 0;
        final end = (parts.length > 1 && parts[1].isNotEmpty)
            ? (int.tryParse(parts[1]) ?? (bytes.length - 1))
            : bytes.length - 1;
        final safeStart = start.clamp(0, bytes.length - 1);
        final safeEnd = end.clamp(safeStart, bytes.length - 1);
        final slice = bytes.sublist(safeStart, safeEnd + 1);

        request.response.statusCode = HttpStatus.partialContent;
        request.response.headers.set(
          HttpHeaders.contentRangeHeader,
          'bytes $safeStart-$safeEnd/${bytes.length}',
        );
        request.response.headers.contentLength = slice.length;
        request.response.add(slice);
      } else {
        request.response.statusCode = HttpStatus.ok;
        request.response.headers.contentLength = bytes.length;
        request.response.add(bytes);
      }

      await request.response.close();
    } catch (_) {
      try {
        request.response.statusCode = HttpStatus.internalServerError;
        await request.response.close();
      } catch (_) {}
    }
  }

  Future<List<int>?> _fetchOrReadCache(
    Uri remoteUri, {
    CancelToken? cancelToken,
  }) async {
    final key = remoteUri.toString();
    final cachedFile = await _cache.getFile(key);
    if (cachedFile != null) {
      return cachedFile.readAsBytes();
    }

    final response = await _dio.getUri<List<int>>(
      remoteUri,
      cancelToken: cancelToken,
    );
    final data = response.data;
    if (data == null || data.isEmpty) return null;

    await _cache.putBytes(key, data);
    return data;
  }

  Future<void> stop() async {
    cancelPrefetch();
    await _server?.close(force: true);
    _server = null;
  }
}
