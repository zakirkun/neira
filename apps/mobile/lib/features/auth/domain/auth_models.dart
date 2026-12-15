import '../../../core/config/env_config.dart';
import '../../security/domain/security_models.dart';

class NeiraUser {
  const NeiraUser({
    required this.id,
    required this.username,
    required this.displayName,
    this.phone,
    this.email,
    this.bio,
    this.avatarUrl,
    this.isVerified = false,
    this.isPrivate = false,
    this.isFollowing = false,
    this.followersCount = 0,
    this.followingCount = 0,
    this.likesReceivedCount = 0,
    this.videosCount = 0,
  });

  final String id;
  final String username;
  final String displayName;
  final String? phone;
  final String? email;
  final String? bio;
  final String? avatarUrl;
  final bool isVerified;
  final bool isPrivate;
  final bool isFollowing;
  final int followersCount;
  final int followingCount;
  final int likesReceivedCount;
  final int videosCount;

  NeiraUser copyWith({
    String? username,
    String? displayName,
    String? phone,
    String? email,
    String? bio,
    String? avatarUrl,
    bool? isVerified,
    bool? isPrivate,
    bool? isFollowing,
    int? followersCount,
    int? followingCount,
    int? likesReceivedCount,
    int? videosCount,
  }) {
    return NeiraUser(
      id: id,
      username: username ?? this.username,
      displayName: displayName ?? this.displayName,
      phone: phone ?? this.phone,
      email: email ?? this.email,
      bio: bio ?? this.bio,
      avatarUrl: avatarUrl ?? this.avatarUrl,
      isVerified: isVerified ?? this.isVerified,
      isPrivate: isPrivate ?? this.isPrivate,
      isFollowing: isFollowing ?? this.isFollowing,
      followersCount: followersCount ?? this.followersCount,
      followingCount: followingCount ?? this.followingCount,
      likesReceivedCount: likesReceivedCount ?? this.likesReceivedCount,
      videosCount: videosCount ?? this.videosCount,
    );
  }

  factory NeiraUser.fromJson(Map<String, dynamic> json) {
    final rawAvatar = json['avatarUrl'] as String?;
    final resolvedAvatar = rawAvatar != null && rawAvatar.trim().isNotEmpty
        ? EnvConfig.resolveGatewayUrl(rawAvatar)
        : null;
    return NeiraUser(
      id: json['id'] as String,
      username: json['username'] as String,
      displayName: json['displayName'] as String? ?? json['username'] as String,
      phone: json['phone'] as String?,
      email: json['email'] as String?,
      bio: json['bio'] as String?,
      avatarUrl: resolvedAvatar,
      isVerified: json['isVerified'] as bool? ?? false,
      isPrivate: json['isPrivate'] as bool? ?? false,
      isFollowing: json['isFollowing'] as bool? ?? false,
      followersCount: (json['followersCount'] as num?)?.toInt() ?? 0,
      followingCount: (json['followingCount'] as num?)?.toInt() ?? 0,
      likesReceivedCount: (json['likesReceivedCount'] as num?)?.toInt() ?? 0,
      videosCount: (json['videosCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class OtpRequestResult {
  const OtpRequestResult({
    required this.phone,
    required this.expiresInSec,
    required this.resendCooldownSec,
    this.deliveryChannel = 'WHATSAPP',
  });

  final String phone;
  final int expiresInSec;
  final int resendCooldownSec;
  final String deliveryChannel;

  factory OtpRequestResult.fromJson(Map<String, dynamic> json) {
    return OtpRequestResult(
      phone: json['phone'] as String,
      expiresInSec: (json['expiresInSec'] as num?)?.toInt() ?? 300,
      resendCooldownSec:
          (json['resendAfterSec'] as num?)?.toInt() ??
          (json['resendCooldownSec'] as num?)?.toInt() ??
          60,
      deliveryChannel:
          json['channel'] as String? ??
          json['deliveryChannel'] as String? ??
          'WHATSAPP',
    );
  }
}

class OtpVerifyResult {
  const OtpVerifyResult({
    required this.phone,
    required this.otpVerificationToken,
    required this.expiresInSec,
  });

  final String phone;
  final String otpVerificationToken;
  final int expiresInSec;

  factory OtpVerifyResult.fromJson(Map<String, dynamic> json) {
    return OtpVerifyResult(
      phone: json['phone'] as String,
      otpVerificationToken: json['otpVerificationToken'] as String,
      expiresInSec: (json['expiresInSec'] as num?)?.toInt() ?? 900,
    );
  }
}

class GooglePrefillProfile {
  const GooglePrefillProfile({
    required this.email,
    required this.displayName,
    required this.googleSignupToken,
    this.avatarUrl,
  });

  final String email;
  final String displayName;
  final String googleSignupToken;
  final String? avatarUrl;
}

class GoogleSignInOutcome {
  const GoogleSignInOutcome({
    this.user,
    this.requiresOnboarding = false,
    this.prefill,
    this.twoFactorChallenge,
    this.cancelled = false,
  });

  final NeiraUser? user;
  final bool requiresOnboarding;
  final GooglePrefillProfile? prefill;
  final TwoFactorChallenge? twoFactorChallenge;
  final bool cancelled;

  bool get requiresTwoFactor => twoFactorChallenge != null;
}

class AuthState {
  const AuthState({
    this.user,
    this.isLoading = false,
    this.errorMessage,
  });

  final NeiraUser? user;
  final bool isLoading;
  final String? errorMessage;

  bool get isAuthenticated => user != null;

  AuthState copyWith({
    NeiraUser? user,
    bool clearUser = false,
    bool? isLoading,
    String? errorMessage,
    bool clearError = false,
  }) {
    return AuthState(
      user: clearUser ? null : (user ?? this.user),
      isLoading: isLoading ?? this.isLoading,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}
