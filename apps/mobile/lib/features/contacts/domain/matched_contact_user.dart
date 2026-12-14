class MatchedContactUser {
  const MatchedContactUser({
    required this.id,
    required this.username,
    required this.displayName,
    required this.phoneHash,
    this.avatarUrl,
    this.isVerified = false,
    this.isFollowing = false,
    this.contactName,
  });

  final String id;
  final String username;
  final String displayName;
  final String phoneHash;
  final String? avatarUrl;
  final bool isVerified;
  final bool isFollowing;
  final String? contactName;

  factory MatchedContactUser.fromJson(
    Map<String, dynamic> json, {
    String? contactName,
  }) {
    return MatchedContactUser(
      id: json['id'] as String,
      username: json['username'] as String,
      displayName:
          json['displayName'] as String? ?? json['username'] as String,
      phoneHash: json['phoneHash'] as String? ?? '',
      avatarUrl: json['avatarUrl'] as String?,
      isVerified: json['isVerified'] as bool? ?? false,
      isFollowing: json['isFollowing'] as bool? ?? false,
      contactName: contactName,
    );
  }

  MatchedContactUser copyWith({
    bool? isFollowing,
    String? contactName,
  }) {
    return MatchedContactUser(
      id: id,
      username: username,
      displayName: displayName,
      phoneHash: phoneHash,
      avatarUrl: avatarUrl,
      isVerified: isVerified,
      isFollowing: isFollowing ?? this.isFollowing,
      contactName: contactName ?? this.contactName,
    );
  }
}

class ContactDiscoveryResult {
  const ContactDiscoveryResult({
    required this.scannedCount,
    required this.matches,
    this.permissionDenied = false,
    this.permanentlyDenied = false,
  });

  final int scannedCount;
  final List<MatchedContactUser> matches;
  final bool permissionDenied;
  final bool permanentlyDenied;
}
