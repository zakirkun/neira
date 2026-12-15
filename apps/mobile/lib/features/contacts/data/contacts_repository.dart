import 'package:dio/dio.dart';
import 'package:flutter_contacts/flutter_contacts.dart' as fc;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../domain/matched_contact_user.dart';
import 'phone_hash_util.dart';

class RawDeviceContact {
  const RawDeviceContact({
    required this.displayName,
    required this.phoneNumbers,
  });

  final String displayName;
  final List<String> phoneNumbers;
}

class DeviceContactsAccessResult {
  const DeviceContactsAccessResult({
    required this.granted,
    this.permanentlyDenied = false,
    this.contacts = const [],
  });

  final bool granted;
  final bool permanentlyDenied;
  final List<RawDeviceContact> contacts;
}

abstract class DeviceContactsSource {
  Future<DeviceContactsAccessResult> readContacts();
  Future<void> openSettings();
}

class FlutterContactsSource implements DeviceContactsSource {
  const FlutterContactsSource();

  @override
  Future<DeviceContactsAccessResult> readContacts() async {
    final status = await fc.FlutterContacts.permissions.request(
      fc.PermissionType.read,
    );
    final granted = status == fc.PermissionStatus.granted ||
        status == fc.PermissionStatus.limited;

    if (!granted) {
      return DeviceContactsAccessResult(
        granted: false,
        permanentlyDenied: status == fc.PermissionStatus.permanentlyDenied ||
            status == fc.PermissionStatus.restricted,
      );
    }

    final contacts = await fc.FlutterContacts.getAll(
      properties: const {fc.ContactProperty.phone},
    );

    final mapped = contacts
        .map(
          (c) => RawDeviceContact(
            displayName: (c.displayName ?? '').trim(),
            phoneNumbers: c.phones
                .map((p) => (p.normalizedNumber ?? p.number).trim())
                .where((n) => n.isNotEmpty)
                .toList(growable: false),
          ),
        )
        .where((c) => c.phoneNumbers.isNotEmpty)
        .toList(growable: false);

    return DeviceContactsAccessResult(granted: true, contacts: mapped);
  }

  @override
  Future<void> openSettings() {
    return fc.FlutterContacts.permissions.openSettings();
  }
}

class ContactsRepository {
  ContactsRepository({
    required this.dio,
    required this.deviceContactsSource,
  });

  final Dio dio;
  final DeviceContactsSource deviceContactsSource;

  /// Requests OS contact permission, hashes numbers locally with SHA-256,
  /// and matches them against `POST /api/v1/contacts/match`.
  Future<ContactDiscoveryResult> discoverFromDeviceContacts({
    String defaultCountryCode = '62',
  }) async {
    final access = await deviceContactsSource.readContacts();
    if (!access.granted) {
      return ContactDiscoveryResult(
        scannedCount: 0,
        matches: const [],
        permissionDenied: true,
        permanentlyDenied: access.permanentlyDenied,
      );
    }

    const maxTotalHashes = 2500;
    const batchSize = 500;
    final hashToContactName = <String, String>{};
    for (final contact in access.contacts) {
      for (final rawPhone in contact.phoneNumbers) {
        if (hashToContactName.length >= maxTotalHashes) break;
        try {
          final hash = hashPhoneForContactMatch(
            rawPhone,
            defaultCountryCode: defaultCountryCode,
          );
          hashToContactName.putIfAbsent(hash, () => contact.displayName);
        } on FormatException {
          // Skip short codes / non-E.164 service numbers
        }
      }
      if (hashToContactName.length >= maxTotalHashes) break;
    }

    if (hashToContactName.isEmpty) {
      return const ContactDiscoveryResult(scannedCount: 0, matches: []);
    }

    final allHashes = hashToContactName.keys.toList(growable: false);
    final matchesById = <String, MatchedContactUser>{};

    for (var start = 0; start < allHashes.length; start += batchSize) {
      final end = (start + batchSize > allHashes.length)
          ? allHashes.length
          : start + batchSize;
      final chunk = allHashes.sublist(start, end);

      final res = await dio.post<Map<String, dynamic>>(
        '/contacts/match',
        data: {'phoneHashes': chunk},
      );

      final rawList = (res.data?['data'] as List<dynamic>? ?? const []);
      for (final json in rawList.whereType<Map<String, dynamic>>()) {
        final hash = json['phoneHash'] as String? ?? '';
        final user = MatchedContactUser.fromJson(
          json,
          contactName: hashToContactName[hash],
        );
        matchesById.putIfAbsent(user.id, () => user);
      }
    }

    return ContactDiscoveryResult(
      scannedCount: hashToContactName.length,
      matches: matchesById.values.toList(growable: false),
    );
  }

  Future<bool> setFollowing({
    required String userId,
    required bool follow,
  }) async {
    if (follow) {
      await dio.post<Map<String, dynamic>>('/users/$userId/follow');
      return true;
    } else {
      await dio.delete<Map<String, dynamic>>('/users/$userId/follow');
      return false;
    }
  }

  Future<void> openAppPermissionSettings() =>
      deviceContactsSource.openSettings();
}

final deviceContactsSourceProvider = Provider<DeviceContactsSource>((ref) {
  return const FlutterContactsSource();
});

final contactsRepositoryProvider = Provider<ContactsRepository>((ref) {
  return ContactsRepository(
    dio: ref.watch(dioProvider),
    deviceContactsSource: ref.watch(deviceContactsSourceProvider),
  );
});
