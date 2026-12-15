import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/database/app_database.dart';
import '../../../core/theme/neira_theme.dart';
import '../data/discovery_repository.dart';

class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key});

  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  final _searchController = TextEditingController();
  String _selectedTab = 'top';
  List<String> _recent = const [];
  List<TrendingHashtagItem> _trending = const [];
  UnifiedSearchResult? _result;
  String _activeQuery = '';
  bool _loading = false;
  String? _error;

  static const _tabs = <(String value, String label)>[
    ('top', 'Top'),
    ('videos', 'Videos'),
    ('users', 'Users'),
    ('sounds', 'Sounds'),
    ('hashtags', 'Hashtags'),
    ('places', 'Places'),
  ];

  @override
  void initState() {
    super.initState();
    _loadInitial();
  }

  Future<void> _loadInitial() async {
    await Future.wait([
      _loadRecent(),
      _loadTrending(),
    ]);
  }

  Future<void> _loadRecent() async {
    try {
      final rows = await ref.read(appDatabaseProvider).listRecentSearches();
      if (mounted) setState(() => _recent = rows);
    } catch (_) {}
  }

  Future<void> _loadTrending() async {
    try {
      final tags =
          await ref.read(discoveryRepositoryProvider).fetchTrendingHashtags();
      if (mounted) setState(() => _trending = tags);
    } catch (_) {}
  }

  Future<void> _clearRecent() async {
    try {
      await ref.read(appDatabaseProvider).clearRecentSearches();
    } catch (_) {}
    if (mounted) setState(() => _recent = const []);
  }

  Future<void> _submitQuery(String raw, {String? tabOverride}) async {
    final q = raw.trim();
    if (q.isEmpty) {
      setState(() {
        _activeQuery = '';
        _result = null;
        _error = null;
      });
      return;
    }

    final targetTab = tabOverride ?? _selectedTab;
    _searchController.text = q;
    setState(() {
      _activeQuery = q;
      _selectedTab = targetTab;
      _loading = true;
      _error = null;
    });

    try {
      await ref.read(appDatabaseProvider).saveSearchQuery(q);
      await _loadRecent();
    } catch (_) {
      if (mounted) {
        setState(() {
          _recent = [q, ..._recent.where((e) => e != q)].take(8).toList();
        });
      }
    }

    try {
      final res = await ref
          .read(discoveryRepositoryProvider)
          .search(query: q, type: targetTab);
      if (!mounted) return;
      setState(() {
        _result = res;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Search failed. Please check your connection and retry.';
      });
    }
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final res = _result;

    return Scaffold(
      appBar: AppBar(
        title: TextField(
          key: const Key('search_query_field'),
          controller: _searchController,
          textInputAction: TextInputAction.search,
          onSubmitted: _submitQuery,
          decoration: InputDecoration(
            hintText: 'Search videos, creators, sounds, #tags, places...',
            border: InputBorder.none,
            prefixIcon: const Icon(Icons.search_rounded),
            suffixIcon: _searchController.text.isNotEmpty
                ? IconButton(
                    icon: const Icon(Icons.close_rounded, size: 18),
                    onPressed: () {
                      _searchController.clear();
                      setState(() {
                        _activeQuery = '';
                        _result = null;
                        _error = null;
                      });
                    },
                  )
                : null,
          ),
          onChanged: (_) => setState(() {}),
        ),
        actions: [
          TextButton(
            onPressed: () => _submitQuery(_searchController.text),
            child: const Text('Search'),
          ),
        ],
      ),
      body: Column(
        children: [
          SizedBox(
            height: 48,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              scrollDirection: Axis.horizontal,
              itemCount: _tabs.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, idx) {
                final (value, label) = _tabs[idx];
                return ChoiceChip(
                  label: Text(label),
                  selected: _selectedTab == value,
                  onSelected: (_) {
                    if (_activeQuery.isNotEmpty) {
                      _submitQuery(_activeQuery, tabOverride: value);
                    } else {
                      setState(() => _selectedTab = value);
                    }
                  },
                );
              },
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              _error!,
                              style: const TextStyle(color: Colors.white60),
                            ),
                            const SizedBox(height: 10),
                            FilledButton(
                              onPressed: () => _submitQuery(_activeQuery),
                              child: const Text('Retry'),
                            ),
                          ],
                        ),
                      )
                    : res != null
                        ? _buildResults(res)
                        : _buildDiscoveryHome(),
          ),
        ],
      ),
    );
  }

  Widget _buildDiscoveryHome() {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text(
          'Trending Hashtags',
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
        ),
        const SizedBox(height: 10),
        if (_trending.isEmpty)
          const Text(
            'No trending hashtags loaded yet.',
            style: TextStyle(color: Colors.white54, fontSize: 13),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: _trending
                .map(
                  (item) => ActionChip(
                    label: Text('#${item.tag} (${item.videosCount})'),
                    backgroundColor: NeiraTheme.surfaceElevated,
                    onPressed: () => context.push('/hashtags/${item.tag}'),
                  ),
                )
                .toList(),
          ),
        if (_recent.isNotEmpty) ...[
          const SizedBox(height: 24),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Recent Searches',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
              ),
              TextButton(
                onPressed: _clearRecent,
                child: const Text('Clear'),
              ),
            ],
          ),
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
    );
  }

  Widget _buildResults(UnifiedSearchResult res) {
    if (res.isEmpty) {
      return Center(
        child: Text(
          'No results found for "$_activeQuery".',
          style: const TextStyle(color: Colors.white60),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (res.users.isNotEmpty) ...[
          const Text('Creators', style: TextStyle(fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          ...res.users.map(
            (u) => ListTile(
              contentPadding: EdgeInsets.zero,
              leading: CircleAvatar(
                backgroundColor: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
                backgroundImage: u.avatarUrl != null
                    ? CachedNetworkImageProvider(u.avatarUrl!)
                    : null,
                child: u.avatarUrl == null
                    ? Text(
                        u.displayName.isNotEmpty
                            ? u.displayName[0].toUpperCase()
                            : 'N',
                      )
                    : null,
              ),
              title: Row(
                children: [
                  Flexible(child: Text(u.displayName)),
                  if (u.isVerified) ...[
                    const SizedBox(width: 4),
                    const Icon(
                      Icons.verified_rounded,
                      size: 14,
                      color: NeiraTheme.oceanTeal,
                    ),
                  ],
                ],
              ),
              subtitle: Text('@${u.username} · ${u.followersCount} followers'),
              onTap: () => context.push('/@${u.username}'),
            ),
          ),
          const SizedBox(height: 16),
        ],
        if (res.places.isNotEmpty) ...[
          const Text('Places', style: TextStyle(fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          ...res.places.map(
            (p) => ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.place_rounded, color: NeiraTheme.oceanTeal),
              title: Text(p.name),
              subtitle: Text('${p.region} · ${p.videosCount} videos'),
              onTap: () => context.push('/places/${p.slug}', extra: p),
            ),
          ),
          const SizedBox(height: 16),
        ],
        if (res.sounds.isNotEmpty) ...[
          const Text('Sounds', style: TextStyle(fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          ...res.sounds.map(
            (s) => ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.music_note_rounded, color: NeiraTheme.spiceCoral),
              title: Text(s.title),
              subtitle: Text('${s.usageCount} videos'),
              onTap: () => context.push(
                '/sounds/${s.id}?title=${Uri.encodeComponent(s.title)}',
              ),
            ),
          ),
          const SizedBox(height: 16),
        ],
        if (res.hashtags.isNotEmpty) ...[
          const Text('Hashtags', style: TextStyle(fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: res.hashtags
                .map(
                  (h) => ActionChip(
                    label: Text('#${h.tag} · ${h.videosCount}'),
                    onPressed: () => context.push('/hashtags/${h.tag}'),
                  ),
                )
                .toList(),
          ),
          const SizedBox(height: 16),
        ],
        if (res.videos.isNotEmpty) ...[
          const Text('Videos', style: TextStyle(fontWeight: FontWeight.bold)),
          const SizedBox(height: 10),
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 3,
              crossAxisSpacing: 6,
              mainAxisSpacing: 6,
              childAspectRatio: 9 / 16,
            ),
            itemCount: res.videos.length,
            itemBuilder: (context, idx) {
              final v = res.videos[idx];
              return GestureDetector(
                onTap: () => context.push('/v/${v.id}'),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      if (v.posterUrl != null)
                        CachedNetworkImage(
                          imageUrl: v.posterUrl!,
                          fit: BoxFit.cover,
                          errorWidget: (_, _, _) =>
                              Container(color: NeiraTheme.surfaceElevated),
                        )
                      else
                        Container(
                          color: NeiraTheme.surfaceElevated,
                          child: const Icon(
                            Icons.play_arrow_rounded,
                            color: Colors.white54,
                          ),
                        ),
                      Positioned(
                        left: 6,
                        right: 6,
                        bottom: 6,
                        child: Text(
                          '@${v.authorUsername}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w600,
                            shadows: [Shadow(blurRadius: 4, color: Colors.black)],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ],
    );
  }
}
