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
}
