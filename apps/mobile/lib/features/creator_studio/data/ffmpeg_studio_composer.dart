import 'package:ffmpeg_kit_flutter_new/ffmpeg_kit.dart';
import 'package:ffmpeg_kit_flutter_new/return_code.dart';

import '../domain/studio_models.dart';

/// Builds and executes on-device FFmpeg composition commands (`ffmpeg_kit_flutter_new`)
/// for trimming, 9:16 normalization, Banda Neira color filters, on-video text overlays,
/// and dual-track audio mixing (including silent-video inputs).
class FfmpegStudioComposer {
  const FfmpegStudioComposer();

  /// Escapes arbitrary user text for FFmpeg `drawtext` filter safety.
  static String escapeDrawtext(String raw) {
    return raw
        .trim()
        .replaceAll(r'\', r'\\')
        .replaceAll("'", r"\'")
        .replaceAll(':', r'\:')
        .replaceAll('%', r'\%')
        .replaceAll('\r', ' ')
        .replaceAll('\n', ' ');
  }

  /// Constructs a deterministic FFmpeg argument list ready for on-device execution.
  List<String> buildExportArgs({
    required StudioEditProject project,
    required String inputVideoPath,
    required String outputVideoPath,
    bool inputHasAudio = true,
  }) {
    final startSec =
        (project.trimStartMs / 1000).clamp(0, 180).toStringAsFixed(3);
    final durationMs =
        (project.trimEndMs - project.trimStartMs).clamp(1000, 180000);
    final durationSec = (durationMs / 1000).toStringAsFixed(3);

    final args = <String>[
      '-y',
      '-ss',
      startSec,
      '-t',
      durationSec,
      '-i',
      inputVideoPath,
    ];

    final hasExternalSound =
        project.localSoundPath != null && project.localSoundPath!.isNotEmpty;
    if (hasExternalSound) {
      args.addAll(['-i', project.localSoundPath!]);
    }

    // Video filter graph: normalize 9:16 portrait + optional color filter + optional text overlay
    final vfChain = <String>[
      'scale=1080:1920:force_original_aspect_ratio=increase',
      'crop=1080:1920',
      if (project.filterPreset.ffmpegFilter != null)
        project.filterPreset.ffmpegFilter!,
      if (project.overlayText != null && project.overlayText!.trim().isNotEmpty)
        "drawtext=text='${escapeDrawtext(project.overlayText!)}':"
            'fontcolor=white:fontsize=46:box=1:boxcolor=black@0.55:'
            'boxborderw=14:x=(w-text_w)/2:y=h-240',
    ];

    final origVol =
        project.originalAudioVolume.clamp(0.0, 2.0).toStringAsFixed(2);
    final sndVol = project.soundAudioVolume.clamp(0.0, 2.0).toStringAsFixed(2);

    if (hasExternalSound && inputHasAudio) {
      final filterComplex =
          '[0:v]${vfChain.join(',')}[vout];'
          '[0:a]volume=$origVol[a0];'
          '[1:a]volume=$sndVol[a1];'
          '[a0][a1]amix=inputs=2:duration=first:dropout_transition=2[aout]';

      args.addAll([
        '-filter_complex',
        filterComplex,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
      ]);
    } else if (hasExternalSound && !inputHasAudio) {
      final filterComplex =
          '[0:v]${vfChain.join(',')}[vout];'
          '[1:a]volume=$sndVol[aout]';

      args.addAll([
        '-filter_complex',
        filterComplex,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-shortest',
      ]);
    } else if (inputHasAudio) {
      args.addAll([
        '-vf',
        vfChain.join(','),
        '-af',
        'volume=$origVol',
      ]);
    } else {
      args.addAll([
        '-vf',
        vfChain.join(','),
        '-an',
      ]);
    }

    args.addAll([
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      if (inputHasAudio || hasExternalSound) ...[
        '-c:a',
        'aac',
        '-b:a',
        '128k',
      ],
      '-movflags',
      '+faststart',
      outputVideoPath,
    ]);

    return args;
  }

  /// Executes the composition command on device via `ffmpeg_kit_flutter_new`.
  /// Automatically falls back to silent-input mode (`inputHasAudio: false`) if the
  /// first pass fails due to a missing audio stream on the source clip.
  Future<void> exportVideo({
    required StudioEditProject project,
    required String inputVideoPath,
    required String outputVideoPath,
  }) async {
    final args = buildExportArgs(
      project: project,
      inputVideoPath: inputVideoPath,
      outputVideoPath: outputVideoPath,
      inputHasAudio: true,
    );
    final session = await FFmpegKit.executeWithArguments(args);
    final returnCode = await session.getReturnCode();
    if (ReturnCode.isSuccess(returnCode)) return;

    final logs = await session.getOutput() ?? '';
    if (logs.contains('Stream specifier') ||
        logs.contains('matches no streams') ||
        logs.contains('does not contain any stream')) {
      final silentArgs = buildExportArgs(
        project: project,
        inputVideoPath: inputVideoPath,
        outputVideoPath: outputVideoPath,
        inputHasAudio: false,
      );
      final retrySession = await FFmpegKit.executeWithArguments(silentArgs);
      final retryCode = await retrySession.getReturnCode();
      if (ReturnCode.isSuccess(retryCode)) return;
      final retryLogs = await retrySession.getOutput();
      throw StateError(
        'FFmpeg studio export failed: ${retryLogs ?? "unknown error"}',
      );
    }

    throw StateError('FFmpeg studio export failed: $logs');
  }
}
