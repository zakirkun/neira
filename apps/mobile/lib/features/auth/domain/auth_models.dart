class NeiraUser {
  const NeiraUser({
    required this.id,
    required this.username,
    required this.displayName,
    this.phone,
    this.bio,
    this.avatarUrl,
    this.isVerified = false,
    this.followersCount = 0,
    this.followingCount = 0,
    this.likesReceivedCount = 0,
  });

  final String id;
  final String username;
  final String displayName;
  final String? phone;
  final String? bio;
  final String? avatarUrl;
  final bool isVerified;
  final int followersCount;
  final int followingCount;
  final int likesReceivedCount;

  factory NeiraUser.fromJson(Map<String, dynamic> json) {
    return NeiraUser(
      id: json['id'] as String,
      username: json['username'] as String,
      displayName: json['displayName'] as String? ?? json['username'] as String,
      phone: json['phone'] as String?,
      bio: json['bio'] as String?,
      avatarUrl: json['avatarUrl'] as String?,
      isVerified: json['isVerified'] as bool? ?? false,
      followersCount: (json['followersCount'] as num?)?.toInt() ?? 0,
      followingCount: (json['followingCount'] as num?)?.toInt() ?? 0,
      likesReceivedCount: (json['likesReceivedCount'] as num?)?.toInt() ?? 0,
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
    this.cancelled = false,
  });

  final NeiraUser? user;
  final bool requiresOnboarding;
  final GooglePrefillProfile? prefill;
  final bool cancelled;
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
