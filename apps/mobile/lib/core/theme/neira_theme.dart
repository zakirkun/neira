import 'package:flutter/material.dart';

/// Banda Neira inspired visual palette:
/// Deep volcanic obsidian canvas, oceanic teal primary, and spice-coral accents.
class NeiraTheme {
  const NeiraTheme._();

  static const Color obsidian = Color(0xFF0B1117);
  static const Color surfaceElevated = Color(0xFF131D27);
  static const Color oceanTeal = Color(0xFF0EA5A4);
  static const Color spiceCoral = Color(0xFFE07A5F);
  static const Color warmSand = Color(0xFFF1F5F9);
  static const Color mutedSlate = Color(0xFF94A3B8);

  static ThemeData get dark {
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: obsidian,
      colorScheme: const ColorScheme.dark(
        primary: oceanTeal,
        secondary: spiceCoral,
        surface: surfaceElevated,
        onPrimary: Color(0xFF042F2E),
        onSecondary: Colors.white,
        onSurface: warmSand,
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: Colors.transparent,
        elevation: 0,
        centerTitle: true,
        foregroundColor: warmSand,
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: obsidian,
        indicatorColor: oceanTeal.withValues(alpha: 0.18),
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final isSelected = states.contains(WidgetState.selected);
          return TextStyle(
            fontSize: 11,
            fontWeight: isSelected ? FontWeight.w600 : FontWeight.w400,
            color: isSelected ? warmSand : mutedSlate,
          );
        }),
      ),
    );
  }
}
