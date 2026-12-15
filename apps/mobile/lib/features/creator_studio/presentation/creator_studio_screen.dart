import 'dart:io';

import 'package:camerawesome/camerawesome_plugin.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../../../core/theme/neira_theme.dart';
import '../../discovery/data/places_repository.dart';
import '../../discovery/domain/place_models.dart';
import '../../sounds/data/sounds_repository.dart';
import '../data/ffmpeg_remix_composer.dart';
import '../domain/studio_models.dart';
import 'studio_controller.dart';

class CreatorStudioScreen extends ConsumerStatefulWidget {
  const CreatorStudioScreen({
    super.key,
    this.initialSoundId,
    this.initialSoundTitle,
    this.initialPlaceId,
    this.initialPlaceName,
    this.initialRemixType,
    this.initialParentVideoId,
    this.initialReplyCommentId,
  });

  final String? initialSoundId;
  final String? initialSoundTitle;
  final String? initialPlaceId;
  final String? initialPlaceName;
  final String? initialRemixType;
  final String? initialParentVideoId;
  final String? initialReplyCommentId;

  @override
  ConsumerState<CreatorStudioScreen> createState() =>
      _CreatorStudioScreenState();
}

class _CreatorStudioScreenState extends ConsumerState<CreatorStudioScreen> {
  final _captionController = TextEditingController();
  final _overlayTextController = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final ctrl = ref.read(studioControllerProvider.notifier);
      ctrl.loadDrafts();
      _applyIncomingQueryParams(ctrl);
      final proj = ref.read(studioControllerProvider).project;
      if (_captionController.text.isEmpty && proj.caption.isNotEmpty) {
        _captionController.text = proj.caption;
      }
      if (_overlayTextController.text.isEmpty &&
          (proj.overlayText?.isNotEmpty ?? false)) {
        _overlayTextController.text = proj.overlayText!;
      }
    });
  }

  @override
  void didUpdateWidget(covariant CreatorStudioScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialSoundId != widget.initialSoundId ||
        oldWidget.initialPlaceId != widget.initialPlaceId ||
        oldWidget.initialRemixType != widget.initialRemixType ||
        oldWidget.initialParentVideoId != widget.initialParentVideoId) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        _applyIncomingQueryParams(ref.read(studioControllerProvider.notifier));
      });
    }
  }

  void _applyIncomingQueryParams(StudioController ctrl) {
    if (widget.initialSoundId != null && widget.initialSoundId!.isNotEmpty) {
      ctrl.selectSound(
        soundId: widget.initialSoundId!,
        title: widget.initialSoundTitle ?? 'Selected Sound',
      );
    }
    if (widget.initialPlaceId != null && widget.initialPlaceId!.isNotEmpty) {
      ctrl.selectPlace(
        placeId: widget.initialPlaceId!,
        placeName: widget.initialPlaceName ?? 'Banda Neira',
      );
    }
    if (widget.initialRemixType != null &&
        widget.initialRemixType!.isNotEmpty &&
        widget.initialRemixType != 'NONE') {
      ctrl.setRemixMode(
        remixType: widget.initialRemixType!,
        parentVideoId: widget.initialParentVideoId,
        replyCommentId: widget.initialReplyCommentId,
      );
    }
  }

  @override
  void dispose() {
    _captionController.dispose();
    _overlayTextController.dispose();
    super.dispose();
  }

  Future<void> _openCameraRecorder() async {
    final capturedPath = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => const _StudioCameraCapturePage(),
      ),
    );
    if (capturedPath != null && capturedPath.isNotEmpty && mounted) {
      ref.read(studioControllerProvider.notifier).setLocalVideoPath(capturedPath);
    }
  }

  Future<void> _openLocalPathDialog() async {
    final pathCtrl = TextEditingController(
      text: ref.read(studioControllerProvider).project.localVideoPath ?? '',
    );
    final selected = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Select Local Video File'),
        content: TextField(
          controller: pathCtrl,
          decoration: const InputDecoration(
            labelText: 'Absolute MP4 / MOV File Path',
            hintText: '/storage/emulated/0/Movies/clip.mp4',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(pathCtrl.text.trim()),
            child: const Text('Use Clip'),
          ),
        ],
      ),
    );
    pathCtrl.dispose();
    if (selected != null && selected.isNotEmpty && mounted) {
      ref.read(studioControllerProvider.notifier).setLocalVideoPath(selected);
    }
  }

  Future<void> _openSoundPicker() async {
    final picked = await showModalBottomSheet<SoundItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: NeiraTheme.surfaceElevated,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => const _SoundPickerSheet(),
    );
    if (picked != null && mounted) {
      ref.read(studioControllerProvider.notifier).selectSound(
            soundId: picked.id,
            title: picked.title,
          );
    }
  }

  Future<void> _openPlacePicker() async {
    final picked = await showModalBottomSheet<PlaceItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: NeiraTheme.surfaceElevated,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => const _PlacePickerSheet(),
    );
    if (picked != null && mounted) {
      ref.read(studioControllerProvider.notifier).selectPlace(
            placeId: picked.id,
            placeName: picked.name,
          );
    }
  }

  Future<void> _openDraftsSheet() async {
    await ref.read(studioControllerProvider.notifier).loadDrafts();
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: NeiraTheme.surfaceElevated,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetCtx) {
        return Consumer(
          builder: (context, ref, _) {
            final drafts = ref.watch(studioControllerProvider).drafts;
            return SafeArea(
              child: SizedBox(
                height: MediaQuery.sizeOf(context).height * 0.55,
                child: Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 14, 8, 8),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Offline Drafts (${drafts.length})',
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.close_rounded),
                            onPressed: () => Navigator.of(sheetCtx).pop(),
                          ),
                        ],
                      ),
                    ),
                    const Divider(height: 1, color: Colors.white12),
                    Expanded(
                      child: drafts.isEmpty
                          ? const Center(
                              child: Text(
                                'No saved drafts yet.',
                                style: TextStyle(color: Colors.white54),
                              ),
                            )
                          : ListView.separated(
                              padding: const EdgeInsets.all(12),
                              itemCount: drafts.length,
                              separatorBuilder: (_, _) =>
                                  const Divider(color: Colors.white12),
                              itemBuilder: (context, idx) {
                                final d = drafts[idx];
                                return ListTile(
                                  leading: const Icon(
                                    Icons.movie_edit,
                                    color: NeiraTheme.oceanTeal,
                                  ),
                                  title: Text(
                                    d.caption.isNotEmpty
                                        ? d.caption
                                        : 'Untitled Draft (${d.filterPreset})',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                  subtitle: Text(
                                    '${d.visibility} · ${(d.trimEndMs - d.trimStartMs) ~/ 1000}s',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      color: Colors.white54,
                                    ),
                                  ),
                                  onTap: () {
                                    ref
                                        .read(studioControllerProvider.notifier)
                                        .resumeDraft(d);
                                    _captionController.text = d.caption;
                                    _overlayTextController.text =
                                        d.overlayText ?? '';
                                    Navigator.of(sheetCtx).pop();
                                  },
                                  trailing: IconButton(
                                    icon: const Icon(
                                      Icons.delete_outline_rounded,
                                      color: Colors.redAccent,
                                    ),
                                    onPressed: () => ref
                                        .read(studioControllerProvider.notifier)
                                        .deleteDraft(d.id),
                                  ),
                                );
                              },
                            ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _publish() async {
    final videoId =
        await ref.read(studioControllerProvider.notifier).exportAndPublish();
    if (!mounted) return;
    if (videoId != null) {
      _captionController.clear();
      _overlayTextController.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Published! Video is transcoding via Gateway Upload Proxy ($videoId).',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final studio = ref.watch(studioControllerProvider);
    final controller = ref.read(studioControllerProvider.notifier);
    final project = studio.project;
    final hasClip =
        project.localVideoPath != null && project.localVideoPath!.isNotEmpty;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Neira Studio'),
        actions: [
          TextButton.icon(
            onPressed: studio.isPublishing ? null : _openDraftsSheet,
            icon: const Icon(Icons.folder_open_rounded, size: 18),
            label: Text('Drafts (${studio.drafts.length})'),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Camera Capture / Local Video Preview Surface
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
                border: Border.all(
                  color: hasClip
                      ? NeiraTheme.oceanTeal.withValues(alpha: 0.65)
                      : Colors.white12,
                ),
              ),
              child: Stack(
                children: [
                  Center(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 20),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            hasClip
                                ? Icons.check_circle_rounded
                                : Icons.videocam_rounded,
                            size: 46,
                            color: hasClip
                                ? NeiraTheme.oceanTeal
                                : Colors.white70,
                          ),
                          const SizedBox(height: 8),
                          Text(
                            hasClip
                                ? 'Clip: ${p.basename(project.localVideoPath!)}'
                                : 'Filter: ${project.filterPreset.label} · ${project.durationPreset.label}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(height: 12),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            alignment: WrapAlignment.center,
                            children: [
                              FilledButton.icon(
                                onPressed: studio.isPublishing
                                    ? null
                                    : _openCameraRecorder,
                                icon: const Icon(
                                  Icons.fiber_manual_record_rounded,
                                  size: 16,
                                ),
                                label: Text(
                                  hasClip ? 'Re-record' : 'Record Video',
                                ),
                              ),
                              OutlinedButton.icon(
                                onPressed: studio.isPublishing
                                    ? null
                                    : _openLocalPathDialog,
                                icon: const Icon(
                                  Icons.video_file_outlined,
                                  size: 16,
                                ),
                                label: const Text('Local File'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (project.overlayText != null &&
                      project.overlayText!.isNotEmpty)
                    Positioned(
                      bottom: 14,
                      left: 16,
                      right: 16,
                      child: Center(
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 6,
                          ),
                          decoration: BoxDecoration(
                            color: Colors.black54,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            project.overlayText!,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.bold),
                          ),
                        ),
                      ),
                    ),
                  // Active Sound Pill
                  Positioned(
                    top: 10,
                    left: 12,
                    right: 12,
                    child: Center(
                      child: InputChip(
                        avatar: const Icon(Icons.music_note_rounded, size: 16),
                        label: Text(
                          project.soundTitle ?? 'Add Sound from Library',
                        ),
                        onPressed:
                            studio.isPublishing ? null : _openSoundPicker,
                        onDeleted: project.soundTitle != null
                            ? controller.clearSound
                            : null,
                      ),
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 12),

            // Place Tag & Remix Mode Strip
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                InputChip(
                  avatar: const Icon(
                    Icons.place_rounded,
                    size: 16,
                    color: NeiraTheme.oceanTeal,
                  ),
                  label: Text(project.placeName ?? 'Tag Banda Neira Place'),
                  onPressed: studio.isPublishing ? null : _openPlacePicker,
                  onDeleted:
                      project.placeName != null ? controller.clearPlace : null,
                ),
                if (project.isRemix)
                  InputChip(
                    avatar: const Icon(
                      Icons.auto_awesome_mosaic_rounded,
                      size: 16,
                      color: NeiraTheme.spiceCoral,
                    ),
                    label: Text(
                      '${project.remixType} · ${project.parentVideoId ?? ''}',
                    ),
                    onDeleted: controller.clearRemix,
                  ),
              ],
            ),

            if (project.remixType == 'DUET') ...[
              const SizedBox(height: 12),
              const Text(
                'Duet Layout',
                style: TextStyle(fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 6),
              SegmentedButton<DuetLayoutMode>(
                segments: DuetLayoutMode.values
                    .map((m) => ButtonSegment(value: m, label: Text(m.label)))
                    .toList(),
                selected: {project.duetLayout},
                onSelectionChanged: (s) => controller.setDuetLayout(s.first),
              ),
            ],

            if (project.remixType == 'STITCH') ...[
              const SizedBox(height: 12),
              Text(
                'Stitch Clip (${(project.stitchStartMs / 1000).toStringAsFixed(1)}s – ${(project.stitchEndMs / 1000).toStringAsFixed(1)}s)',
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              Slider(
                min: 1000,
                max: 5000,
                divisions: 8,
                value: (project.stitchEndMs - project.stitchStartMs)
                    .clamp(1000, 5000)
                    .toDouble(),
                label:
                    '${((project.stitchEndMs - project.stitchStartMs) / 1000).toStringAsFixed(1)}s',
                onChanged: (durMs) => controller.setStitchBounds(
                  startMs: project.stitchStartMs,
                  endMs: project.stitchStartMs + durMs.round(),
                ),
              ),
            ],

            const SizedBox(height: 14),

            // Duration Selector (15s | 60s | 3m)
            SegmentedButton<StudioDurationPreset>(
              segments: StudioDurationPreset.values
                  .map((p) => ButtonSegment(value: p, label: Text(p.label)))
                  .toList(),
              selected: {project.durationPreset},
              onSelectionChanged: (selection) =>
                  controller.setDurationPreset(selection.first),
            ),

            const SizedBox(height: 16),

            // Banda Neira Color Filter Strip
            const Text(
              'Color Filter Presets',
              style: TextStyle(fontWeight: FontWeight.w600),
            ),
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
                    avatar: CircleAvatar(
                      backgroundColor: preset.swatchColor,
                      radius: 7,
                    ),
                    label: Text(preset.label),
                    selected: selected,
                    onSelected: (_) => controller.setFilterPreset(preset),
                  );
                },
              ),
            ),

            const SizedBox(height: 16),

            // Dual-Track Audio Mixer
            const Text(
              'Multi-Track Audio Mix',
              style: TextStyle(fontWeight: FontWeight.w600),
            ),
            Row(
              children: [
                const SizedBox(
                  width: 96,
                  child: Text('Original Audio', style: TextStyle(fontSize: 12)),
                ),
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
                const SizedBox(
                  width: 96,
                  child: Text('Added Sound', style: TextStyle(fontSize: 12)),
                ),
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
                DropdownMenuItem(
                  value: 'PUBLIC',
                  child: Text('Public (Everyone)'),
                ),
                DropdownMenuItem(
                  value: 'FOLLOWERS',
                  child: Text('Followers Only'),
                ),
                DropdownMenuItem(
                  value: 'PRIVATE',
                  child: Text('Private (Only Me)'),
                ),
              ],
              onChanged: (v) {
                if (v != null) controller.setVisibility(v);
              },
            ),

            const SizedBox(height: 8),
            // Creator Permission Toggles
            ExpansionTile(
              tilePadding: EdgeInsets.zero,
              title: const Text(
                'Video Permissions',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
              ),
              children: [
                SwitchListTile.adaptive(
                  dense: true,
                  title: const Text('Allow Comments'),
                  value: project.allowComments,
                  onChanged: (v) => controller.setPermissions(allowComments: v),
                ),
                SwitchListTile.adaptive(
                  dense: true,
                  title: const Text('Allow Duet'),
                  value: project.allowDuet,
                  onChanged: (v) => controller.setPermissions(allowDuet: v),
                ),
                SwitchListTile.adaptive(
                  dense: true,
                  title: const Text('Allow Stitch'),
                  value: project.allowStitch,
                  onChanged: (v) => controller.setPermissions(allowStitch: v),
                ),
                SwitchListTile.adaptive(
                  dense: true,
                  title: const Text('Allow Downloads'),
                  value: project.allowDownload,
                  onChanged: (v) => controller.setPermissions(allowDownload: v),
                ),
              ],
            ),

            if (studio.uploadProgress != null) ...[
              const SizedBox(height: 12),
              Text(
                'Upload stage: ${studio.uploadProgress!.stage} (${(studio.uploadProgress!.progress * 100).round()}%)',
                style: const TextStyle(
                  fontSize: 12,
                  color: NeiraTheme.oceanTeal,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 6),
              LinearProgressIndicator(
                value: studio.uploadProgress!.progress,
                color: NeiraTheme.oceanTeal,
              ),
            ],

            if (studio.errorMessage != null) ...[
              const SizedBox(height: 12),
              Text(
                studio.errorMessage!,
                style: const TextStyle(color: Colors.redAccent, fontSize: 13),
              ),
            ],

            if (studio.statusMessage != null) ...[
              const SizedBox(height: 12),
              Text(
                studio.statusMessage!,
                style: const TextStyle(
                  color: NeiraTheme.oceanTeal,
                  fontSize: 13,
                ),
              ),
            ],

            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: (studio.isSavingDraft || studio.isPublishing)
                        ? null
                        : () => controller.saveDraft(),
                    icon: const Icon(Icons.bookmark_add_outlined),
                    label: const Text('Save Draft'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: FilledButton.icon(
                    key: const Key('studio_publish_btn'),
                    onPressed: studio.isPublishing ? null : _publish,
                    icon: studio.isPublishing
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.cloud_upload_outlined),
                    label: Text(studio.isPublishing ? 'Publishing...' : 'Publish'),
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

class _StudioCameraCapturePage extends StatelessWidget {
  const _StudioCameraCapturePage();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          CameraAwesomeBuilder.awesome(
            saveConfig: SaveConfig.video(
              pathBuilder: (sensors) async {
                final dir = await getTemporaryDirectory();
                final outDir = await Directory(
                  p.join(dir.path, 'neira_captures'),
                ).create(recursive: true);
                final filePath = p.join(
                  outDir.path,
                  'capture_${DateTime.now().millisecondsSinceEpoch}.mp4',
                );
                return SingleCaptureRequest(filePath, sensors.first);
              },
            ),
            sensorConfig: SensorConfig.single(
              sensor: Sensor.position(SensorPosition.back),
              flashMode: FlashMode.auto,
              aspectRatio: CameraAspectRatios.ratio_16_9,
            ),
            onMediaCaptureEvent: (event) {
              if (event.status == MediaCaptureStatus.success && event.isVideo) {
                event.captureRequest.when(
                  single: (single) {
                    final captured = single.file?.path;
                    if (captured != null && context.mounted) {
                      Navigator.of(context).pop(captured);
                    }
                  },
                  multiple: (multiple) {
                    final firstPath = multiple.fileBySensor.values
                        .map((f) => f?.path)
                        .whereType<String>()
                        .firstOrNull;
                    if (firstPath != null && context.mounted) {
                      Navigator.of(context).pop(firstPath);
                    }
                  },
                );
              }
            },
          ),
          Positioned(
            top: 0,
            left: 8,
            child: SafeArea(
              child: IconButton(
                icon: const Icon(Icons.close_rounded, color: Colors.white),
                onPressed: () => Navigator.of(context).pop(),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SoundPickerSheet extends ConsumerStatefulWidget {
  const _SoundPickerSheet();

  @override
  ConsumerState<_SoundPickerSheet> createState() => _SoundPickerSheetState();
}

class _SoundPickerSheetState extends ConsumerState<_SoundPickerSheet> {
  final _searchCtrl = TextEditingController();
  List<SoundItem> _sounds = const [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load([String? q]) async {
    setState(() => _loading = true);
    try {
      final list =
          await ref.read(soundsRepositoryProvider).listSounds(query: q);
      if (mounted) {
        setState(() {
          _sounds = list;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.65,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
              child: TextField(
                controller: _searchCtrl,
                decoration: InputDecoration(
                  hintText: 'Search Banda Neira sounds...',
                  prefixIcon: const Icon(Icons.search_rounded),
                  border: const OutlineInputBorder(),
                  isDense: true,
                  suffixIcon: IconButton(
                    icon: const Icon(Icons.arrow_forward_rounded),
                    onPressed: () => _load(_searchCtrl.text),
                  ),
                ),
                onSubmitted: _load,
              ),
            ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _sounds.isEmpty
                      ? const Center(
                          child: Text(
                            'No sounds found in library.',
                            style: TextStyle(color: Colors.white54),
                          ),
                        )
                      : ListView.separated(
                          itemCount: _sounds.length,
                          separatorBuilder: (_, _) =>
                              const Divider(color: Colors.white12, height: 1),
                          itemBuilder: (context, idx) {
                            final s = _sounds[idx];
                            return ListTile(
                              leading: const CircleAvatar(
                                backgroundColor: Color(0x330EA5A4),
                                child: Icon(
                                  Icons.music_note_rounded,
                                  color: NeiraTheme.oceanTeal,
                                ),
                              ),
                              title: Text(s.title),
                              subtitle: Text(
                                '${s.authorUsername != null ? '@${s.authorUsername} · ' : ''}${s.usageCount} videos',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: Colors.white54,
                                ),
                              ),
                              trailing: FilledButton.tonal(
                                onPressed: () => Navigator.of(context).pop(s),
                                child: const Text('Use'),
                              ),
                            );
                          },
                        ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PlacePickerSheet extends ConsumerStatefulWidget {
  const _PlacePickerSheet();

  @override
  ConsumerState<_PlacePickerSheet> createState() => _PlacePickerSheetState();
}

class _PlacePickerSheetState extends ConsumerState<_PlacePickerSheet> {
  List<PlaceItem> _places = const [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list =
          await ref.read(placesRepositoryProvider).fetchFeaturedPlaces();
      if (mounted) {
        setState(() {
          _places = list;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.6,
        child: Column(
          children: [
            const Padding(
              padding: EdgeInsets.all(14),
              child: Text(
                'Tag a Banda Neira Place',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
            ),
            const Divider(height: 1, color: Colors.white12),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _places.isEmpty
                      ? const Center(
                          child: Text(
                            'No places available.',
                            style: TextStyle(color: Colors.white54),
                          ),
                        )
                      : ListView.separated(
                          itemCount: _places.length,
                          separatorBuilder: (_, _) =>
                              const Divider(color: Colors.white12, height: 1),
                          itemBuilder: (context, idx) {
                            final place = _places[idx];
                            return ListTile(
                              leading: const Icon(
                                Icons.place_rounded,
                                color: NeiraTheme.oceanTeal,
                              ),
                              title: Text(place.name),
                              subtitle: Text(
                                '${place.region} · ${place.videosCount} stories',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: Colors.white54,
                                ),
                              ),
                              onTap: () => Navigator.of(context).pop(place),
                            );
                          },
                        ),
            ),
          ],
        ),
      ),
    );
  }
}
