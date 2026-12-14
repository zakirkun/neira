import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../../creator_studio/presentation/studio_controller.dart';

class SoundDetailScreen extends ConsumerStatefulWidget {
  const SoundDetailScreen({
    super.key,
    required this.soundId,
    required this.title,
    this.artistName = 'Neira Creator',
  });

  final String soundId;
  final String title;
  final String artistName;

  @override
  ConsumerState<SoundDetailScreen> createState() => _SoundDetailScreenState();
}

class _SoundDetailScreenState extends ConsumerState<SoundDetailScreen> {
  bool _isSaved = false;
  bool _isPlayingPreview = false;

  static const _sampleWaveform = [
    0.25, 0.55, 0.80, 0.60, 0.95, 0.72, 0.40, 0.88,
    0.65, 0.50, 0.92, 0.76, 0.45, 0.68, 0.85, 0.38,
    0.58, 0.79, 0.62, 0.30,
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Sound')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                GestureDetector(
                  onTap: () => setState(() => _isPlayingPreview = !_isPlayingPreview),
                  child: Container(
                    width: 76,
                    height: 76,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(14),
                      gradient: const LinearGradient(
                        colors: [NeiraTheme.oceanTeal, NeiraTheme.spiceCoral],
                      ),
                    ),
                    child: Icon(
                      _isPlayingPreview ? Icons.pause_rounded : Icons.play_arrow_rounded,
                      size: 38,
                      color: Colors.white,
                    ),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        widget.title,
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                      ),
                      const SizedBox(height: 4),
                      Text(widget.artistName, style: const TextStyle(color: Colors.white60)),
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        onPressed: () => setState(() => _isSaved = !_isSaved),
                        icon: Icon(
                          _isSaved ? Icons.bookmark_rounded : Icons.bookmark_border_rounded,
                          size: 16,
                        ),
                        label: Text(_isSaved ? 'Saved to Sounds' : 'Add to Favorites'),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),
            // Waveform peak visualization
            SizedBox(
              height: 44,
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                crossAxisAlignment: CrossAxisAlignment.center,
                children: _sampleWaveform.map((peak) {
                  return Container(
                    width: 5,
                    height: (peak * 40).clamp(6, 40),
                    decoration: BoxDecoration(
                      color: _isPlayingPreview ? NeiraTheme.oceanTeal : Colors.white30,
                      borderRadius: BorderRadius.circular(4),
                    ),
                  );
                }).toList(),
              ),
            ),
            const Spacer(),
            FilledButton.icon(
              onPressed: () {
                ref.read(studioControllerProvider.notifier).selectSound(
                      soundId: widget.soundId,
                      title: widget.title,
                    );
                context.go('/create');
              },
              icon: const Icon(Icons.videocam_rounded),
              label: const Text('Use This Sound'),
            ),
          ],
        ),
      ),
    );
  }
}
