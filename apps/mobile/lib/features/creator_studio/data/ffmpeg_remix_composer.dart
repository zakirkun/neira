import 'package:ffmpeg_kit_flutter_new/ffmpeg_kit.dart';
import 'package:ffmpeg_kit_flutter_new/return_code.dart';

enum DuetLayoutMode {
  sideBySide('SIDE_BY_SIDE', 'Side by Side'),
  topBottom('TOP_BOTTOM', 'Top & Bottom'),
  reactPip('REACT_PIP', 'React PiP');

  const DuetLayoutMode(this.apiValue, this.label);
  final String apiValue;
  final String label;
}

/// On-device FFmpeg compositor (`ffmpeg_kit_flutter_new`) for Duets and Stitches.
class FfmpegRemixComposer {
  const FfmpegRemixComposer();

  static const int stitchMinMs = 1000;
  static const int stitchMaxMs = 5000;

  /// Builds FFmpeg arguments to composite a 9:16 Duet (`1080x1920`) with synchronized audio mix.
  List<String> buildDuetArgs({
    required String parentVideoPath,
    required String creatorVideoPath,
    required String outputVideoPath,
    DuetLayoutMode layout = DuetLayoutMode.sideBySide,
  }) {
    final String videoFilter;
    switch (layout) {
      case DuetLayoutMode.sideBySide:
        videoFilter =
            '[0:v]scale=540:1920:force_original_aspect_ratio=increase,crop=540:1920,setsar=1[v0];'
            '[1:v]scale=540:1920:force_original_aspect_ratio=increase,crop=540:1920,setsar=1[v1];'
            '[v0][v1]hstack=inputs=2[vout]';
      case DuetLayoutMode.topBottom:
        videoFilter =
            '[0:v]scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960,setsar=1[v0];'
            '[1:v]scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960,setsar=1[v1];'
            '[v0][v1]vstack=inputs=2[vout]';
      case DuetLayoutMode.reactPip:
        videoFilter =
            '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[bg];'
            '[1:v]scale=320:568:force_original_aspect_ratio=increase,crop=320:568,setsar=1[pip];'
            '[bg][pip]overlay=W-w-36:96[vout]';
    }

    final filterComplex =
        '$videoFilter;[0:a][1:a]amix=inputs=2:duration=shortest:dropout_transition=2[aout]';

    return [
      '-y',
      '-i',
      parentVideoPath,
      '-i',
      creatorVideoPath,
      '-filter_complex',
      filterComplex,
      '-map',
      '[vout]',
      '-map',
      '[aout]',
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
    ];
  }

  /// Builds FFmpeg arguments to trim 1s–5s from [parentVideoPath] and concatenate
  /// seamlessly with [creatorVideoPath].
  List<String> buildStitchArgs({
    required String parentVideoPath,
    required String creatorVideoPath,
    required String outputVideoPath,
    required int stitchStartMs,
    required int stitchEndMs,
  }) {
    final clipMs = stitchEndMs - stitchStartMs;
    if (stitchStartMs < 0 || clipMs < stitchMinMs || clipMs > stitchMaxMs) {
      throw ArgumentError(
        'Stitch duration must be between ${stitchMinMs}ms and ${stitchMaxMs}ms (got ${clipMs}ms)',
      );
    }

    final startSec = (stitchStartMs / 1000).toStringAsFixed(3);
    final durationSec = (clipMs / 1000).toStringAsFixed(3);

    const filterComplex =
        '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1[v0];'
        '[1:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1[v1];'
        '[0:a]aresample=44100,aformat=channel_layouts=stereo[a0];'
        '[1:a]aresample=44100,aformat=channel_layouts=stereo[a1];'
        '[v0][a0][v1][a1]concat=n=2:v=1:a=1[vout][aout]';

    return [
      '-y',
      '-ss',
      startSec,
      '-t',
      durationSec,
      '-i',
      parentVideoPath,
      '-i',
      creatorVideoPath,
      '-filter_complex',
      filterComplex,
      '-map',
      '[vout]',
      '-map',
      '[aout]',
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
    ];
  }

  Future<void> executeArgs(List<String> args) async {
    final session = await FFmpegKit.executeWithArguments(args);
    final rc = await session.getReturnCode();
    if (!ReturnCode.isSuccess(rc)) {
      final logs = await session.getOutput();
      throw StateError('FFmpeg remix composition failed: ${logs ?? "unknown error"}');
    }
  }
}
