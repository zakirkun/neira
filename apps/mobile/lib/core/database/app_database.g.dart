// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'app_database.dart';

// ignore_for_file: type=lint
class $StudioDraftsTable extends StudioDrafts
    with TableInfo<$StudioDraftsTable, StudioDraft> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $StudioDraftsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _localVideoPathMeta = const VerificationMeta(
    'localVideoPath',
  );
  @override
  late final GeneratedColumn<String> localVideoPath = GeneratedColumn<String>(
    'local_video_path',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _captionMeta = const VerificationMeta(
    'caption',
  );
  @override
  late final GeneratedColumn<String> caption = GeneratedColumn<String>(
    'caption',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant(''),
  );
  static const VerificationMeta _visibilityMeta = const VerificationMeta(
    'visibility',
  );
  @override
  late final GeneratedColumn<String> visibility = GeneratedColumn<String>(
    'visibility',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('PUBLIC'),
  );
  static const VerificationMeta _soundIdMeta = const VerificationMeta(
    'soundId',
  );
  @override
  late final GeneratedColumn<String> soundId = GeneratedColumn<String>(
    'sound_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _soundTitleMeta = const VerificationMeta(
    'soundTitle',
  );
  @override
  late final GeneratedColumn<String> soundTitle = GeneratedColumn<String>(
    'sound_title',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _filterPresetMeta = const VerificationMeta(
    'filterPreset',
  );
  @override
  late final GeneratedColumn<String> filterPreset = GeneratedColumn<String>(
    'filter_preset',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('none'),
  );
  static const VerificationMeta _trimStartMsMeta = const VerificationMeta(
    'trimStartMs',
  );
  @override
  late final GeneratedColumn<int> trimStartMs = GeneratedColumn<int>(
    'trim_start_ms',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _trimEndMsMeta = const VerificationMeta(
    'trimEndMs',
  );
  @override
  late final GeneratedColumn<int> trimEndMs = GeneratedColumn<int>(
    'trim_end_ms',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(15000),
  );
  static const VerificationMeta _originalAudioVolumeMeta =
      const VerificationMeta('originalAudioVolume');
  @override
  late final GeneratedColumn<double> originalAudioVolume =
      GeneratedColumn<double>(
        'original_audio_volume',
        aliasedName,
        false,
        type: DriftSqlType.double,
        requiredDuringInsert: false,
        defaultValue: const Constant(1.0),
      );
  static const VerificationMeta _soundAudioVolumeMeta = const VerificationMeta(
    'soundAudioVolume',
  );
  @override
  late final GeneratedColumn<double> soundAudioVolume = GeneratedColumn<double>(
    'sound_audio_volume',
    aliasedName,
    false,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
    defaultValue: const Constant(0.8),
  );
  static const VerificationMeta _overlayTextMeta = const VerificationMeta(
    'overlayText',
  );
  @override
  late final GeneratedColumn<String> overlayText = GeneratedColumn<String>(
    'overlay_text',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _uploadStatusMeta = const VerificationMeta(
    'uploadStatus',
  );
  @override
  late final GeneratedColumn<String> uploadStatus = GeneratedColumn<String>(
    'upload_status',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
    defaultValue: const Constant('DRAFT'),
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
    defaultValue: currentDateAndTime,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    localVideoPath,
    caption,
    visibility,
    soundId,
    soundTitle,
    filterPreset,
    trimStartMs,
    trimEndMs,
    originalAudioVolume,
    soundAudioVolume,
    overlayText,
    uploadStatus,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'studio_drafts';
  @override
  VerificationContext validateIntegrity(
    Insertable<StudioDraft> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('local_video_path')) {
      context.handle(
        _localVideoPathMeta,
        localVideoPath.isAcceptableOrUnknown(
          data['local_video_path']!,
          _localVideoPathMeta,
        ),
      );
    }
    if (data.containsKey('caption')) {
      context.handle(
        _captionMeta,
        caption.isAcceptableOrUnknown(data['caption']!, _captionMeta),
      );
    }
    if (data.containsKey('visibility')) {
      context.handle(
        _visibilityMeta,
        visibility.isAcceptableOrUnknown(data['visibility']!, _visibilityMeta),
      );
    }
    if (data.containsKey('sound_id')) {
      context.handle(
        _soundIdMeta,
        soundId.isAcceptableOrUnknown(data['sound_id']!, _soundIdMeta),
      );
    }
    if (data.containsKey('sound_title')) {
      context.handle(
        _soundTitleMeta,
        soundTitle.isAcceptableOrUnknown(data['sound_title']!, _soundTitleMeta),
      );
    }
    if (data.containsKey('filter_preset')) {
      context.handle(
        _filterPresetMeta,
        filterPreset.isAcceptableOrUnknown(
          data['filter_preset']!,
          _filterPresetMeta,
        ),
      );
    }
    if (data.containsKey('trim_start_ms')) {
      context.handle(
        _trimStartMsMeta,
        trimStartMs.isAcceptableOrUnknown(
          data['trim_start_ms']!,
          _trimStartMsMeta,
        ),
      );
    }
    if (data.containsKey('trim_end_ms')) {
      context.handle(
        _trimEndMsMeta,
        trimEndMs.isAcceptableOrUnknown(data['trim_end_ms']!, _trimEndMsMeta),
      );
    }
    if (data.containsKey('original_audio_volume')) {
      context.handle(
        _originalAudioVolumeMeta,
        originalAudioVolume.isAcceptableOrUnknown(
          data['original_audio_volume']!,
          _originalAudioVolumeMeta,
        ),
      );
    }
    if (data.containsKey('sound_audio_volume')) {
      context.handle(
        _soundAudioVolumeMeta,
        soundAudioVolume.isAcceptableOrUnknown(
          data['sound_audio_volume']!,
          _soundAudioVolumeMeta,
        ),
      );
    }
    if (data.containsKey('overlay_text')) {
      context.handle(
        _overlayTextMeta,
        overlayText.isAcceptableOrUnknown(
          data['overlay_text']!,
          _overlayTextMeta,
        ),
      );
    }
    if (data.containsKey('upload_status')) {
      context.handle(
        _uploadStatusMeta,
        uploadStatus.isAcceptableOrUnknown(
          data['upload_status']!,
          _uploadStatusMeta,
        ),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  StudioDraft map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return StudioDraft(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      localVideoPath: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}local_video_path'],
      ),
      caption: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}caption'],
      )!,
      visibility: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}visibility'],
      )!,
      soundId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}sound_id'],
      ),
      soundTitle: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}sound_title'],
      ),
      filterPreset: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}filter_preset'],
      )!,
      trimStartMs: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}trim_start_ms'],
      )!,
      trimEndMs: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}trim_end_ms'],
      )!,
      originalAudioVolume: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}original_audio_volume'],
      )!,
      soundAudioVolume: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}sound_audio_volume'],
      )!,
      overlayText: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}overlay_text'],
      ),
      uploadStatus: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}upload_status'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $StudioDraftsTable createAlias(String alias) {
    return $StudioDraftsTable(attachedDatabase, alias);
  }
}

class StudioDraft extends DataClass implements Insertable<StudioDraft> {
  final String id;
  final String? localVideoPath;
  final String caption;
  final String visibility;
  final String? soundId;
  final String? soundTitle;
  final String filterPreset;
  final int trimStartMs;
  final int trimEndMs;
  final double originalAudioVolume;
  final double soundAudioVolume;
  final String? overlayText;
  final String uploadStatus;
  final DateTime updatedAt;
  const StudioDraft({
    required this.id,
    this.localVideoPath,
    required this.caption,
    required this.visibility,
    this.soundId,
    this.soundTitle,
    required this.filterPreset,
    required this.trimStartMs,
    required this.trimEndMs,
    required this.originalAudioVolume,
    required this.soundAudioVolume,
    this.overlayText,
    required this.uploadStatus,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    if (!nullToAbsent || localVideoPath != null) {
      map['local_video_path'] = Variable<String>(localVideoPath);
    }
    map['caption'] = Variable<String>(caption);
    map['visibility'] = Variable<String>(visibility);
    if (!nullToAbsent || soundId != null) {
      map['sound_id'] = Variable<String>(soundId);
    }
    if (!nullToAbsent || soundTitle != null) {
      map['sound_title'] = Variable<String>(soundTitle);
    }
    map['filter_preset'] = Variable<String>(filterPreset);
    map['trim_start_ms'] = Variable<int>(trimStartMs);
    map['trim_end_ms'] = Variable<int>(trimEndMs);
    map['original_audio_volume'] = Variable<double>(originalAudioVolume);
    map['sound_audio_volume'] = Variable<double>(soundAudioVolume);
    if (!nullToAbsent || overlayText != null) {
      map['overlay_text'] = Variable<String>(overlayText);
    }
    map['upload_status'] = Variable<String>(uploadStatus);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    return map;
  }

  StudioDraftsCompanion toCompanion(bool nullToAbsent) {
    return StudioDraftsCompanion(
      id: Value(id),
      localVideoPath: localVideoPath == null && nullToAbsent
          ? const Value.absent()
          : Value(localVideoPath),
      caption: Value(caption),
      visibility: Value(visibility),
      soundId: soundId == null && nullToAbsent
          ? const Value.absent()
          : Value(soundId),
      soundTitle: soundTitle == null && nullToAbsent
          ? const Value.absent()
          : Value(soundTitle),
      filterPreset: Value(filterPreset),
      trimStartMs: Value(trimStartMs),
      trimEndMs: Value(trimEndMs),
      originalAudioVolume: Value(originalAudioVolume),
      soundAudioVolume: Value(soundAudioVolume),
      overlayText: overlayText == null && nullToAbsent
          ? const Value.absent()
          : Value(overlayText),
      uploadStatus: Value(uploadStatus),
      updatedAt: Value(updatedAt),
    );
  }

  factory StudioDraft.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return StudioDraft(
      id: serializer.fromJson<String>(json['id']),
      localVideoPath: serializer.fromJson<String?>(json['localVideoPath']),
      caption: serializer.fromJson<String>(json['caption']),
      visibility: serializer.fromJson<String>(json['visibility']),
      soundId: serializer.fromJson<String?>(json['soundId']),
      soundTitle: serializer.fromJson<String?>(json['soundTitle']),
      filterPreset: serializer.fromJson<String>(json['filterPreset']),
      trimStartMs: serializer.fromJson<int>(json['trimStartMs']),
      trimEndMs: serializer.fromJson<int>(json['trimEndMs']),
      originalAudioVolume: serializer.fromJson<double>(
        json['originalAudioVolume'],
      ),
      soundAudioVolume: serializer.fromJson<double>(json['soundAudioVolume']),
      overlayText: serializer.fromJson<String?>(json['overlayText']),
      uploadStatus: serializer.fromJson<String>(json['uploadStatus']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'localVideoPath': serializer.toJson<String?>(localVideoPath),
      'caption': serializer.toJson<String>(caption),
      'visibility': serializer.toJson<String>(visibility),
      'soundId': serializer.toJson<String?>(soundId),
      'soundTitle': serializer.toJson<String?>(soundTitle),
      'filterPreset': serializer.toJson<String>(filterPreset),
      'trimStartMs': serializer.toJson<int>(trimStartMs),
      'trimEndMs': serializer.toJson<int>(trimEndMs),
      'originalAudioVolume': serializer.toJson<double>(originalAudioVolume),
      'soundAudioVolume': serializer.toJson<double>(soundAudioVolume),
      'overlayText': serializer.toJson<String?>(overlayText),
      'uploadStatus': serializer.toJson<String>(uploadStatus),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
    };
  }

  StudioDraft copyWith({
    String? id,
    Value<String?> localVideoPath = const Value.absent(),
    String? caption,
    String? visibility,
    Value<String?> soundId = const Value.absent(),
    Value<String?> soundTitle = const Value.absent(),
    String? filterPreset,
    int? trimStartMs,
    int? trimEndMs,
    double? originalAudioVolume,
    double? soundAudioVolume,
    Value<String?> overlayText = const Value.absent(),
    String? uploadStatus,
    DateTime? updatedAt,
  }) => StudioDraft(
    id: id ?? this.id,
    localVideoPath: localVideoPath.present
        ? localVideoPath.value
        : this.localVideoPath,
    caption: caption ?? this.caption,
    visibility: visibility ?? this.visibility,
    soundId: soundId.present ? soundId.value : this.soundId,
    soundTitle: soundTitle.present ? soundTitle.value : this.soundTitle,
    filterPreset: filterPreset ?? this.filterPreset,
    trimStartMs: trimStartMs ?? this.trimStartMs,
    trimEndMs: trimEndMs ?? this.trimEndMs,
    originalAudioVolume: originalAudioVolume ?? this.originalAudioVolume,
    soundAudioVolume: soundAudioVolume ?? this.soundAudioVolume,
    overlayText: overlayText.present ? overlayText.value : this.overlayText,
    uploadStatus: uploadStatus ?? this.uploadStatus,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  StudioDraft copyWithCompanion(StudioDraftsCompanion data) {
    return StudioDraft(
      id: data.id.present ? data.id.value : this.id,
      localVideoPath: data.localVideoPath.present
          ? data.localVideoPath.value
          : this.localVideoPath,
      caption: data.caption.present ? data.caption.value : this.caption,
      visibility: data.visibility.present
          ? data.visibility.value
          : this.visibility,
      soundId: data.soundId.present ? data.soundId.value : this.soundId,
      soundTitle: data.soundTitle.present
          ? data.soundTitle.value
          : this.soundTitle,
      filterPreset: data.filterPreset.present
          ? data.filterPreset.value
          : this.filterPreset,
      trimStartMs: data.trimStartMs.present
          ? data.trimStartMs.value
          : this.trimStartMs,
      trimEndMs: data.trimEndMs.present ? data.trimEndMs.value : this.trimEndMs,
      originalAudioVolume: data.originalAudioVolume.present
          ? data.originalAudioVolume.value
          : this.originalAudioVolume,
      soundAudioVolume: data.soundAudioVolume.present
          ? data.soundAudioVolume.value
          : this.soundAudioVolume,
      overlayText: data.overlayText.present
          ? data.overlayText.value
          : this.overlayText,
      uploadStatus: data.uploadStatus.present
          ? data.uploadStatus.value
          : this.uploadStatus,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('StudioDraft(')
          ..write('id: $id, ')
          ..write('localVideoPath: $localVideoPath, ')
          ..write('caption: $caption, ')
          ..write('visibility: $visibility, ')
          ..write('soundId: $soundId, ')
          ..write('soundTitle: $soundTitle, ')
          ..write('filterPreset: $filterPreset, ')
          ..write('trimStartMs: $trimStartMs, ')
          ..write('trimEndMs: $trimEndMs, ')
          ..write('originalAudioVolume: $originalAudioVolume, ')
          ..write('soundAudioVolume: $soundAudioVolume, ')
          ..write('overlayText: $overlayText, ')
          ..write('uploadStatus: $uploadStatus, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    localVideoPath,
    caption,
    visibility,
    soundId,
    soundTitle,
    filterPreset,
    trimStartMs,
    trimEndMs,
    originalAudioVolume,
    soundAudioVolume,
    overlayText,
    uploadStatus,
    updatedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is StudioDraft &&
          other.id == this.id &&
          other.localVideoPath == this.localVideoPath &&
          other.caption == this.caption &&
          other.visibility == this.visibility &&
          other.soundId == this.soundId &&
          other.soundTitle == this.soundTitle &&
          other.filterPreset == this.filterPreset &&
          other.trimStartMs == this.trimStartMs &&
          other.trimEndMs == this.trimEndMs &&
          other.originalAudioVolume == this.originalAudioVolume &&
          other.soundAudioVolume == this.soundAudioVolume &&
          other.overlayText == this.overlayText &&
          other.uploadStatus == this.uploadStatus &&
          other.updatedAt == this.updatedAt);
}

class StudioDraftsCompanion extends UpdateCompanion<StudioDraft> {
  final Value<String> id;
  final Value<String?> localVideoPath;
  final Value<String> caption;
  final Value<String> visibility;
  final Value<String?> soundId;
  final Value<String?> soundTitle;
  final Value<String> filterPreset;
  final Value<int> trimStartMs;
  final Value<int> trimEndMs;
  final Value<double> originalAudioVolume;
  final Value<double> soundAudioVolume;
  final Value<String?> overlayText;
  final Value<String> uploadStatus;
  final Value<DateTime> updatedAt;
  final Value<int> rowid;
  const StudioDraftsCompanion({
    this.id = const Value.absent(),
    this.localVideoPath = const Value.absent(),
    this.caption = const Value.absent(),
    this.visibility = const Value.absent(),
    this.soundId = const Value.absent(),
    this.soundTitle = const Value.absent(),
    this.filterPreset = const Value.absent(),
    this.trimStartMs = const Value.absent(),
    this.trimEndMs = const Value.absent(),
    this.originalAudioVolume = const Value.absent(),
    this.soundAudioVolume = const Value.absent(),
    this.overlayText = const Value.absent(),
    this.uploadStatus = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  StudioDraftsCompanion.insert({
    required String id,
    this.localVideoPath = const Value.absent(),
    this.caption = const Value.absent(),
    this.visibility = const Value.absent(),
    this.soundId = const Value.absent(),
    this.soundTitle = const Value.absent(),
    this.filterPreset = const Value.absent(),
    this.trimStartMs = const Value.absent(),
    this.trimEndMs = const Value.absent(),
    this.originalAudioVolume = const Value.absent(),
    this.soundAudioVolume = const Value.absent(),
    this.overlayText = const Value.absent(),
    this.uploadStatus = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id);
  static Insertable<StudioDraft> custom({
    Expression<String>? id,
    Expression<String>? localVideoPath,
    Expression<String>? caption,
    Expression<String>? visibility,
    Expression<String>? soundId,
    Expression<String>? soundTitle,
    Expression<String>? filterPreset,
    Expression<int>? trimStartMs,
    Expression<int>? trimEndMs,
    Expression<double>? originalAudioVolume,
    Expression<double>? soundAudioVolume,
    Expression<String>? overlayText,
    Expression<String>? uploadStatus,
    Expression<DateTime>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (localVideoPath != null) 'local_video_path': localVideoPath,
      if (caption != null) 'caption': caption,
      if (visibility != null) 'visibility': visibility,
      if (soundId != null) 'sound_id': soundId,
      if (soundTitle != null) 'sound_title': soundTitle,
      if (filterPreset != null) 'filter_preset': filterPreset,
      if (trimStartMs != null) 'trim_start_ms': trimStartMs,
      if (trimEndMs != null) 'trim_end_ms': trimEndMs,
      if (originalAudioVolume != null)
        'original_audio_volume': originalAudioVolume,
      if (soundAudioVolume != null) 'sound_audio_volume': soundAudioVolume,
      if (overlayText != null) 'overlay_text': overlayText,
      if (uploadStatus != null) 'upload_status': uploadStatus,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  StudioDraftsCompanion copyWith({
    Value<String>? id,
    Value<String?>? localVideoPath,
    Value<String>? caption,
    Value<String>? visibility,
    Value<String?>? soundId,
    Value<String?>? soundTitle,
    Value<String>? filterPreset,
    Value<int>? trimStartMs,
    Value<int>? trimEndMs,
    Value<double>? originalAudioVolume,
    Value<double>? soundAudioVolume,
    Value<String?>? overlayText,
    Value<String>? uploadStatus,
    Value<DateTime>? updatedAt,
    Value<int>? rowid,
  }) {
    return StudioDraftsCompanion(
      id: id ?? this.id,
      localVideoPath: localVideoPath ?? this.localVideoPath,
      caption: caption ?? this.caption,
      visibility: visibility ?? this.visibility,
      soundId: soundId ?? this.soundId,
      soundTitle: soundTitle ?? this.soundTitle,
      filterPreset: filterPreset ?? this.filterPreset,
      trimStartMs: trimStartMs ?? this.trimStartMs,
      trimEndMs: trimEndMs ?? this.trimEndMs,
      originalAudioVolume: originalAudioVolume ?? this.originalAudioVolume,
      soundAudioVolume: soundAudioVolume ?? this.soundAudioVolume,
      overlayText: overlayText ?? this.overlayText,
      uploadStatus: uploadStatus ?? this.uploadStatus,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (localVideoPath.present) {
      map['local_video_path'] = Variable<String>(localVideoPath.value);
    }
    if (caption.present) {
      map['caption'] = Variable<String>(caption.value);
    }
    if (visibility.present) {
      map['visibility'] = Variable<String>(visibility.value);
    }
    if (soundId.present) {
      map['sound_id'] = Variable<String>(soundId.value);
    }
    if (soundTitle.present) {
      map['sound_title'] = Variable<String>(soundTitle.value);
    }
    if (filterPreset.present) {
      map['filter_preset'] = Variable<String>(filterPreset.value);
    }
    if (trimStartMs.present) {
      map['trim_start_ms'] = Variable<int>(trimStartMs.value);
    }
    if (trimEndMs.present) {
      map['trim_end_ms'] = Variable<int>(trimEndMs.value);
    }
    if (originalAudioVolume.present) {
      map['original_audio_volume'] = Variable<double>(
        originalAudioVolume.value,
      );
    }
    if (soundAudioVolume.present) {
      map['sound_audio_volume'] = Variable<double>(soundAudioVolume.value);
    }
    if (overlayText.present) {
      map['overlay_text'] = Variable<String>(overlayText.value);
    }
    if (uploadStatus.present) {
      map['upload_status'] = Variable<String>(uploadStatus.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('StudioDraftsCompanion(')
          ..write('id: $id, ')
          ..write('localVideoPath: $localVideoPath, ')
          ..write('caption: $caption, ')
          ..write('visibility: $visibility, ')
          ..write('soundId: $soundId, ')
          ..write('soundTitle: $soundTitle, ')
          ..write('filterPreset: $filterPreset, ')
          ..write('trimStartMs: $trimStartMs, ')
          ..write('trimEndMs: $trimEndMs, ')
          ..write('originalAudioVolume: $originalAudioVolume, ')
          ..write('soundAudioVolume: $soundAudioVolume, ')
          ..write('overlayText: $overlayText, ')
          ..write('uploadStatus: $uploadStatus, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $RecentSearchesTable extends RecentSearches
    with TableInfo<$RecentSearchesTable, RecentSearche> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $RecentSearchesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _queryMeta = const VerificationMeta('query');
  @override
  late final GeneratedColumn<String> query = GeneratedColumn<String>(
    'query',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _searchedAtMeta = const VerificationMeta(
    'searchedAt',
  );
  @override
  late final GeneratedColumn<DateTime> searchedAt = GeneratedColumn<DateTime>(
    'searched_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
    defaultValue: currentDateAndTime,
  );
  @override
  List<GeneratedColumn> get $columns => [query, searchedAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'recent_searches';
  @override
  VerificationContext validateIntegrity(
    Insertable<RecentSearche> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('query')) {
      context.handle(
        _queryMeta,
        query.isAcceptableOrUnknown(data['query']!, _queryMeta),
      );
    } else if (isInserting) {
      context.missing(_queryMeta);
    }
    if (data.containsKey('searched_at')) {
      context.handle(
        _searchedAtMeta,
        searchedAt.isAcceptableOrUnknown(data['searched_at']!, _searchedAtMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {query};
  @override
  RecentSearche map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return RecentSearche(
      query: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}query'],
      )!,
      searchedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}searched_at'],
      )!,
    );
  }

  @override
  $RecentSearchesTable createAlias(String alias) {
    return $RecentSearchesTable(attachedDatabase, alias);
  }
}

class RecentSearche extends DataClass implements Insertable<RecentSearche> {
  final String query;
  final DateTime searchedAt;
  const RecentSearche({required this.query, required this.searchedAt});
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['query'] = Variable<String>(query);
    map['searched_at'] = Variable<DateTime>(searchedAt);
    return map;
  }

  RecentSearchesCompanion toCompanion(bool nullToAbsent) {
    return RecentSearchesCompanion(
      query: Value(query),
      searchedAt: Value(searchedAt),
    );
  }

  factory RecentSearche.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return RecentSearche(
      query: serializer.fromJson<String>(json['query']),
      searchedAt: serializer.fromJson<DateTime>(json['searchedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'query': serializer.toJson<String>(query),
      'searchedAt': serializer.toJson<DateTime>(searchedAt),
    };
  }

  RecentSearche copyWith({String? query, DateTime? searchedAt}) =>
      RecentSearche(
        query: query ?? this.query,
        searchedAt: searchedAt ?? this.searchedAt,
      );
  RecentSearche copyWithCompanion(RecentSearchesCompanion data) {
    return RecentSearche(
      query: data.query.present ? data.query.value : this.query,
      searchedAt: data.searchedAt.present
          ? data.searchedAt.value
          : this.searchedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('RecentSearche(')
          ..write('query: $query, ')
          ..write('searchedAt: $searchedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(query, searchedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is RecentSearche &&
          other.query == this.query &&
          other.searchedAt == this.searchedAt);
}

class RecentSearchesCompanion extends UpdateCompanion<RecentSearche> {
  final Value<String> query;
  final Value<DateTime> searchedAt;
  final Value<int> rowid;
  const RecentSearchesCompanion({
    this.query = const Value.absent(),
    this.searchedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  RecentSearchesCompanion.insert({
    required String query,
    this.searchedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : query = Value(query);
  static Insertable<RecentSearche> custom({
    Expression<String>? query,
    Expression<DateTime>? searchedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (query != null) 'query': query,
      if (searchedAt != null) 'searched_at': searchedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  RecentSearchesCompanion copyWith({
    Value<String>? query,
    Value<DateTime>? searchedAt,
    Value<int>? rowid,
  }) {
    return RecentSearchesCompanion(
      query: query ?? this.query,
      searchedAt: searchedAt ?? this.searchedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (query.present) {
      map['query'] = Variable<String>(query.value);
    }
    if (searchedAt.present) {
      map['searched_at'] = Variable<DateTime>(searchedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('RecentSearchesCompanion(')
          ..write('query: $query, ')
          ..write('searchedAt: $searchedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

abstract class _$AppDatabase extends GeneratedDatabase {
  _$AppDatabase(QueryExecutor e) : super(e);
  $AppDatabaseManager get managers => $AppDatabaseManager(this);
  late final $StudioDraftsTable studioDrafts = $StudioDraftsTable(this);
  late final $RecentSearchesTable recentSearches = $RecentSearchesTable(this);
  @override
  Iterable<TableInfo<Table, Object?>> get allTables =>
      allSchemaEntities.whereType<TableInfo<Table, Object?>>();
  @override
  List<DatabaseSchemaEntity> get allSchemaEntities => [
    studioDrafts,
    recentSearches,
  ];
}

typedef $$StudioDraftsTableCreateCompanionBuilder =
    StudioDraftsCompanion Function({
      required String id,
      Value<String?> localVideoPath,
      Value<String> caption,
      Value<String> visibility,
      Value<String?> soundId,
      Value<String?> soundTitle,
      Value<String> filterPreset,
      Value<int> trimStartMs,
      Value<int> trimEndMs,
      Value<double> originalAudioVolume,
      Value<double> soundAudioVolume,
      Value<String?> overlayText,
      Value<String> uploadStatus,
      Value<DateTime> updatedAt,
      Value<int> rowid,
    });
typedef $$StudioDraftsTableUpdateCompanionBuilder =
    StudioDraftsCompanion Function({
      Value<String> id,
      Value<String?> localVideoPath,
      Value<String> caption,
      Value<String> visibility,
      Value<String?> soundId,
      Value<String?> soundTitle,
      Value<String> filterPreset,
      Value<int> trimStartMs,
      Value<int> trimEndMs,
      Value<double> originalAudioVolume,
      Value<double> soundAudioVolume,
      Value<String?> overlayText,
      Value<String> uploadStatus,
      Value<DateTime> updatedAt,
      Value<int> rowid,
    });

class $$StudioDraftsTableFilterComposer
    extends Composer<_$AppDatabase, $StudioDraftsTable> {
  $$StudioDraftsTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get localVideoPath => $composableBuilder(
    column: $table.localVideoPath,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get caption => $composableBuilder(
    column: $table.caption,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get visibility => $composableBuilder(
    column: $table.visibility,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get soundId => $composableBuilder(
    column: $table.soundId,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get soundTitle => $composableBuilder(
    column: $table.soundTitle,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get filterPreset => $composableBuilder(
    column: $table.filterPreset,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get trimStartMs => $composableBuilder(
    column: $table.trimStartMs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<int> get trimEndMs => $composableBuilder(
    column: $table.trimEndMs,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get originalAudioVolume => $composableBuilder(
    column: $table.originalAudioVolume,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<double> get soundAudioVolume => $composableBuilder(
    column: $table.soundAudioVolume,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get overlayText => $composableBuilder(
    column: $table.overlayText,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<String> get uploadStatus => $composableBuilder(
    column: $table.uploadStatus,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$StudioDraftsTableOrderingComposer
    extends Composer<_$AppDatabase, $StudioDraftsTable> {
  $$StudioDraftsTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get id => $composableBuilder(
    column: $table.id,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get localVideoPath => $composableBuilder(
    column: $table.localVideoPath,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get caption => $composableBuilder(
    column: $table.caption,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get visibility => $composableBuilder(
    column: $table.visibility,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get soundId => $composableBuilder(
    column: $table.soundId,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get soundTitle => $composableBuilder(
    column: $table.soundTitle,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get filterPreset => $composableBuilder(
    column: $table.filterPreset,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get trimStartMs => $composableBuilder(
    column: $table.trimStartMs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<int> get trimEndMs => $composableBuilder(
    column: $table.trimEndMs,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get originalAudioVolume => $composableBuilder(
    column: $table.originalAudioVolume,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<double> get soundAudioVolume => $composableBuilder(
    column: $table.soundAudioVolume,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get overlayText => $composableBuilder(
    column: $table.overlayText,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<String> get uploadStatus => $composableBuilder(
    column: $table.uploadStatus,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get updatedAt => $composableBuilder(
    column: $table.updatedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$StudioDraftsTableAnnotationComposer
    extends Composer<_$AppDatabase, $StudioDraftsTable> {
  $$StudioDraftsTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get id =>
      $composableBuilder(column: $table.id, builder: (column) => column);

  GeneratedColumn<String> get localVideoPath => $composableBuilder(
    column: $table.localVideoPath,
    builder: (column) => column,
  );

  GeneratedColumn<String> get caption =>
      $composableBuilder(column: $table.caption, builder: (column) => column);

  GeneratedColumn<String> get visibility => $composableBuilder(
    column: $table.visibility,
    builder: (column) => column,
  );

  GeneratedColumn<String> get soundId =>
      $composableBuilder(column: $table.soundId, builder: (column) => column);

  GeneratedColumn<String> get soundTitle => $composableBuilder(
    column: $table.soundTitle,
    builder: (column) => column,
  );

  GeneratedColumn<String> get filterPreset => $composableBuilder(
    column: $table.filterPreset,
    builder: (column) => column,
  );

  GeneratedColumn<int> get trimStartMs => $composableBuilder(
    column: $table.trimStartMs,
    builder: (column) => column,
  );

  GeneratedColumn<int> get trimEndMs =>
      $composableBuilder(column: $table.trimEndMs, builder: (column) => column);

  GeneratedColumn<double> get originalAudioVolume => $composableBuilder(
    column: $table.originalAudioVolume,
    builder: (column) => column,
  );

  GeneratedColumn<double> get soundAudioVolume => $composableBuilder(
    column: $table.soundAudioVolume,
    builder: (column) => column,
  );

  GeneratedColumn<String> get overlayText => $composableBuilder(
    column: $table.overlayText,
    builder: (column) => column,
  );

  GeneratedColumn<String> get uploadStatus => $composableBuilder(
    column: $table.uploadStatus,
    builder: (column) => column,
  );

  GeneratedColumn<DateTime> get updatedAt =>
      $composableBuilder(column: $table.updatedAt, builder: (column) => column);
}

class $$StudioDraftsTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $StudioDraftsTable,
          StudioDraft,
          $$StudioDraftsTableFilterComposer,
          $$StudioDraftsTableOrderingComposer,
          $$StudioDraftsTableAnnotationComposer,
          $$StudioDraftsTableCreateCompanionBuilder,
          $$StudioDraftsTableUpdateCompanionBuilder,
          (
            StudioDraft,
            BaseReferences<_$AppDatabase, $StudioDraftsTable, StudioDraft>,
          ),
          StudioDraft,
          PrefetchHooks Function()
        > {
  $$StudioDraftsTableTableManager(_$AppDatabase db, $StudioDraftsTable table)
    : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$StudioDraftsTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$StudioDraftsTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$StudioDraftsTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> id = const Value.absent(),
                Value<String?> localVideoPath = const Value.absent(),
                Value<String> caption = const Value.absent(),
                Value<String> visibility = const Value.absent(),
                Value<String?> soundId = const Value.absent(),
                Value<String?> soundTitle = const Value.absent(),
                Value<String> filterPreset = const Value.absent(),
                Value<int> trimStartMs = const Value.absent(),
                Value<int> trimEndMs = const Value.absent(),
                Value<double> originalAudioVolume = const Value.absent(),
                Value<double> soundAudioVolume = const Value.absent(),
                Value<String?> overlayText = const Value.absent(),
                Value<String> uploadStatus = const Value.absent(),
                Value<DateTime> updatedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => StudioDraftsCompanion(
                id: id,
                localVideoPath: localVideoPath,
                caption: caption,
                visibility: visibility,
                soundId: soundId,
                soundTitle: soundTitle,
                filterPreset: filterPreset,
                trimStartMs: trimStartMs,
                trimEndMs: trimEndMs,
                originalAudioVolume: originalAudioVolume,
                soundAudioVolume: soundAudioVolume,
                overlayText: overlayText,
                uploadStatus: uploadStatus,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String id,
                Value<String?> localVideoPath = const Value.absent(),
                Value<String> caption = const Value.absent(),
                Value<String> visibility = const Value.absent(),
                Value<String?> soundId = const Value.absent(),
                Value<String?> soundTitle = const Value.absent(),
                Value<String> filterPreset = const Value.absent(),
                Value<int> trimStartMs = const Value.absent(),
                Value<int> trimEndMs = const Value.absent(),
                Value<double> originalAudioVolume = const Value.absent(),
                Value<double> soundAudioVolume = const Value.absent(),
                Value<String?> overlayText = const Value.absent(),
                Value<String> uploadStatus = const Value.absent(),
                Value<DateTime> updatedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => StudioDraftsCompanion.insert(
                id: id,
                localVideoPath: localVideoPath,
                caption: caption,
                visibility: visibility,
                soundId: soundId,
                soundTitle: soundTitle,
                filterPreset: filterPreset,
                trimStartMs: trimStartMs,
                trimEndMs: trimEndMs,
                originalAudioVolume: originalAudioVolume,
                soundAudioVolume: soundAudioVolume,
                overlayText: overlayText,
                uploadStatus: uploadStatus,
                updatedAt: updatedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$StudioDraftsTable, StudioDraft>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $StudioDraftsTable,
                    StudioDraft
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$StudioDraftsTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $StudioDraftsTable,
      StudioDraft,
      $$StudioDraftsTableFilterComposer,
      $$StudioDraftsTableOrderingComposer,
      $$StudioDraftsTableAnnotationComposer,
      $$StudioDraftsTableCreateCompanionBuilder,
      $$StudioDraftsTableUpdateCompanionBuilder,
      (
        StudioDraft,
        BaseReferences<_$AppDatabase, $StudioDraftsTable, StudioDraft>,
      ),
      StudioDraft,
      PrefetchHooks Function()
    >;
typedef $$RecentSearchesTableCreateCompanionBuilder =
    RecentSearchesCompanion Function({
      required String query,
      Value<DateTime> searchedAt,
      Value<int> rowid,
    });
typedef $$RecentSearchesTableUpdateCompanionBuilder =
    RecentSearchesCompanion Function({
      Value<String> query,
      Value<DateTime> searchedAt,
      Value<int> rowid,
    });

class $$RecentSearchesTableFilterComposer
    extends Composer<_$AppDatabase, $RecentSearchesTable> {
  $$RecentSearchesTableFilterComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnFilters<String> get query => $composableBuilder(
    column: $table.query,
    builder: (column) => ColumnFilters(column),
  );

  ColumnFilters<DateTime> get searchedAt => $composableBuilder(
    column: $table.searchedAt,
    builder: (column) => ColumnFilters(column),
  );
}

class $$RecentSearchesTableOrderingComposer
    extends Composer<_$AppDatabase, $RecentSearchesTable> {
  $$RecentSearchesTableOrderingComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  ColumnOrderings<String> get query => $composableBuilder(
    column: $table.query,
    builder: (column) => ColumnOrderings(column),
  );

  ColumnOrderings<DateTime> get searchedAt => $composableBuilder(
    column: $table.searchedAt,
    builder: (column) => ColumnOrderings(column),
  );
}

class $$RecentSearchesTableAnnotationComposer
    extends Composer<_$AppDatabase, $RecentSearchesTable> {
  $$RecentSearchesTableAnnotationComposer({
    required super.$db,
    required super.$table,
    super.joinBuilder,
    super.$addJoinBuilderToRootComposer,
    super.$removeJoinBuilderFromRootComposer,
  });
  GeneratedColumn<String> get query =>
      $composableBuilder(column: $table.query, builder: (column) => column);

  GeneratedColumn<DateTime> get searchedAt => $composableBuilder(
    column: $table.searchedAt,
    builder: (column) => column,
  );
}

class $$RecentSearchesTableTableManager
    extends
        RootTableManager<
          _$AppDatabase,
          $RecentSearchesTable,
          RecentSearche,
          $$RecentSearchesTableFilterComposer,
          $$RecentSearchesTableOrderingComposer,
          $$RecentSearchesTableAnnotationComposer,
          $$RecentSearchesTableCreateCompanionBuilder,
          $$RecentSearchesTableUpdateCompanionBuilder,
          (
            RecentSearche,
            BaseReferences<_$AppDatabase, $RecentSearchesTable, RecentSearche>,
          ),
          RecentSearche,
          PrefetchHooks Function()
        > {
  $$RecentSearchesTableTableManager(
    _$AppDatabase db,
    $RecentSearchesTable table,
  ) : super(
        TableManagerState(
          db: db,
          table: table,
          createFilteringComposer: () =>
              $$RecentSearchesTableFilterComposer($db: db, $table: table),
          createOrderingComposer: () =>
              $$RecentSearchesTableOrderingComposer($db: db, $table: table),
          createComputedFieldComposer: () =>
              $$RecentSearchesTableAnnotationComposer($db: db, $table: table),
          updateCompanionCallback:
              ({
                Value<String> query = const Value.absent(),
                Value<DateTime> searchedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => RecentSearchesCompanion(
                query: query,
                searchedAt: searchedAt,
                rowid: rowid,
              ),
          createCompanionCallback:
              ({
                required String query,
                Value<DateTime> searchedAt = const Value.absent(),
                Value<int> rowid = const Value.absent(),
              }) => RecentSearchesCompanion.insert(
                query: query,
                searchedAt: searchedAt,
                rowid: rowid,
              ),
          withReferenceMapper: (p0) => p0
              .map(
                (e) => (
                  e.readTable<$RecentSearchesTable, RecentSearche>(table),
                  BaseReferences<
                    _$AppDatabase,
                    $RecentSearchesTable,
                    RecentSearche
                  >(db, table, e),
                ),
              )
              .toList(),
          prefetchHooksCallback: null,
        ),
      );
}

typedef $$RecentSearchesTableProcessedTableManager =
    ProcessedTableManager<
      _$AppDatabase,
      $RecentSearchesTable,
      RecentSearche,
      $$RecentSearchesTableFilterComposer,
      $$RecentSearchesTableOrderingComposer,
      $$RecentSearchesTableAnnotationComposer,
      $$RecentSearchesTableCreateCompanionBuilder,
      $$RecentSearchesTableUpdateCompanionBuilder,
      (
        RecentSearche,
        BaseReferences<_$AppDatabase, $RecentSearchesTable, RecentSearche>,
      ),
      RecentSearche,
      PrefetchHooks Function()
    >;

class $AppDatabaseManager {
  final _$AppDatabase _db;
  $AppDatabaseManager(this._db);
  $$StudioDraftsTableTableManager get studioDrafts =>
      $$StudioDraftsTableTableManager(_db, _db.studioDrafts);
  $$RecentSearchesTableTableManager get recentSearches =>
      $$RecentSearchesTableTableManager(_db, _db.recentSearches);
}
