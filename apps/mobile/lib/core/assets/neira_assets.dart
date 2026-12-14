import 'package:flutter/material.dart';

import '../theme/neira_theme.dart';

class NeiraAssets {
  const NeiraAssets._();

  static const String logo = 'assets/images/neira_logo.jpg';
  static const String splashHero = 'assets/images/illustration_splash_hero.jpg';
  static const String securityShield =
      'assets/images/illustration_security_shield.jpg';
  static const String contactsFriends =
      'assets/images/illustration_contacts_friends.jpg';
}

class NeiraBrandLogo extends StatelessWidget {
  const NeiraBrandLogo({
    super.key,
    this.size = 76,
    this.borderRadius = 22,
  });

  final double size;
  final double borderRadius;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(borderRadius),
        boxShadow: [
          BoxShadow(
            color: NeiraTheme.oceanTeal.withValues(alpha: 0.3),
            blurRadius: 24,
            spreadRadius: 1,
          ),
        ],
        border: Border.all(
          color: NeiraTheme.oceanTeal.withValues(alpha: 0.45),
          width: 1.4,
        ),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(borderRadius - 1),
        child: Image.asset(
          NeiraAssets.logo,
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => Container(
            color: NeiraTheme.surfaceElevated,
            alignment: Alignment.center,
            child: const Icon(
              Icons.play_circle_fill_rounded,
              color: NeiraTheme.oceanTeal,
              size: 40,
            ),
          ),
        ),
      ),
    );
  }
}

class NeiraIllustrationBanner extends StatelessWidget {
  const NeiraIllustrationBanner({
    super.key,
    required this.assetPath,
    this.height = 148,
    this.borderRadius = 18,
  });

  final String assetPath;
  final double height;
  final double borderRadius;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(borderRadius),
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: Stack(
          fit: StackFit.expand,
          children: [
            Image.asset(
              assetPath,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => Container(
                color: NeiraTheme.surfaceElevated,
                alignment: Alignment.center,
                child: const Icon(
                  Icons.auto_awesome_rounded,
                  color: NeiraTheme.oceanTeal,
                  size: 42,
                ),
              ),
            ),
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [
                    Colors.transparent,
                    NeiraTheme.obsidian.withValues(alpha: 0.65),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
