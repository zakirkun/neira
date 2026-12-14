import 'dart:math';

import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/app_database.dart';
import '../domain/studio_models.dart';

class StudioState {
  const StudioState({
    this.project = const StudioEditProject(),
    this.drafts = const [],
    this.statusMessage,
    this.isSavingDraft = false,
  });

  final StudioEditProject project;
  final List<StudioDraft> drafts;
  final String? statusMessage;
  final bool isSavingDraft;

  StudioState copyWith({
    StudioEditProject? project,
    List<StudioDraft>? drafts,
    String? statusMessage,
    bool clearStatus = false,
    bool? isSavingDraft,
  }) {
    return StudioState(
      project: project ?? this.project,
      drafts: drafts ?? this.drafts,
      statusMessage: clearStatus ? null : (statusMessage ?? this.statusMessage),
      isSavingDraft: isSavingDraft ?? this.isSavingDraft,
    );
  }
}

class StudioController extends Notifier<StudioState> {
  @override
  StudioState build() => const StudioState();

  void setDurationPreset(StudioDurationPreset preset) {
    state = state.copyWith(
      project: state.project.copyWith(
        durationPreset: preset,
        trimEndMs: preset.seconds * 1000,
      ),
    );
  }

  void setFilterPreset(StudioFilterPreset filter) {
    state = state.copyWith(project: state.project.copyWith(filterPreset: filter));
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
    state = state.copyWith(project: state.project.copyWith(visibility: visibility));
  }

  void setOverlayText(String text) {
    state = state.copyWith(project: state.project.copyWith(overlayText: text));
  }

  void selectSound({required String soundId, required String title, String? localPath}) {
    state = state.copyWith(
      project: state.project.copyWith(
        soundId: soundId,
        soundTitle: title,
        localSoundPath: localPath,
      ),
      statusMessage: 'Selected sound: $title',
    );
  }

  void clearSound() {
    state = state.copyWith(project: state.project.copyWith(clearSound: true));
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
    state = state.copyWith(isSavingDraft: true, clearStatus: true);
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
      state = state.copyWith(isSavingDraft: false, statusMessage: 'Draft saved in session');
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

  String _generateDraftId() {
    final rand = Random.secure();
    final hex = List.generate(12, (_) => rand.nextInt(16).toRadixString(16)).join();
    return 'draft_$hex';
  }
}

final studioControllerProvider = NotifierProvider<StudioController, StudioState>(
  StudioController.new,
);
