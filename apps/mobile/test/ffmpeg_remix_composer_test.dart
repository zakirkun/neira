import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/features/creator_studio/data/ffmpeg_remix_composer.dart';

void main() {
  test('FfmpegRemixComposer builds side-by-side, top-bottom, and PiP Duet filters', () {
    const composer = FfmpegRemixComposer();

    final side = composer.buildDuetArgs(
      parentVideoPath: '/tmp/parent.mp4',
      creatorVideoPath: '/tmp/creator.mp4',
      outputVideoPath: '/tmp/duet_side.mp4',
      layout: DuetLayoutMode.sideBySide,
    );
    expect(side.join(' '), contains('hstack=inputs=2'));
    expect(side.join(' '), contains('amix=inputs=2'));

    final topBottom = composer.buildDuetArgs(
      parentVideoPath: '/tmp/parent.mp4',
      creatorVideoPath: '/tmp/creator.mp4',
      outputVideoPath: '/tmp/duet_tb.mp4',
      layout: DuetLayoutMode.topBottom,
    );
    expect(topBottom.join(' '), contains('vstack=inputs=2'));

    final pip = composer.buildDuetArgs(
      parentVideoPath: '/tmp/parent.mp4',
      creatorVideoPath: '/tmp/creator.mp4',
      outputVideoPath: '/tmp/duet_pip.mp4',
      layout: DuetLayoutMode.reactPip,
    );
    expect(pip.join(' '), contains('overlay=W-w-36:96'));
  });

  test('FfmpegRemixComposer builds Stitch concat filter and enforces 1s-5s bounds', () {
    const composer = FfmpegRemixComposer();

    final stitch = composer.buildStitchArgs(
      parentVideoPath: '/tmp/parent.mp4',
      creatorVideoPath: '/tmp/creator.mp4',
      outputVideoPath: '/tmp/stitch.mp4',
      stitchStartMs: 1500,
      stitchEndMs: 5000,
    );
    expect(stitch, containsAllInOrder(['-ss', '1.500', '-t', '3.500']));
    expect(stitch.join(' '), contains('concat=n=2:v=1:a=1'));

    expect(
      () => composer.buildStitchArgs(
        parentVideoPath: '/tmp/parent.mp4',
        creatorVideoPath: '/tmp/creator.mp4',
        outputVideoPath: '/tmp/bad.mp4',
        stitchStartMs: 0,
        stitchEndMs: 6500,
      ),
      throwsArgumentError,
    );
  });
}
