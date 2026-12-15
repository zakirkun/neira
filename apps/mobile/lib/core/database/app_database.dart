import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

part 'app_database.g.dart';

class StudioDrafts extends Table {
  TextColumn get id => text()();
  TextColumn get localVideoPath => text().nullable()();
  TextColumn get caption => text().withDefault(const Constant(''))();
  TextColumn get visibility => text().withDefault(const Constant('PUBLIC'))();
  TextColumn get soundId => text().nullable()();
  TextColumn get soundTitle => text().nullable()();
  TextColumn get filterPreset => text().withDefault(const Constant('none'))();
  IntColumn get trimStartMs => integer().withDefault(const Constant(0))();
  IntColumn get trimEndMs => integer().withDefault(const Constant(15000))();
  RealColumn get originalAudioVolume => real().withDefault(const Constant(1.0))();
  RealColumn get soundAudioVolume => real().withDefault(const Constant(0.8))();
  TextColumn get overlayText => text().nullable()();
  TextColumn get uploadStatus => text().withDefault(const Constant('DRAFT'))();
  DateTimeColumn get updatedAt => dateTime().withDefault(currentDateAndTime)();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

class RecentSearches extends Table {
  TextColumn get query => text()();
  DateTimeColumn get searchedAt => dateTime().withDefault(currentDateAndTime)();

  @override
  Set<Column<Object>> get primaryKey => {query};
}

class CachedDmMessages extends Table {
  TextColumn get id => text()();
  TextColumn get clientMsgId => text().nullable()();
  TextColumn get conversationId => text()();
  TextColumn get senderId => text()();
  TextColumn get msgType => text().withDefault(const Constant('TEXT'))();
  TextColumn get body => text().nullable()();
  TextColumn get sharedVideoId => text().nullable()();
  TextColumn get sharedVideoCaption => text().nullable()();
  TextColumn get deliveryState => text().withDefault(const Constant('sent'))();
  DateTimeColumn get createdAt => dateTime().withDefault(currentDateAndTime)();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

@DriftDatabase(tables: [StudioDrafts, RecentSearches, CachedDmMessages])
class AppDatabase extends _$AppDatabase {
  AppDatabase(super.e);

  factory AppDatabase.forFile() {
    return AppDatabase(
      LazyDatabase(() async {
        final dir = await getApplicationDocumentsDirectory();
        final file = File(p.join(dir.path, 'neira_local.sqlite'));
        return NativeDatabase.createInBackground(file);
      }),
    );
  }

  factory AppDatabase.inMemory() => AppDatabase(NativeDatabase.memory());

  @override
  int get schemaVersion => 2;

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) => m.createAll(),
        onUpgrade: (m, from, to) async {
          if (from < 2) {
            await m.createTable(cachedDmMessages);
          }
        },
      );

  Future<void> upsertDraft(StudioDraftsCompanion draft) async {
    await into(studioDrafts).insertOnConflictUpdate(draft);
  }

  Future<List<StudioDraft>> listDrafts() {
    return (select(studioDrafts)..orderBy([(t) => OrderingTerm.desc(t.updatedAt)])).get();
  }

  Future<void> deleteDraft(String id) async {
    await (delete(studioDrafts)..where((t) => t.id.equals(id))).go();
  }

  Future<void> saveSearchQuery(String rawQuery) async {
    final normalized = rawQuery.trim();
    if (normalized.isEmpty) return;
    await into(recentSearches).insertOnConflictUpdate(
      RecentSearchesCompanion.insert(
        query: normalized,
        searchedAt: Value(DateTime.now()),
      ),
    );
  }

  Future<List<String>> listRecentSearches({int limit = 10}) async {
    final rows = await (select(recentSearches)
          ..orderBy([(t) => OrderingTerm.desc(t.searchedAt)])
          ..limit(limit))
        .get();
    return rows.map((r) => r.query).toList();
  }

  Future<void> clearRecentSearches() async {
    await delete(recentSearches).go();
  }

  Future<void> upsertCachedMessage(CachedDmMessagesCompanion msg) async {
    await into(cachedDmMessages).insertOnConflictUpdate(msg);
  }

  Future<List<CachedDmMessage>> listCachedMessages(String conversationId) {
    return (select(cachedDmMessages)
          ..where((t) => t.conversationId.equals(conversationId))
          ..orderBy([(t) => OrderingTerm.asc(t.createdAt)]))
        .get();
  }
}

final appDatabaseProvider = Provider<AppDatabase>((ref) {
  final isTest = Platform.environment.containsKey('FLUTTER_TEST');
  final db = isTest ? AppDatabase.inMemory() : AppDatabase.forFile();
  ref.onDispose(db.close);
  return db;
});
