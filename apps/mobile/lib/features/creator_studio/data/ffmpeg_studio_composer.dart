import 'package:ffmpeg_kit_flutter_new/ffmpeg_kit.dart';
import 'package:ffmpeg_kit_flutter_new/return_code.dart';

import '../domain/studio_models.dart';

/// Builds and executes on-device FFmpeg composition commands (`ffmpeg_kit_flutter_new`)
/// for trimming, 9:16 normalization, Banda Neira color filters, and dual-track audio mixing.
class FfmpegStudioComposer {
  const FfmpegStudioComposer();

  /// Constructs a deterministic FFmpeg argument list ready for on-device execution.
  List<String> buildExportArgs({
    required StudioEditProject project,
    required String inputVideoPath,
    required String outputVideoPath,
  }) {
    final startSec = (project.trimStartMs / 1000).clamp(0, 180).toStringAsFixed(3);
    final durationMs = (project.trimEndMs - project.trimStartMs).clamp(1000, 180000);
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

    // Video filter graph: normalize 9:16 portrait + optional color filter preset
    final vfChain = <String>[
      'scale=1080:1920:force_original_aspect_ratio=increase',
      'crop=1080:1920',
      if (project.filterPreset.ffmpegFilter != null) project.filterPreset.ffmpegFilter!,
    ];

    if (hasExternalSound) {
      final origVol = project.originalAudioVolume.clamp(0.0, 2.0).toStringAsFixed(2);
      final sndVol = project.soundAudioVolume.clamp(0.0, 2.0).toStringAsFixed(2);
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
    } else {
      args.addAll([
        '-vf',
        vfChain.join(','),
        '-af',
        'volume=${project.originalAudioVolume.clamp(0.0, 2.0).toStringAsFixed(2)}',
      ]);
    }

    args.addAll([
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      outputVideoPath,
    ]);

    return args;
  }

  /// Executes the composition command on device via `ffmpeg_kit_flutter_new`.
  Future<void> exportVideo({
    required StudioEditProject project,
    required String inputVideoPath,
    required String outputVideoPath,
  }) async {
    final args = buildExportArgs(
      project: project,
      inputVideoPath: inputVideoPath,
      outputVideoPath: outputVideoPath,
    );
    final session = await FFmpegKit.executeWithArguments(args);
    final returnCode = await session.getReturnCode();
    if (!ReturnCode.isSuccess(returnCode)) {
      final logs = await session.getOutput();
      throw StateError('FFmpeg studio export failed: ${logs ?? "unknown error"}');
    }
  }
}
