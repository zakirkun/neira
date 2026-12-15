import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/neira_theme.dart';
import '../data/profile_repository.dart';

class ActiveSessionsScreen extends ConsumerStatefulWidget {
  const ActiveSessionsScreen({super.key});

  @override
  ConsumerState<ActiveSessionsScreen> createState() =>
      _ActiveSessionsScreenState();
}

class _ActiveSessionsScreenState extends ConsumerState<ActiveSessionsScreen> {
  List<SessionDeviceItem> _sessions = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await ref.read(profileRepositoryProvider).listSessions();
      if (!mounted) return;
      setState(() {
        _sessions = list;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load active device sessions.';
      });
    }
  }

  Future<void> _revoke(SessionDeviceItem session) async {
    try {
      await ref.read(profileRepositoryProvider).revokeSession(session.id);
      if (!mounted) return;
      setState(() {
        _sessions = _sessions.where((s) => s.id != session.id).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Device session revoked.')),
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Failed to revoke session.')),
        );
      }
    }
  }

  IconData _iconForPlatform(String? platform) {
    return switch (platform?.toUpperCase()) {
      'IOS' => Icons.phone_iphone_rounded,
      'ANDROID' => Icons.phone_android_rounded,
      'WEB' => Icons.web_rounded,
      _ => Icons.devices_other_rounded,
    };
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Active Sessions')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: const TextStyle(color: Colors.white60)),
                      const SizedBox(height: 12),
                      FilledButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: _sessions.isEmpty
                      ? ListView(
                          children: const [
                            SizedBox(height: 120),
                            Center(
                              child: Text(
                                'No active sessions found.',
                                style: TextStyle(color: Colors.white54),
                              ),
                            ),
                          ],
                        )
                      : ListView.separated(
                          padding: const EdgeInsets.all(16),
                          itemCount: _sessions.length,
                          separatorBuilder: (_, _) => const SizedBox(height: 8),
                          itemBuilder: (context, idx) {
                            final s = _sessions[idx];
                            return Card(
                              color: NeiraTheme.surfaceElevated,
                              child: ListTile(
                                leading: CircleAvatar(
                                  backgroundColor: NeiraTheme.oceanTeal
                                      .withValues(alpha: 0.2),
                                  child: Icon(
                                    _iconForPlatform(s.platform),
                                    color: NeiraTheme.oceanTeal,
                                  ),
                                ),
                                title: Text(
                                  s.deviceName ?? s.platform ?? 'Neira Device',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                subtitle: Text(
                                  '${s.ipAddress ?? 'Unknown IP'} · Started ${s.createdAt}',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: Colors.white60,
                                  ),
                                ),
                                trailing: TextButton(
                                  onPressed: () => _revoke(s),
                                  child: const Text(
                                    'Revoke',
                                    style: TextStyle(color: Colors.redAccent),
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                ),
    );
  }
}
