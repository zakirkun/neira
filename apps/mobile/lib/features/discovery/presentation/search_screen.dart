import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/app_database.dart';
import '../../../core/theme/neira_theme.dart';

class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key});

  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  final _searchController = TextEditingController();
  String _selectedTab = 'Top';
  List<String> _recent = const [];

  static const _tabs = ['Top', 'Videos', 'Users', 'Sounds', 'Hashtags'];
  static const _trendingTags = [
    '#BandaNeira',
    '#Maluku',
    '#SpiceIslands',
    '#GunungApi',
    '#NeiraTrails',
    '#SunsetIndonesia',
  ];

  @override
  void initState() {
    super.initState();
    _loadRecent();
  }

  Future<void> _loadRecent() async {
    try {
      final rows = await ref.read(appDatabaseProvider).listRecentSearches();
      if (mounted) setState(() => _recent = rows);
    } catch (_) {}
  }

  Future<void> _submitQuery(String raw) async {
    final q = raw.trim();
    if (q.isEmpty) return;
    _searchController.text = q;
    try {
      await ref.read(appDatabaseProvider).saveSearchQuery(q);
      await _loadRecent();
    } catch (_) {
      if (mounted) {
        setState(() => _recent = [q, ..._recent.where((e) => e != q)].take(8).toList());
      }
    }
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: TextField(
          controller: _searchController,
          textInputAction: TextInputAction.search,
          onSubmitted: _submitQuery,
          decoration: const InputDecoration(
            hintText: 'Search videos, creators, sounds, #tags...',
            border: InputBorder.none,
            prefixIcon: Icon(Icons.search_rounded),
          ),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SizedBox(
            height: 40,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: _tabs.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, idx) {
                final tab = _tabs[idx];
                return ChoiceChip(
                  label: Text(tab),
                  selected: _selectedTab == tab,
                  onSelected: (_) => setState(() => _selectedTab = tab),
                );
              },
            ),
          ),
          const SizedBox(height: 20),
          const Text('Trending Hashtags', style: TextStyle(fontWeight: FontWeight.bold)),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: _trendingTags
                .map(
                  (tag) => ActionChip(
                    label: Text(tag),
                    backgroundColor: NeiraTheme.surfaceElevated,
                    onPressed: () => _submitQuery(tag),
                  ),
                )
                .toList(),
          ),
          if (_recent.isNotEmpty) ...[
            const SizedBox(height: 24),
            const Text('Recent Searches', style: TextStyle(fontWeight: FontWeight.bold)),
            const SizedBox(height: 8),
            ..._recent.map(
              (term) => ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.history_rounded, size: 18),
                title: Text(term),
                onTap: () => _submitQuery(term),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
