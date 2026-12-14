import 'package:flutter/material.dart';

enum StudioDurationPreset {
  s15(15, '15s'),
  s60(60, '60s'),
  s180(180, '3m');

  const StudioDurationPreset(this.seconds, this.label);
  final int seconds;
  final String label;
}

enum StudioFilterPreset {
  none('Original', Color(0xFF475569), null),
  bandaSunset(
    'Banda Sunset',
    Color(0xFFE07A5F),
    'eq=contrast=1.08:brightness=0.03:saturation=1.28,colorbalance=rs=0.06:bs=-0.05',
  ),
  malukuOcean(
    'Maluku Ocean',
    Color(0xFF0EA5A4),
    'eq=contrast=1.05:saturation=1.20,colorbalance=gs=0.04:bs=0.08',
  ),
  spiceWarmth(
    'Spice Warmth',
    Color(0xFFD97706),
    'eq=contrast=1.10:saturation=1.15:gamma=1.04,colorbalance=rs=0.08:gs=0.03:bs=-0.06',
  ),
  volcanicMono(
    'Volcanic Mono',
    Color(0xFF94A3B8),
    'hue=s=0,eq=contrast=1.18:brightness=-0.02',
  );

  const StudioFilterPreset(this.label, this.swatchColor, this.ffmpegFilter);
  final String label;
  final Color swatchColor;
  final String? ffmpegFilter;

  static StudioFilterPreset fromName(String raw) {
    return StudioFilterPreset.values.firstWhere(
      (f) => f.name == raw,
      orElse: () => StudioFilterPreset.none,
    );
  }
}

class StudioEditProject {
  const StudioEditProject({
    this.draftId,
    this.localVideoPath,
    this.durationPreset = StudioDurationPreset.s15,
    this.filterPreset = StudioFilterPreset.none,
    this.trimStartMs = 0,
    this.trimEndMs = 15000,
    this.originalAudioVolume = 1.0,
    this.soundAudioVolume = 0.8,
    this.soundId,
    this.soundTitle,
    this.localSoundPath,
    this.overlayText,
    this.caption = '',
    this.visibility = 'PUBLIC',
  });

  final String? draftId;
  final String? localVideoPath;
  final StudioDurationPreset durationPreset;
  final StudioFilterPreset filterPreset;
  final int trimStartMs;
  final int trimEndMs;
  final double originalAudioVolume;
  final double soundAudioVolume;
  final String? soundId;
  final String? soundTitle;
  final String? localSoundPath;
  final String? overlayText;
  final String caption;
  final String visibility;

  StudioEditProject copyWith({
    String? draftId,
    String? localVideoPath,
    StudioDurationPreset? durationPreset,
    StudioFilterPreset? filterPreset,
    int? trimStartMs,
    int? trimEndMs,
    double? originalAudioVolume,
    double? soundAudioVolume,
    String? soundId,
    String? soundTitle,
    String? localSoundPath,
    bool clearSound = false,
    String? overlayText,
    String? caption,
    String? visibility,
  }) {
    return StudioEditProject(
      draftId: draftId ?? this.draftId,
      localVideoPath: localVideoPath ?? this.localVideoPath,
      durationPreset: durationPreset ?? this.durationPreset,
      filterPreset: filterPreset ?? this.filterPreset,
      trimStartMs: trimStartMs ?? this.trimStartMs,
      trimEndMs: trimEndMs ?? this.trimEndMs,
      originalAudioVolume: originalAudioVolume ?? this.originalAudioVolume,
      soundAudioVolume: soundAudioVolume ?? this.soundAudioVolume,
      soundId: clearSound ? null : (soundId ?? this.soundId),
      soundTitle: clearSound ? null : (soundTitle ?? this.soundTitle),
      localSoundPath: clearSound ? null : (localSoundPath ?? this.localSoundPath),
      overlayText: overlayText ?? this.overlayText,
      caption: caption ?? this.caption,
      visibility: visibility ?? this.visibility,
    );
  }
}
