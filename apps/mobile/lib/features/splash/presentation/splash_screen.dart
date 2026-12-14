import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/assets/neira_assets.dart';
import '../../../core/theme/neira_theme.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/app_boot_service.dart';

class SplashScreen extends ConsumerStatefulWidget {
  const SplashScreen({super.key});

  @override
  ConsumerState<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends ConsumerState<SplashScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _animController;
  late final Animation<double> _fadeAnim;
  late final Animation<double> _scaleAnim;

  String _statusLabel = 'Starting Neira...';
  bool _checking = true;
  BootCheckResult? _result;

  @override
  void initState() {
    super.initState();
    _animController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 650),
    );
    _fadeAnim = CurvedAnimation(parent: _animController, curve: Curves.easeOut);
    _scaleAnim = Tween<double>(begin: 0.9, end: 1.0).animate(
      CurvedAnimation(parent: _animController, curve: Curves.easeOutBack),
    );
    _animController.forward();
    _executeBoot();
  }

  @override
  void dispose() {
    _animController.dispose();
    super.dispose();
  }

  Future<void> _executeBoot() async {
    setState(() {
      _checking = true;
      _result = null;
      _statusLabel = 'Checking network connection...';
    });

    final result = await ref.read(appBootServiceProvider).runBootSequence(
      onProgress: (msg) {
        if (mounted) setState(() => _statusLabel = msg);
      },
    );

    if (!mounted) return;
    if (result.restoredUser != null) {
      ref.read(authControllerProvider.notifier).setRestoredUser(
            result.restoredUser,
          );
    }

    setState(() {
      _checking = false;
      _result = result;
      _statusLabel = result.isFullyOnline
          ? (result.restoredUser != null
              ? 'Welcome back, @${result.restoredUser!.username}'
              : 'Ready to explore Banda Neira')
          : (result.networkError ?? 'Offline mode available');
    });

    if (result.isFullyOnline) {
      await Future<void>.delayed(const Duration(milliseconds: 350));
      if (mounted) context.go('/feed');
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;

    return Scaffold(
      backgroundColor: NeiraTheme.obsidian,
      body: Stack(
        fit: StackFit.expand,
        children: [
          // Banda Neira twilight hero illustration backdrop
          Opacity(
            opacity: 0.34,
            child: Image.asset(
              NeiraAssets.splashHero,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => const SizedBox.shrink(),
            ),
          ),
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  NeiraTheme.obsidian.withValues(alpha: 0.55),
                  NeiraTheme.obsidian.withValues(alpha: 0.88),
                  NeiraTheme.obsidian,
                ],
              ),
            ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
              child: Column(
                children: [
                  const Spacer(flex: 2),
                  FadeTransition(
                    opacity: _fadeAnim,
                    child: ScaleTransition(
                      scale: _scaleAnim,
                      child: const Column(
                        children: [
                          NeiraBrandLogo(size: 96, borderRadius: 26),
                          SizedBox(height: 20),
                          Text(
                            'NEIRA',
                            style: TextStyle(
                              fontSize: 32,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 6,
                              color: NeiraTheme.warmSand,
                            ),
                          ),
                          SizedBox(height: 6),
                          Text(
                            'Stories from Banda Neira & Beyond',
                            style: TextStyle(
                              fontSize: 13,
                              color: NeiraTheme.mutedSlate,
                              letterSpacing: 0.4,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const Spacer(flex: 2),
                  // Boot check diagnostic pills
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: NeiraTheme.surfaceElevated.withValues(alpha: 0.92),
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(
                        color: NeiraTheme.oceanTeal.withValues(alpha: 0.25),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceAround,
                          children: [
                            _BootPill(
                              label: 'Network',
                              ok: result?.networkReachable,
                              loading: _checking,
                            ),
                            _BootPill(
                              label: 'Anti-Bot',
                              ok: result?.clientTokenReady,
                              loading: _checking,
                            ),
                            _BootPill(
                              label: 'Session',
                              ok: result?.sessionChecked,
                              loading: _checking,
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            if (_checking) ...[
                              const SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: NeiraTheme.oceanTeal,
                                ),
                              ),
                              const SizedBox(width: 10),
                            ],
                            Flexible(
                              child: Text(
                                _statusLabel,
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: NeiraTheme.mutedSlate,
                                ),
                              ),
                            ),
                          ],
                        ),
                        if (!_checking && !(result?.isFullyOnline ?? false)) ...[
                          const SizedBox(height: 16),
                          Row(
                            children: [
                              Expanded(
                                child: OutlinedButton.icon(
                                  key: const Key('splash_retry_btn'),
                                  onPressed: _executeBoot,
                                  icon: const Icon(Icons.refresh_rounded, size: 18),
                                  label: const Text('Retry'),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: FilledButton(
                                  key: const Key('splash_continue_offline_btn'),
                                  onPressed: () => context.go('/feed'),
                                  child: const Text('Continue'),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _BootPill extends StatelessWidget {
  const _BootPill({
    required this.label,
    required this.ok,
    required this.loading,
  });

  final String label;
  final bool? ok;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final IconData icon;
    final Color color;
    if (loading && ok == null) {
      icon = Icons.hourglass_top_rounded;
      color = NeiraTheme.mutedSlate;
    } else if (ok == true) {
      icon = Icons.verified_rounded;
      color = NeiraTheme.oceanTeal;
    } else {
      icon = Icons.warning_amber_rounded;
      color = NeiraTheme.spiceCoral;
    }

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 18, color: color),
        const SizedBox(height: 4),
        Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w600,
            color: color,
          ),
        ),
      ],
    );
  }
}
