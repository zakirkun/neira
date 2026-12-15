import 'package:flutter/material.dart';

import '../data/ffmpeg_remix_composer.dart';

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
    this.placeId,
    this.placeName,
    this.remixType = 'NONE',
    this.parentVideoId,
    this.parentVideoPath,
    this.replyCommentId,
    this.duetLayout = DuetLayoutMode.sideBySide,
    this.stitchStartMs = 0,
    this.stitchEndMs = 3000,
    this.overlayText,
    this.caption = '',
    this.visibility = 'PUBLIC',
    this.allowComments = true,
    this.allowDuet = true,
    this.allowStitch = true,
    this.allowDownload = true,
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
  final String? placeId;
  final String? placeName;
  final String remixType; // NONE | DUET | STITCH | VIDEO_REPLY
  final String? parentVideoId;
  final String? parentVideoPath;
  final String? replyCommentId;
  final DuetLayoutMode duetLayout;
  final int stitchStartMs;
  final int stitchEndMs;
  final String? overlayText;
  final String caption;
  final String visibility;
  final bool allowComments;
  final bool allowDuet;
  final bool allowStitch;
  final bool allowDownload;

  bool get isRemix => remixType != 'NONE' && parentVideoId != null;

  StudioEditProject copyWith({
    String? draftId,
    bool clearDraftId = false,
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
    String? placeId,
    String? placeName,
    bool clearPlace = false,
    String? remixType,
    String? parentVideoId,
    String? parentVideoPath,
    String? replyCommentId,
    bool clearRemix = false,
    DuetLayoutMode? duetLayout,
    int? stitchStartMs,
    int? stitchEndMs,
    String? overlayText,
    String? caption,
    String? visibility,
    bool? allowComments,
    bool? allowDuet,
    bool? allowStitch,
    bool? allowDownload,
  }) {
    return StudioEditProject(
      draftId: clearDraftId ? null : (draftId ?? this.draftId),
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
      placeId: clearPlace ? null : (placeId ?? this.placeId),
      placeName: clearPlace ? null : (placeName ?? this.placeName),
      remixType: clearRemix ? 'NONE' : (remixType ?? this.remixType),
      parentVideoId: clearRemix ? null : (parentVideoId ?? this.parentVideoId),
      parentVideoPath:
          clearRemix ? null : (parentVideoPath ?? this.parentVideoPath),
      replyCommentId:
          clearRemix ? null : (replyCommentId ?? this.replyCommentId),
      duetLayout: duetLayout ?? this.duetLayout,
      stitchStartMs: stitchStartMs ?? this.stitchStartMs,
      stitchEndMs: stitchEndMs ?? this.stitchEndMs,
      overlayText: overlayText ?? this.overlayText,
      caption: caption ?? this.caption,
      visibility: visibility ?? this.visibility,
      allowComments: allowComments ?? this.allowComments,
      allowDuet: allowDuet ?? this.allowDuet,
      allowStitch: allowStitch ?? this.allowStitch,
      allowDownload: allowDownload ?? this.allowDownload,
    );
  }
}
