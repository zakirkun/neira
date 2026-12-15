import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/features/creator_studio/data/ffmpeg_studio_composer.dart';
import 'package:neira_mobile/features/creator_studio/domain/studio_models.dart';

void main() {
  test('FfmpegStudioComposer builds 9:16 trim + Banda Sunset color filter + escaped drawtext overlay', () {
    const composer = FfmpegStudioComposer();
    const project = StudioEditProject(
      filterPreset: StudioFilterPreset.bandaSunset,
      trimStartMs: 2500,
      trimEndMs: 12500,
      originalAudioVolume: 0.9,
      overlayText: "Sunset at Fort Belgica: 100% pure!",
    );

    final args = composer.buildExportArgs(
      project: project,
      inputVideoPath: '/tmp/raw.mp4',
      outputVideoPath: '/tmp/out.mp4',
    );

    final joined = args.join(' ');
    expect(args, containsAllInOrder(['-ss', '2.500', '-t', '10.000']));
    expect(joined, contains('scale=1080:1920'));
    expect(joined, contains('saturation=1.28'));
    expect(joined, contains(r'drawtext=text='));
    expect(joined, contains(r'100\% pure!'));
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

  test('FfmpegStudioComposer handles silent video clips without referencing [0:a]', () {
    const composer = FfmpegStudioComposer();
    const project = StudioEditProject(
      localSoundPath: '/tmp/tifa.m4a',
      soundAudioVolume: 0.85,
    );

    final args = composer.buildExportArgs(
      project: project,
      inputVideoPath: '/tmp/silent.mp4',
      outputVideoPath: '/tmp/out.mp4',
      inputHasAudio: false,
    );

    final joined = args.join(' ');
    expect(joined, isNot(contains('[0:a]')));
    expect(joined, contains('[1:a]volume=0.85[aout]'));

    final pureSilentArgs = composer.buildExportArgs(
      project: const StudioEditProject(),
      inputVideoPath: '/tmp/silent.mp4',
      outputVideoPath: '/tmp/out_silent.mp4',
      inputHasAudio: false,
    );
    expect(pureSilentArgs, contains('-an'));
  });
}
