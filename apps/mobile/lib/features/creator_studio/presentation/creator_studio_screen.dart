import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/neira_theme.dart';
import '../domain/studio_models.dart';
import 'studio_controller.dart';

class CreatorStudioScreen extends ConsumerStatefulWidget {
  const CreatorStudioScreen({super.key});

  @override
  ConsumerState<CreatorStudioScreen> createState() => _CreatorStudioScreenState();
}

class _CreatorStudioScreenState extends ConsumerState<CreatorStudioScreen> {
  final _captionController = TextEditingController();
  final _overlayTextController = TextEditingController();

  @override
  void dispose() {
    _captionController.dispose();
    _overlayTextController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final studio = ref.watch(studioControllerProvider);
    final controller = ref.read(studioControllerProvider.notifier);
    final project = studio.project;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Neira Studio'),
        actions: [
          TextButton.icon(
            onPressed: studio.isSavingDraft ? null : () => controller.saveDraft(),
            icon: const Icon(Icons.save_outlined, size: 18),
            label: Text('Drafts (${studio.drafts.length})'),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Camera / Pro Video Editor Preview Surface
            Container(
              height: 250,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(18),
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [
                    project.filterPreset.swatchColor.withValues(alpha: 0.45),
                    NeiraTheme.surfaceElevated,
                    NeiraTheme.obsidian,
                  ],
                ),
                border: Border.all(color: Colors.white12),
              ),
              child: Stack(
                children: [
                  Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.videocam_rounded, size: 48, color: Colors.white70),
                        const SizedBox(height: 8),
                        Text(
                          'Filter: ${project.filterPreset.label} · ${project.durationPreset.label}',
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          'camerawesome + pro_video_editor + ffmpeg_kit',
                          style: TextStyle(fontSize: 12, color: Colors.white54),
                        ),
                      ],
                    ),
                  ),
                  if (project.overlayText != null && project.overlayText!.isNotEmpty)
                    Positioned(
                      bottom: 18,
                      left: 16,
                      right: 16,
                      child: Center(
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                          decoration: BoxDecoration(
                            color: Colors.black54,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            project.overlayText!,
                            style: const TextStyle(fontWeight: FontWeight.bold),
                          ),
                        ),
                      ),
                    ),
                  // Active Sound Pill
                  Positioned(
                    top: 12,
                    left: 12,
                    right: 12,
                    child: Center(
                      child: InputChip(
                        avatar: const Icon(Icons.music_note_rounded, size: 16),
                        label: Text(project.soundTitle ?? 'Add Sound from Library'),
                        onPressed: () {
                          controller.selectSound(
                            soundId: 'sound-banda-demo',
                            title: 'Tifa Maluku Acoustic',
                          );
                        },
                        onDeleted: project.soundTitle != null ? controller.clearSound : null,
                      ),
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 16),

            // Duration Selector (15s | 60s | 3m)
            SegmentedButton<StudioDurationPreset>(
              segments: StudioDurationPreset.values
                  .map((p) => ButtonSegment(value: p, label: Text(p.label)))
                  .toList(),
              selected: {project.durationPreset},
              onSelectionChanged: (selection) => controller.setDurationPreset(selection.first),
            ),

            const SizedBox(height: 16),

            // Banda Neira Color Filter Strip
            const Text('Color Filter Presets', style: TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 8),
            SizedBox(
              height: 44,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: StudioFilterPreset.values.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (context, idx) {
                  final preset = StudioFilterPreset.values[idx];
                  final selected = project.filterPreset == preset;
                  return ChoiceChip(
                    avatar: CircleAvatar(backgroundColor: preset.swatchColor, radius: 7),
                    label: Text(preset.label),
                    selected: selected,
                    onSelected: (_) => controller.setFilterPreset(preset),
                  );
                },
              ),
            ),

            const SizedBox(height: 16),

            // Dual-Track Audio Mixer
            const Text('Multi-Track Audio Mix', style: TextStyle(fontWeight: FontWeight.w600)),
            Row(
              children: [
                const SizedBox(width: 96, child: Text('Original Audio', style: TextStyle(fontSize: 12))),
                Expanded(
                  child: Slider(
                    value: project.originalAudioVolume,
                    max: 1.5,
                    onChanged: (v) => controller.setAudioVolumes(original: v),
                  ),
                ),
                Text('${(project.originalAudioVolume * 100).round()}%'),
              ],
            ),
            Row(
              children: [
                const SizedBox(width: 96, child: Text('Added Sound', style: TextStyle(fontSize: 12))),
                Expanded(
                  child: Slider(
                    value: project.soundAudioVolume,
                    max: 1.5,
                    onChanged: (v) => controller.setAudioVolumes(sound: v),
                  ),
                ),
                Text('${(project.soundAudioVolume * 100).round()}%'),
              ],
            ),

            const SizedBox(height: 12),

            // Timed Text Overlay & Caption
            TextField(
              controller: _overlayTextController,
              onChanged: controller.setOverlayText,
              decoration: const InputDecoration(
                labelText: 'On-Video Text Overlay',
                hintText: 'e.g. Morning breeze in Banda Neira',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _captionController,
              maxLines: 2,
              onChanged: controller.setCaption,
              decoration: const InputDecoration(
                labelText: 'Caption & #hashtags',
                hintText: 'Share your story... #BandaNeira #Maluku',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),

            // Visibility Picker
            DropdownButtonFormField<String>(
              initialValue: project.visibility,
              decoration: const InputDecoration(
                labelText: 'Visibility',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(value: 'PUBLIC', child: Text('Public (Everyone)')),
                DropdownMenuItem(value: 'FOLLOWERS', child: Text('Followers Only')),
                DropdownMenuItem(value: 'PRIVATE', child: Text('Private (Only Me)')),
              ],
              onChanged: (v) {
                if (v != null) controller.setVisibility(v);
              },
            ),

            if (studio.statusMessage != null) ...[
              const SizedBox(height: 12),
              Text(
                studio.statusMessage!,
                style: const TextStyle(color: NeiraTheme.oceanTeal, fontSize: 13),
              ),
            ],

            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: studio.isSavingDraft ? null : () => controller.saveDraft(),
                    icon: const Icon(Icons.bookmark_add_outlined),
                    label: const Text('Save Draft'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () {
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text('Ready to export via FFmpeg and stream to Gateway Upload Proxy'),
                        ),
                      );
                    },
                    icon: const Icon(Icons.cloud_upload_outlined),
                    label: const Text('Publish'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
