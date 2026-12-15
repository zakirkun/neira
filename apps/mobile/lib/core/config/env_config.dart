/// Build-time environment configuration passed via `--dart-define`.
class EnvConfig {
  const EnvConfig._();

  static const String apiBaseUrl = String.fromEnvironment(
    'NEIRA_API_BASE_URL',
    defaultValue: 'http://10.0.2.2:8080/api/v1',
  );

  static const String wsBaseUrl = String.fromEnvironment(
    'NEIRA_WS_BASE_URL',
    defaultValue: 'http://10.0.2.2:8080/ws',
  );

  static const String mediaBaseUrl = String.fromEnvironment(
    'NEIRA_MEDIA_BASE_URL',
    defaultValue: 'http://10.0.2.2:8080/media',
  );

  static const String googleServerClientId = String.fromEnvironment(
    'NEIRA_GOOGLE_SERVER_CLIENT_ID',
    defaultValue: '',
  );

  static const Set<String> _devLoopbackHosts = {
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
  };

  /// Rewrites relative Gateway paths (`/media/...`, `/api/...`) and local-dev
  /// `localhost` / `127.0.0.1` URLs to the active [apiBaseUrl] origin so Android
  /// emulators (`10.0.2.2`) and LAN devices can always reach Gateway media/upload URLs.
  static String resolveGatewayUrl(
    String? rawUrl, {
    String? baseUrlOverride,
  }) {
    if (rawUrl == null) return '';
    final trimmed = rawUrl.trim();
    if (trimmed.isEmpty) return '';

    final baseUri = Uri.tryParse(baseUrlOverride ?? apiBaseUrl);
    if (baseUri == null || !baseUri.hasScheme || baseUri.host.isEmpty) {
      return trimmed;
    }

    if (trimmed.startsWith('/')) {
      final origin = Uri(
        scheme: baseUri.scheme,
        host: baseUri.host,
        port: baseUri.hasPort ? baseUri.port : null,
      );
      return origin.resolve(trimmed).toString();
    }

    final parsed = Uri.tryParse(trimmed);
    if (parsed == null || !parsed.hasScheme) {
      return trimmed;
    }

    final parsedHost = parsed.host.toLowerCase();
    final baseHost = baseUri.host.toLowerCase();
    if (_devLoopbackHosts.contains(parsedHost) &&
        !_devLoopbackHosts.contains(baseHost)) {
      return parsed
          .replace(
            scheme: baseUri.scheme,
            host: baseUri.host,
            port: baseUri.hasPort ? baseUri.port : null,
          )
          .toString();
    }

    return trimmed;
  }

  /// Normalized origin (`scheme://host:port`) helper for allowlisting.
  static String normalizeOrigin(Uri uri) {
    final scheme = uri.scheme.toLowerCase();
    final host = uri.host.toLowerCase();
    final port = uri.hasPort
        ? uri.port
        : (scheme == 'https' ? 443 : 80);
    return '$scheme://$host:$port';
  }

  /// Default allowlisted origins for [LocalHlsCacheProxy] SSRF protection.
  static Set<String> get allowedMediaOrigins {
    final origins = <String>{};
    for (final raw in [mediaBaseUrl, apiBaseUrl]) {
      final uri = Uri.tryParse(raw);
      if (uri != null && uri.hasScheme && uri.host.isNotEmpty) {
        origins.add(normalizeOrigin(uri));
      }
    }
    return origins;
  }
}
