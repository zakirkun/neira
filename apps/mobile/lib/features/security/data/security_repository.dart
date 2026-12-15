import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/device_identity_service.dart';
import '../../../core/network/dio_client.dart';
import '../../auth/data/auth_repository.dart';
import '../../auth/domain/auth_models.dart';
import '../domain/security_models.dart';
import 'passkey_crypto_service.dart';

class SecurityRepository {
  SecurityRepository({
    required this.dio,
    required this.authRepository,
    required this.passkeyCrypto,
    this.deviceIdentity,
  });

  final Dio dio;
  final AuthRepository authRepository;
  final PasskeyCryptoService passkeyCrypto;
  final DeviceIdentityService? deviceIdentity;

  Future<SecurityStatus> getStatus() async {
    try {
      final res = await dio.get<Map<String, dynamic>>('/auth/security/status');
      return SecurityStatus.fromJson(res.data!['data'] as Map<String, dynamic>);
    } on DioException catch (e) {
      throw Exception(_extractError(e, 'Unable to load security settings'));
    }
  }

  Future<TotpSetupData> setupTotp() async {
    try {
      final res = await dio.post<Map<String, dynamic>>('/auth/2fa/setup');
      return TotpSetupData.fromJson(res.data!['data'] as Map<String, dynamic>);
    } on DioException catch (e) {
      throw Exception(_extractError(e, 'Unable to start 2FA setup'));
    }
  }

  Future<List<String>> enableTotp({required String code}) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/2fa/enable',
        data: {'code': code},
      );
      final data = res.data!['data'] as Map<String, dynamic>;
      return (data['backupCodes'] as List<dynamic>? ?? const [])
          .map((e) => e.toString())
          .toList(growable: false);
    } on DioException catch (e) {
      throw Exception(_extractError(e, 'Failed to verify 2FA authenticator code'));
    }
  }

  Future<void> disableTotp({
    required String password,
    required String code,
  }) async {
    try {
      await dio.post<Map<String, dynamic>>(
        '/auth/2fa/disable',
        data: {'password': password, 'code': code},
      );
    } on DioException catch (e) {
      throw Exception(_extractError(e, 'Failed to disable 2FA'));
    }
  }

  /// Registers a device-bound Ed25519 Passkey and commits the local private key ONLY
  /// after `/auth/passkeys/register/verify` succeeds on the server.
  Future<PasskeySummary> registerPasskey({
    String deviceName = 'Neira Mobile Passkey',
  }) async {
    try {
      final optRes = await dio.post<Map<String, dynamic>>(
        '/auth/passkeys/register/options',
      );
      final options = optRes.data!['data'] as Map<String, dynamic>;
      final challenge = options['challenge'] as String;
      final rp = options['rp'] as Map<String, dynamic>?;
      final rpId = rp?['id'] as String? ?? 'neira.app';

      final pending = await passkeyCrypto.prepareCredential(
        challenge: challenge,
        rpId: rpId,
      );

      final verifyRes = await dio.post<Map<String, dynamic>>(
        '/auth/passkeys/register/verify',
        data: {
          'credentialId': pending.payload.credentialId,
          'publicKeySpkiBase64': pending.payload.publicKeySpkiBase64,
          'clientDataJsonBase64': pending.payload.clientDataJsonBase64,
          'deviceName': deviceName,
          'transports': const ['internal'],
        },
      );

      // Persist local private key strictly AFTER server verification succeeds
      await passkeyCrypto.commitCredential(pending.record);

      return PasskeySummary.fromJson(
        verifyRes.data!['data'] as Map<String, dynamic>,
      );
    } on DioException catch (e) {
      throw Exception(_extractError(e, 'Failed to register Passkey'));
    }
  }

  Future<void> deletePasskey(
    String passkeyId, {
    String? credentialId,
  }) async {
    try {
      await dio.delete<Map<String, dynamic>>('/auth/passkeys/$passkeyId');
      if (credentialId != null && credentialId.isNotEmpty) {
        await passkeyCrypto.deleteLocalCredential(credentialId);
      }
    } on DioException catch (e) {
      throw Exception(_extractError(e, 'Failed to remove Passkey'));
    }
  }

  Future<NeiraUser> signInWithPasskey({String? identifier}) async {
    try {
      final trimmedId = identifier?.trim();
      final optRes = await dio.post<Map<String, dynamic>>(
        '/auth/passkeys/login/options',
        data: {
          // Omit short identifiers (< 3 chars) so Zod min(3) validation never rejects
          if (trimmedId != null && trimmedId.length >= 3)
            'identifier': trimmedId,
        },
      );
      final options = optRes.data!['data'] as Map<String, dynamic>;
      final challengeId = options['challengeId'] as String;
      final challenge = options['challenge'] as String;
      final rpId = options['rpId'] as String? ?? 'neira.app';
      final rawAllowed = options['allowCredentials'] as List<dynamic>? ?? const [];
      final allowedIds = rawAllowed
          .whereType<Map<String, dynamic>>()
          .map((e) => e['id']?.toString() ?? '')
          .where((id) => id.isNotEmpty)
          .toList(growable: false);

      final assertion = await passkeyCrypto.signAssertion(
        challenge: challenge,
        rpId: rpId,
        allowCredentialIds: allowedIds.isEmpty ? null : allowedIds,
      );

      final deviceMeta = <String, dynamic>{};
      if (deviceIdentity != null) {
        try {
          final identity = await deviceIdentity!.getOrCreateIdentity();
          final platform = deviceIdentity!.detectPlatform();
          deviceMeta['deviceId'] = identity.deviceId;
          deviceMeta['deviceName'] = 'Neira Mobile ($platform)';
          deviceMeta['platform'] = platform;
        } catch (_) {}
      }

      final verifyRes = await dio.post<Map<String, dynamic>>(
        '/auth/passkeys/login/verify',
        data: {
          'challengeId': challengeId,
          'credentialId': assertion.credentialId,
          'clientDataJsonBase64': assertion.clientDataJsonBase64,
          'authenticatorDataBase64': assertion.authenticatorDataBase64,
          'signatureBase64': assertion.signatureBase64,
          ...deviceMeta,
        },
      );
      return authRepository.persistAuthPayload(
        verifyRes.data!['data'] as Map<String, dynamic>,
      );
    } on DioException catch (e) {
      throw Exception(_extractError(e, 'Passkey sign-in failed'));
    }
  }

  String _extractError(DioException e, String fallback) {
    final body = e.response?.data;
    if (body is Map<String, dynamic>) {
      final err = body['error'];
      if (err is Map<String, dynamic> && err['message'] is String) {
        return err['message'] as String;
      }
      if (body['message'] is String) {
        return body['message'] as String;
      }
    }
    return e.message ?? fallback;
  }
}

final securityRepositoryProvider = Provider<SecurityRepository>((ref) {
  return SecurityRepository(
    dio: ref.watch(dioProvider),
    authRepository: ref.watch(authRepositoryProvider),
    passkeyCrypto: ref.watch(passkeyCryptoServiceProvider),
    deviceIdentity: ref.watch(deviceIdentityServiceProvider),
  );
});
