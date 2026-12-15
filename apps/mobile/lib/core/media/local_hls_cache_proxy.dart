import 'dart:async';
import 'dart:collection';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:path/path.dart' as p;

import '../config/env_config.dart';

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
      final base = p.basename(file.path);
      if (base.endsWith('.tmp')) {
        await file.delete().catchError((_) => file);
        continue;
      }
      final len = await file.length();
      _entries[base] = _CacheEntry(file: file, bytes: len);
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
    final tempFile = File(p.join(cacheDir.path, '$key.${_randomHex()}.tmp'));
    await tempFile.writeAsBytes(bytes, flush: true);
    return putFileFromTemp(url, tempFile);
  }

  /// Atomically moves a downloaded temporary file into the LRU cache directory.
  Future<File> putFileFromTemp(String url, File tempFile) async {
    if (!await cacheDir.exists()) {
      await cacheDir.create(recursive: true);
    }
    final key = _keyForUrl(url);
    final target = File(p.join(cacheDir.path, key));
    final byteLen = await tempFile.length();

    final existing = _entries.remove(key);
    if (existing != null) {
      _totalBytes = (_totalBytes - existing.bytes).clamp(0, 1 << 60);
    }

    if (await target.exists()) {
      await target.delete().catchError((_) => target);
    }
    final moved = await tempFile.rename(target.path);

    _entries[key] = _CacheEntry(file: moved, bytes: byteLen);
    _totalBytes += byteLen;
    await _evictIfNeeded();
    return moved;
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
      _totalBytes = (_totalBytes - oldest.bytes).clamp(0, 1 << 60);
      if (await oldest.file.exists()) {
        await oldest.file.delete().catchError((_) => oldest.file);
      }
    }
  }

  String _randomHex() {
    final rand = Random.secure();
    return List.generate(8, (_) => rand.nextInt(16).toRadixString(16)).join();
  }
}

class _CacheEntry {
  const _CacheEntry({required this.file, required this.bytes});
  final File file;
  final int bytes;
}

/// Rewrites every segment, variant playlist, and `#EXT-X-MAP:URI="..."` reference inside
/// an HLS `.m3u8` manifest to route back through the local loopback cache proxy.
/// When [maxTargetHeightPx] is provided for a master playlist, variants exceeding that
/// height are pruned (while always keeping at least the lowest available variant).
String rewriteHlsPlaylist({
  required String playlistContent,
  required Uri playlistUri,
  required Uri Function(Uri remoteUri) toProxyUri,
  int? maxTargetHeightPx,
}) {
  final lines = const LineSplitter().convert(playlistContent);
  final mapUriRegex = RegExp(r'URI="([^"]+)"');
  final resRegex = RegExp(r'RESOLUTION=(\d+)x(\d+)');

  // Optional Data Saver filtering on master playlists (#EXT-X-STREAM-INF)
  List<String> workingLines = lines;
  if (maxTargetHeightPx != null &&
      lines.any((l) => l.trim().startsWith('#EXT-X-STREAM-INF'))) {
    final variants = <({int startIdx, int uriIdx, int height})>[];
    for (var i = 0; i < lines.length; i++) {
      final trimmed = lines[i].trim();
      if (trimmed.startsWith('#EXT-X-STREAM-INF')) {
        final match = resRegex.firstMatch(trimmed);
        final height =
            match != null ? (int.tryParse(match.group(2)!) ?? 0) : 0;
        var uriIdx = i + 1;
        while (uriIdx < lines.length &&
            (lines[uriIdx].trim().isEmpty ||
                lines[uriIdx].trim().startsWith('#'))) {
          uriIdx++;
        }
        if (uriIdx < lines.length) {
          variants.add((startIdx: i, uriIdx: uriIdx, height: height));
        }
      }
    }

    if (variants.length > 1) {
      final matching = variants
          .where((v) => v.height == 0 || v.height <= maxTargetHeightPx)
          .toList();
      final keptSet = <int>{};
      if (matching.isNotEmpty) {
        for (final v in matching) {
          keptSet.add(v.startIdx);
        }
      } else {
        // Always retain the lowest-resolution variant so playback never breaks
        variants.sort((a, b) => a.height.compareTo(b.height));
        keptSet.add(variants.first.startIdx);
      }

      final dropIndices = <int>{};
      for (final v in variants) {
        if (!keptSet.contains(v.startIdx)) {
          for (var k = v.startIdx; k <= v.uriIdx; k++) {
            dropIndices.add(k);
          }
        }
      }
      workingLines = [
        for (var i = 0; i < lines.length; i++)
          if (!dropIndices.contains(i)) lines[i],
      ];
    }
  }

  final rewritten = workingLines.map((line) {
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
/// with origin allowlisting (SSRF defense), streaming disk cache writes, in-flight request
/// deduplication, RFC-compliant HTTP Range streaming, and cancellable `N+1` prefetching.
class LocalHlsCacheProxy {
  LocalHlsCacheProxy({
    required Directory cacheDir,
    int maxCacheBytes = 250 * 1024 * 1024,
    Dio? httpClient,
    Set<String>? allowedOrigins,
    this.maxTargetHeightPx,
  })  : _cache = LruDiskCache(cacheDir: cacheDir, maxBytes: maxCacheBytes),
        _dio = httpClient ??
            Dio(
              BaseOptions(
                connectTimeout: const Duration(seconds: 6),
                receiveTimeout: const Duration(seconds: 15),
              ),
            ),
        _allowedOrigins = _normalizeAllowedOrigins(
          allowedOrigins ?? EnvConfig.allowedMediaOrigins,
        );

  final LruDiskCache _cache;
  final Dio _dio;
  final Set<String> _allowedOrigins;
  int? maxTargetHeightPx;
  HttpServer? _server;
  CancelToken? _prefetchCancelToken;
  final Map<String, Future<File?>> _inFlight = {};

  bool get isRunning => _server != null;
  int? get port => _server?.port;
  int get cachedBytes => _cache.totalBytes;

  void setMaxTargetHeightPx(int? maxHeight) {
    maxTargetHeightPx = maxHeight;
  }

  static Set<String> _normalizeAllowedOrigins(Set<String> raw) {
    final out = <String>{};
    for (final entry in raw) {
      final parsed = Uri.tryParse(entry);
      if (parsed != null && parsed.hasScheme && parsed.host.isNotEmpty) {
        out.add(EnvConfig.normalizeOrigin(parsed));
      }
    }
    return out;
  }

  bool isOriginAllowed(Uri uri) {
    final scheme = uri.scheme.toLowerCase();
    if (scheme != 'http' && scheme != 'https') return false;
    if (uri.host.isEmpty) return false;
    return _allowedOrigins.contains(EnvConfig.normalizeOrigin(uri));
  }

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
    if (maxSegments <= 0 || !isOriginAllowed(masterUri)) return;
    final cancelToken = CancelToken();
    _prefetchCancelToken = cancelToken;

    try {
      final masterFile =
          await _fetchOrReadCacheFile(masterUri, cancelToken: cancelToken);
      if (masterFile == null || cancelToken.isCancelled) return;

      final masterText =
          utf8.decode(await masterFile.readAsBytes(), allowMalformed: true);
      final variantCandidates = extractPrefetchTargets(
        playlistContent: masterText,
        playlistUri: masterUri,
        maxSegments: 1,
      );
      if (variantCandidates.isEmpty || cancelToken.isCancelled) return;

      final firstVariantUri = variantCandidates.first;
      if (!isOriginAllowed(firstVariantUri)) return;
      final variantFile =
          await _fetchOrReadCacheFile(firstVariantUri, cancelToken: cancelToken);
      if (variantFile == null || cancelToken.isCancelled) return;

      final variantText =
          utf8.decode(await variantFile.readAsBytes(), allowMalformed: true);
      final mediaTargets = extractPrefetchTargets(
        playlistContent: variantText,
        playlistUri: firstVariantUri,
        maxSegments: maxSegments,
      );

      for (final targetUri in mediaTargets) {
        if (cancelToken.isCancelled) break;
        if (!isOriginAllowed(targetUri)) continue;
        await _fetchOrReadCacheFile(targetUri, cancelToken: cancelToken);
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

      final remoteUri = Uri.tryParse(rawUrl);
      if (remoteUri == null || !remoteUri.hasScheme || remoteUri.host.isEmpty) {
        request.response.statusCode = HttpStatus.badRequest;
        await request.response.close();
        return;
      }

      if (!isOriginAllowed(remoteUri)) {
        request.response.statusCode = HttpStatus.forbidden;
        await request.response.close();
        return;
      }

      final file = await _fetchOrReadCacheFile(remoteUri);
      if (file == null || !await file.exists()) {
        request.response.statusCode = HttpStatus.badGateway;
        await request.response.close();
        return;
      }

      final lowerPath = remoteUri.path.toLowerCase();
      if (lowerPath.endsWith('.m3u8')) {
        final content =
            utf8.decode(await file.readAsBytes(), allowMalformed: true);
        final rewritten = rewriteHlsPlaylist(
          playlistContent: content,
          playlistUri: remoteUri,
          toProxyUri: rewriteUrl,
          maxTargetHeightPx: maxTargetHeightPx,
        );
        final outBytes = utf8.encode(rewritten);
        request.response.statusCode = HttpStatus.ok;
        request.response.headers.set(
          HttpHeaders.contentTypeHeader,
          'application/vnd.apple.mpegurl',
        );
        request.response.headers.contentLength = outBytes.length;
        request.response.add(outBytes);
        await request.response.close();
        return;
      }

      final contentType = lowerPath.endsWith('.m4s')
          ? 'video/iso.segment'
          : lowerPath.endsWith('.mp4')
              ? 'video/mp4'
              : lowerPath.endsWith('.mp3')
                  ? 'audio/mpeg'
                  : lowerPath.endsWith('.m4a') || lowerPath.endsWith('.aac')
                      ? 'audio/mp4'
                      : 'application/octet-stream';

      final fileLength = await file.length();
      final rangeHeader = request.headers.value(HttpHeaders.rangeHeader);
      request.response.headers.set(HttpHeaders.acceptRangesHeader, 'bytes');
      request.response.headers.set(HttpHeaders.contentTypeHeader, contentType);

      if (fileLength == 0) {
        if (rangeHeader != null && rangeHeader.startsWith('bytes=')) {
          request.response.statusCode = HttpStatus.requestedRangeNotSatisfiable;
          request.response.headers
              .set(HttpHeaders.contentRangeHeader, 'bytes */0');
        } else {
          request.response.statusCode = HttpStatus.ok;
          request.response.headers.contentLength = 0;
        }
        await request.response.close();
        return;
      }

      if (rangeHeader != null && rangeHeader.startsWith('bytes=')) {
        final parsedRange = _parseByteRange(rangeHeader, fileLength);
        if (parsedRange == null) {
          request.response.statusCode = HttpStatus.requestedRangeNotSatisfiable;
          request.response.headers.set(
            HttpHeaders.contentRangeHeader,
            'bytes */$fileLength',
          );
          await request.response.close();
          return;
        }

        final (start, end) = parsedRange;
        final length = end - start + 1;
        request.response.statusCode = HttpStatus.partialContent;
        request.response.headers.set(
          HttpHeaders.contentRangeHeader,
          'bytes $start-$end/$fileLength',
        );
        request.response.headers.contentLength = length;
        await request.response.addStream(file.openRead(start, end + 1));
      } else {
        request.response.statusCode = HttpStatus.ok;
        request.response.headers.contentLength = fileLength;
        await request.response.addStream(file.openRead());
      }

      await request.response.close();
    } catch (_) {
      try {
        request.response.statusCode = HttpStatus.internalServerError;
        await request.response.close();
      } catch (_) {}
    }
  }

  /// Parses RFC 7233 single byte-range specs: `bytes=start-end`, `bytes=start-`, `bytes=-suffix`.
  static (int, int)? _parseByteRange(String header, int fileLength) {
    final spec = header.substring(6).split(',').first.trim();
    final dashIdx = spec.indexOf('-');
    if (dashIdx < 0) return null;

    final startStr = spec.substring(0, dashIdx).trim();
    final endStr = spec.substring(dashIdx + 1).trim();

    if (startStr.isEmpty) {
      // Suffix byte range: bytes=-500
      final suffixLen = int.tryParse(endStr);
      if (suffixLen == null || suffixLen <= 0) return null;
      final start = (fileLength - suffixLen).clamp(0, fileLength - 1);
      return (start, fileLength - 1);
    }

    final start = int.tryParse(startStr);
    if (start == null || start < 0 || start >= fileLength) return null;

    if (endStr.isEmpty) {
      return (start, fileLength - 1);
    }

    final rawEnd = int.tryParse(endStr);
    if (rawEnd == null || rawEnd < start) return null;
    final end = rawEnd >= fileLength ? fileLength - 1 : rawEnd;
    return (start, end);
  }

  Future<File?> _fetchOrReadCacheFile(
    Uri remoteUri, {
    CancelToken? cancelToken,
  }) async {
    final key = remoteUri.toString();
    final cachedFile = await _cache.getFile(key);
    if (cachedFile != null) {
      return cachedFile;
    }

    final existing = _inFlight[key];
    if (existing != null) {
      return existing;
    }

    final future = _downloadToCache(remoteUri, key, cancelToken: cancelToken);
    _inFlight[key] = future;
    try {
      return await future;
    } finally {
      if (identical(_inFlight[key], future)) {
        _inFlight.remove(key);
      }
    }
  }

  Future<File?> _downloadToCache(
    Uri remoteUri,
    String key, {
    CancelToken? cancelToken,
  }) async {
    if (!await _cache.cacheDir.exists()) {
      await _cache.cacheDir.create(recursive: true);
    }
    final tempName =
        '${sha256.convert(utf8.encode(key))}.${DateTime.now().microsecondsSinceEpoch}.tmp';
    final tempFile = File(p.join(_cache.cacheDir.path, tempName));
    IOSink? sink;
    try {
      final response = await _dio.getUri<ResponseBody>(
        remoteUri,
        cancelToken: cancelToken,
        options: Options(responseType: ResponseType.stream),
      );
      final body = response.data;
      if (body == null) return null;

      sink = tempFile.openWrite();
      var writtenBytes = 0;
      await for (final chunk in body.stream) {
        if (cancelToken?.isCancelled ?? false) {
          throw DioException.requestCancelled(
            requestOptions: response.requestOptions,
            reason: 'Prefetch cancelled',
          );
        }
        sink.add(chunk);
        writtenBytes += chunk.length;
      }
      await sink.flush();
      await sink.close();
      sink = null;

      if (writtenBytes == 0) {
        if (await tempFile.exists()) {
          await tempFile.delete().catchError((_) => tempFile);
        }
        return null;
      }

      return await _cache.putFileFromTemp(key, tempFile);
    } catch (_) {
      try {
        await sink?.close();
      } catch (_) {}
      if (await tempFile.exists()) {
        await tempFile.delete().catchError((_) => tempFile);
      }
      return null;
    }
  }

  Future<void> stop() async {
    cancelPrefetch();
    await _server?.close(force: true);
    _server = null;
  }
}
