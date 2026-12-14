import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/router/app_router.dart';
import 'core/theme/neira_theme.dart';

class NeiraApp extends ConsumerWidget {
  const NeiraApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(appRouterProvider);
    return MaterialApp.router(
      title: 'Neira',
      debugShowCheckedModeBanner: false,
      theme: NeiraTheme.dark,
      routerConfig: router,
    );
  }
}
