class CaptchaChallengeData {
  const CaptchaChallengeData({
    required this.challengeId,
    required this.purpose,
    required this.imageDataUrl,
    required this.prompt,
    required this.expiresInSec,
  });

  final String challengeId;
  final String purpose;
  final String imageDataUrl;
  final String prompt;
  final int expiresInSec;

  factory CaptchaChallengeData.fromJson(Map<String, dynamic> json) {
    return CaptchaChallengeData(
      challengeId: json['challengeId'] as String,
      purpose: json['purpose'] as String? ?? 'REGISTER',
      imageDataUrl: json['imageDataUrl'] as String,
      prompt: json['prompt'] as String? ?? 'Enter the 5 characters shown',
      expiresInSec: (json['expiresInSec'] as num?)?.toInt() ?? 180,
    );
  }
}

class CaptchaVerifiedResult {
  const CaptchaVerifiedResult({
    required this.captchaToken,
    required this.purpose,
    required this.expiresInSec,
  });

  final String captchaToken;
  final String purpose;
  final int expiresInSec;

  factory CaptchaVerifiedResult.fromJson(Map<String, dynamic> json) {
    return CaptchaVerifiedResult(
      captchaToken: json['captchaToken'] as String,
      purpose: json['purpose'] as String? ?? 'REGISTER',
      expiresInSec: (json['expiresInSec'] as num?)?.toInt() ?? 300,
    );
  }
}

class ForgotPasswordRequestResult {
  const ForgotPasswordRequestResult({
    required this.resetToken,
    required this.phoneMasked,
    required this.expiresInSec,
    required this.resendAfterSec,
  });

  final String resetToken;
  final String phoneMasked;
  final int expiresInSec;
  final int resendAfterSec;

  factory ForgotPasswordRequestResult.fromJson(Map<String, dynamic> json) {
    return ForgotPasswordRequestResult(
      resetToken: json['resetToken'] as String? ?? '',
      phoneMasked: json['phoneMasked'] as String? ?? '',
      expiresInSec: (json['expiresInSec'] as num?)?.toInt() ?? 300,
      resendAfterSec: (json['resendAfterSec'] as num?)?.toInt() ?? 60,
    );
  }
}

class TwoFactorChallenge {
  const TwoFactorChallenge({
    required this.twoFactorChallengeToken,
    required this.availableMethods,
    required this.expiresInSec,
  });

  final String twoFactorChallengeToken;
  final List<String> availableMethods;
  final int expiresInSec;

  factory TwoFactorChallenge.fromJson(Map<String, dynamic> json) {
    return TwoFactorChallenge(
      twoFactorChallengeToken: json['twoFactorChallengeToken'] as String,
      availableMethods: (json['availableMethods'] as List<dynamic>? ?? const [])
          .map((e) => e.toString())
          .toList(growable: false),
      expiresInSec: (json['expiresInSec'] as num?)?.toInt() ?? 300,
    );
  }
}

class PasskeySummary {
  const PasskeySummary({
    required this.id,
    required this.credentialId,
    required this.deviceName,
    this.transports = const [],
    this.lastUsedAt,
    required this.createdAt,
  });

  final String id;
  final String credentialId;
  final String deviceName;
  final List<String> transports;
  final String? lastUsedAt;
  final String createdAt;

  factory PasskeySummary.fromJson(Map<String, dynamic> json) {
    return PasskeySummary(
      id: json['id'] as String,
      credentialId: json['credentialId'] as String,
      deviceName: json['deviceName'] as String? ?? 'Neira Passkey',
      transports: (json['transports'] as List<dynamic>? ?? const [])
          .map((e) => e.toString())
          .toList(growable: false),
      lastUsedAt: json['lastUsedAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class SecurityStatus {
  const SecurityStatus({
    required this.totpEnabled,
    required this.backupCodesRemaining,
    required this.passkeys,
  });

  final bool totpEnabled;
  final int backupCodesRemaining;
  final List<PasskeySummary> passkeys;

  factory SecurityStatus.fromJson(Map<String, dynamic> json) {
    final rawKeys = json['passkeys'] as List<dynamic>? ?? const [];
    return SecurityStatus(
      totpEnabled: json['totpEnabled'] as bool? ?? false,
      backupCodesRemaining: (json['backupCodesRemaining'] as num?)?.toInt() ?? 0,
      passkeys: rawKeys
          .whereType<Map<String, dynamic>>()
          .map(PasskeySummary.fromJson)
          .toList(growable: false),
    );
  }
}

class TotpSetupData {
  const TotpSetupData({
    required this.secret,
    required this.otpauthUri,
    required this.issuer,
    required this.accountName,
  });

  final String secret;
  final String otpauthUri;
  final String issuer;
  final String accountName;

  factory TotpSetupData.fromJson(Map<String, dynamic> json) {
    return TotpSetupData(
      secret: json['secret'] as String,
      otpauthUri: json['otpauthUri'] as String,
      issuer: json['issuer'] as String? ?? 'Neira',
      accountName: json['accountName'] as String? ?? '',
    );
  }
}
