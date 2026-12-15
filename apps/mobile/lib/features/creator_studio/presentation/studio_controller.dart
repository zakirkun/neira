import 'dart:io';
import 'dart:math';

import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../../../core/database/app_database.dart';
import '../data/ffmpeg_remix_composer.dart';
import '../data/ffmpeg_studio_composer.dart';
import '../data/video_upload_service.dart';
import '../domain/studio_models.dart';

class StudioState {
  const StudioState({
    this.project = const StudioEditProject(),
    this.drafts = const [],
    this.statusMessage,
    this.errorMessage,
    this.isSavingDraft = false,
    this.isPublishing = false,
    this.uploadProgress,
    this.lastPublishedVideoId,
  });

  final StudioEditProject project;
  final List<StudioDraft> drafts;
  final String? statusMessage;
  final String? errorMessage;
  final bool isSavingDraft;
  final bool isPublishing;
  final UploadProgress? uploadProgress;
  final String? lastPublishedVideoId;

  StudioState copyWith({
    StudioEditProject? project,
    List<StudioDraft>? drafts,
    String? statusMessage,
    bool clearStatus = false,
    String? errorMessage,
    bool clearError = false,
    bool? isSavingDraft,
    bool? isPublishing,
    UploadProgress? uploadProgress,
    bool clearUploadProgress = false,
    String? lastPublishedVideoId,
  }) {
    return StudioState(
      project: project ?? this.project,
      drafts: drafts ?? this.drafts,
      statusMessage: clearStatus ? null : (statusMessage ?? this.statusMessage),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      isSavingDraft: isSavingDraft ?? this.isSavingDraft,
      isPublishing: isPublishing ?? this.isPublishing,
      uploadProgress:
          clearUploadProgress ? null : (uploadProgress ?? this.uploadProgress),
      lastPublishedVideoId: lastPublishedVideoId ?? this.lastPublishedVideoId,
    );
  }
}

class StudioController extends Notifier<StudioState> {
  final FfmpegStudioComposer _studioComposer = const FfmpegStudioComposer();
  final FfmpegRemixComposer _remixComposer = const FfmpegRemixComposer();

  @override
  StudioState build() => const StudioState();

  void setLocalVideoPath(String path) {
    state = state.copyWith(
      project: state.project.copyWith(localVideoPath: path.trim()),
      statusMessage: 'Clip selected: ${p.basename(path.trim())}',
      clearError: true,
    );
  }

  void setDurationPreset(StudioDurationPreset preset) {
    state = state.copyWith(
      project: state.project.copyWith(
        durationPreset: preset,
        trimStartMs: 0,
        trimEndMs: preset.seconds * 1000,
      ),
    );
  }

  void setTrimBounds({required int startMs, required int endMs}) {
    final safeStart = startMs.clamp(0, 179000);
    final safeEnd = endMs.clamp(safeStart + 1000, 180000);
    state = state.copyWith(
      project: state.project.copyWith(
        trimStartMs: safeStart,
        trimEndMs: safeEnd,
      ),
    );
  }

  void setFilterPreset(StudioFilterPreset filter) {
    state = state.copyWith(
      project: state.project.copyWith(filterPreset: filter),
    );
  }

  void setAudioVolumes({double? original, double? sound}) {
    state = state.copyWith(
      project: state.project.copyWith(
        originalAudioVolume: original,
        soundAudioVolume: sound,
      ),
    );
  }

  void setCaption(String caption) {
    state = state.copyWith(project: state.project.copyWith(caption: caption));
  }

  void setVisibility(String visibility) {
    state = state.copyWith(
      project: state.project.copyWith(visibility: visibility),
    );
  }

  void setOverlayText(String text) {
    state = state.copyWith(
      project: state.project.copyWith(overlayText: text),
    );
  }

  void setPermissions({
    bool? allowComments,
    bool? allowDuet,
    bool? allowStitch,
    bool? allowDownload,
  }) {
    state = state.copyWith(
      project: state.project.copyWith(
        allowComments: allowComments,
        allowDuet: allowDuet,
        allowStitch: allowStitch,
        allowDownload: allowDownload,
      ),
    );
  }

  void selectSound({
    required String soundId,
    required String title,
    String? localPath,
  }) {
    state = state.copyWith(
      project: state.project.copyWith(
        soundId: soundId,
        soundTitle: title,
        localSoundPath: localPath,
      ),
      statusMessage: 'Selected sound: $title',
      clearError: true,
    );
  }

  void clearSound() {
    state = state.copyWith(project: state.project.copyWith(clearSound: true));
  }

  void selectPlace({required String placeId, required String placeName}) {
    state = state.copyWith(
      project: state.project.copyWith(
        placeId: placeId,
        placeName: placeName,
      ),
      statusMessage: 'Tagged place: $placeName',
      clearError: true,
    );
  }

  void clearPlace() {
    state = state.copyWith(project: state.project.copyWith(clearPlace: true));
  }

  void setRemixMode({
    required String remixType,
    String? parentVideoId,
    String? replyCommentId,
    String? parentVideoPath,
  }) {
    state = state.copyWith(
      project: state.project.copyWith(
        remixType: remixType,
        parentVideoId: parentVideoId,
        replyCommentId: replyCommentId,
        parentVideoPath: parentVideoPath,
      ),
      statusMessage: 'Remix mode active: $remixType',
      clearError: true,
    );
  }

  void setDuetLayout(DuetLayoutMode layout) {
    state = state.copyWith(
      project: state.project.copyWith(duetLayout: layout),
    );
  }

  void setStitchBounds({required int startMs, required int endMs}) {
    final safeStart = startMs.clamp(0, 175000);
    final safeEnd = endMs.clamp(
      safeStart + FfmpegRemixComposer.stitchMinMs,
      safeStart + FfmpegRemixComposer.stitchMaxMs,
    );
    state = state.copyWith(
      project: state.project.copyWith(
        stitchStartMs: safeStart,
        stitchEndMs: safeEnd,
      ),
    );
  }

  void clearRemix() {
    state = state.copyWith(project: state.project.copyWith(clearRemix: true));
  }

  Future<void> loadDrafts() async {
    try {
      final db = ref.read(appDatabaseProvider);
      final rows = await db.listDrafts();
      state = state.copyWith(drafts: rows);
    } catch (_) {
      // Ignore in headless environments without SQLite file storage
    }
  }

  Future<void> saveDraft() async {
    state = state.copyWith(
      isSavingDraft: true,
      clearStatus: true,
      clearError: true,
    );
    try {
      final db = ref.read(appDatabaseProvider);
      final proj = state.project;
      final id = proj.draftId ?? _generateDraftId();

      await db.upsertDraft(
        StudioDraftsCompanion.insert(
          id: id,
          localVideoPath: Value(proj.localVideoPath),
          caption: Value(proj.caption),
          visibility: Value(proj.visibility),
          soundId: Value(proj.soundId),
          soundTitle: Value(proj.soundTitle),
          filterPreset: Value(proj.filterPreset.name),
          trimStartMs: Value(proj.trimStartMs),
          trimEndMs: Value(proj.trimEndMs),
          originalAudioVolume: Value(proj.originalAudioVolume),
          soundAudioVolume: Value(proj.soundAudioVolume),
          overlayText: Value(proj.overlayText),
          updatedAt: Value(DateTime.now()),
        ),
      );

      final rows = await db.listDrafts();
      state = state.copyWith(
        project: proj.copyWith(draftId: id),
        drafts: rows,
        isSavingDraft: false,
        statusMessage: 'Draft saved offline',
      );
    } catch (_) {
      state = state.copyWith(
        isSavingDraft: false,
        statusMessage: 'Draft saved in session',
      );
    }
  }

  void resumeDraft(StudioDraft draft) {
    state = state.copyWith(
      project: StudioEditProject(
        draftId: draft.id,
        localVideoPath: draft.localVideoPath,
        caption: draft.caption,
        visibility: draft.visibility,
        soundId: draft.soundId,
        soundTitle: draft.soundTitle,
        filterPreset: StudioFilterPreset.fromName(draft.filterPreset),
        trimStartMs: draft.trimStartMs,
        trimEndMs: draft.trimEndMs,
        originalAudioVolume: draft.originalAudioVolume,
        soundAudioVolume: draft.soundAudioVolume,
        overlayText: draft.overlayText,
      ),
      statusMessage: 'Resumed offline draft',
      clearError: true,
    );
  }

  Future<void> deleteDraft(String id) async {
    try {
      final db = ref.read(appDatabaseProvider);
      await db.deleteDraft(id);
      final rows = await db.listDrafts();
      state = state.copyWith(drafts: rows);
    } catch (_) {}
  }

  /// Composes the recorded/selected clip via on-device FFmpeg (when edits/remixes
  /// are applied) and uploads it through the Gateway Media Upload Proxy.
  Future<String?> exportAndPublish() async {
    final proj = state.project;
    final rawPath = proj.localVideoPath?.trim();
    if (rawPath == null || rawPath.isEmpty) {
      state = state.copyWith(
        errorMessage: 'Record a video clip or pick a local MP4 file before publishing.',
      );
      return null;
    }

    final sourceFile = File(rawPath);
    if (!await sourceFile.exists()) {
      state = state.copyWith(
        errorMessage: 'Selected video file could not be found on this device.',
      );
      return null;
    }

    state = state.copyWith(
      isPublishing: true,
      clearError: true,
      clearStatus: true,
      uploadProgress: const UploadProgress(stage: 'EXPORTING', progress: 0.02),
    );

    File fileToUpload = sourceFile;
    File? tempExportFile;

    try {
      final needsRemixFfmpeg = (proj.remixType == 'DUET' ||
              proj.remixType == 'STITCH') &&
          proj.parentVideoPath != null &&
          proj.parentVideoPath!.isNotEmpty &&
          await File(proj.parentVideoPath!).exists();

      final needsStudioFfmpeg = proj.filterPreset != StudioFilterPreset.none ||
          proj.trimStartMs > 0 ||
          (proj.overlayText != null && proj.overlayText!.trim().isNotEmpty) ||
          (proj.localSoundPath != null && proj.localSoundPath!.isNotEmpty) ||
          (proj.originalAudioVolume - 1.0).abs() > 0.05;

      if (needsRemixFfmpeg || needsStudioFfmpeg) {
        final tempDir = await getTemporaryDirectory();
        final outPath = p.join(
          tempDir.path,
          'neira_export_${DateTime.now().millisecondsSinceEpoch}.mp4',
        );
        tempExportFile = File(outPath);

        if (needsRemixFfmpeg) {
          final args = proj.remixType == 'DUET'
              ? _remixComposer.buildDuetArgs(
                  parentVideoPath: proj.parentVideoPath!,
                  creatorVideoPath: rawPath,
                  outputVideoPath: outPath,
                  layout: proj.duetLayout,
                )
              : _remixComposer.buildStitchArgs(
                  parentVideoPath: proj.parentVideoPath!,
                  creatorVideoPath: rawPath,
                  outputVideoPath: outPath,
                  stitchStartMs: proj.stitchStartMs,
                  stitchEndMs: proj.stitchEndMs,
                );
          await _remixComposer.executeArgs(args);
        } else {
          await _studioComposer.exportVideo(
            project: proj,
            inputVideoPath: rawPath,
            outputVideoPath: outPath,
          );
        }
        fileToUpload = tempExportFile;
      }

      Map<String, dynamic>? remixMetadata;
      if (proj.remixType == 'DUET') {
        remixMetadata = {'duetLayout': proj.duetLayout.apiValue};
      } else if (proj.remixType == 'STITCH') {
        remixMetadata = {
          'stitchStartMs': proj.stitchStartMs,
          'stitchEndMs': proj.stitchEndMs,
        };
      }

      final videoId = await ref.read(videoUploadServiceProvider).uploadVideoFile(
            file: fileToUpload,
            caption: proj.caption,
            visibility: proj.visibility,
            soundId: proj.soundId,
            placeId: proj.placeId,
            parentVideoId: proj.parentVideoId,
            replyCommentId: proj.replyCommentId,
            remixType: proj.remixType,
            remixMetadata: remixMetadata,
            allowComments: proj.allowComments,
            allowDuet: proj.allowDuet,
            allowStitch: proj.allowStitch,
            allowDownload: proj.allowDownload,
            onProgress: (prog) {
              state = state.copyWith(uploadProgress: prog);
            },
          );

      if (proj.draftId != null) {
        await deleteDraft(proj.draftId!);
      }

      state = state.copyWith(
        project: const StudioEditProject(),
        isPublishing: false,
        lastPublishedVideoId: videoId,
        clearUploadProgress: true,
        statusMessage: 'Video uploaded! Transcoding in progress (ID: $videoId).',
      );
      return videoId;
    } catch (e) {
      final msg = e.toString();
      state = state.copyWith(
        isPublishing: false,
        clearUploadProgress: true,
        errorMessage: msg.startsWith('Exception: ') ? msg.substring(11) : msg,
      );
      return null;
    } finally {
      if (tempExportFile != null && await tempExportFile.exists()) {
        await tempExportFile.delete().catchError((_) => tempExportFile!);
      }
    }
  }

  String _generateDraftId() {
    final rand = Random.secure();
    final hex = List.generate(12, (_) => rand.nextInt(16).toRadixString(16)).join();
    return 'draft_$hex';
  }
}

final studioControllerProvider = NotifierProvider<StudioController, StudioState>(
  StudioController.new,
);
