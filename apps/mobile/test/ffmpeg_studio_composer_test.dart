import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/features/creator_studio/data/ffmpeg_studio_composer.dart';
import 'package:neira_mobile/features/creator_studio/domain/studio_models.dart';

void main() {
  test('FfmpegStudioComposer builds 9:16 trim + Banda Sunset color filter command', () {
    const composer = FfmpegStudioComposer();
    const project = StudioEditProject(
      filterPreset: StudioFilterPreset.bandaSunset,
      trimStartMs: 2500,
      trimEndMs: 12500,
      originalAudioVolume: 0.9,
    );

    final args = composer.buildExportArgs(
      project: project,
      inputVideoPath: '/tmp/raw.mp4',
      outputVideoPath: '/tmp/out.mp4',
    );

    expect(args, containsAllInOrder(['-ss', '2.500', '-t', '10.000']));
    expect(args.join(' '), contains('scale=1080:1920'));
    expect(args.join(' '), contains('saturation=1.28'));
    expect(args, contains('+faststart'));
  });

  test('FfmpegStudioComposer generates amix dual-track audio filter when external sound is set', () {
    const composer = FfmpegStudioComposer();
    const project = StudioEditProject(
      filterPreset: StudioFilterPreset.malukuOcean,
      localSoundPath: '/tmp/tifa.m4a',
      originalAudioVolume: 0.4,
      soundAudioVolume: 1.0,
    );

    final args = composer.buildExportArgs(
      project: project,
      inputVideoPath: '/tmp/raw.mp4',
      outputVideoPath: '/tmp/mixed.mp4',
    );

    final joined = args.join(' ');
    expect(joined, contains('-i /tmp/tifa.m4a'));
    expect(joined, contains('amix=inputs=2:duration=first'));
    expect(joined, contains('volume=0.40'));
    expect(joined, contains('volume=1.00'));
  });
}
