import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../../creator_studio/presentation/studio_controller.dart';
import '../data/engagement_repository.dart';

class CommentsBottomSheet extends ConsumerStatefulWidget {
  const CommentsBottomSheet({
    super.key,
    required this.videoId,
    required this.initialCount,
  });

  final String videoId;
  final int initialCount;

  @override
  ConsumerState<CommentsBottomSheet> createState() => _CommentsBottomSheetState();
}

class _CommentsBottomSheetState extends ConsumerState<CommentsBottomSheet> {
  final _inputController = TextEditingController();
  late List<CommentItem> _comments;
  CommentItem? _replyingTo;
  bool _isSubmitting = false;

  @override
  void initState() {
    super.initState();
    _comments = [
      CommentItem(
        id: 'demo-c1',
        videoId: widget.videoId,
        authorUsername: 'banda_stories',
        authorDisplayName: 'Banda Neira Stories',
        body: 'Welcome to Banda Neira! Best sunset view is right from Fort Belgica.',
        isPinned: true,
        likedByCreator: true,
        likesCount: 48,
        repliesCount: 2,
      ),
      CommentItem(
        id: 'demo-c2',
        videoId: widget.videoId,
        authorUsername: 'travel_nusantara',
        authorDisplayName: 'Nusantara Explorer',
        body: 'The water clarity here looks unreal!',
        likesCount: 19,
      ),
    ];
    _loadRemote();
  }

  Future<void> _loadRemote() async {
    try {
      final fetched = await ref.read(engagementRepositoryProvider).fetchComments(widget.videoId);
      if (mounted && fetched.isNotEmpty) {
        setState(() => _comments = fetched);
      }
    } catch (_) {
      // Keep fallback comments when offline
    }
  }

  Future<void> _submit() async {
    final text = _inputController.text.trim();
    if (text.isEmpty || _isSubmitting) return;

    setState(() => _isSubmitting = true);
    final optimistic = CommentItem(
      id: 'local-${DateTime.now().millisecondsSinceEpoch}',
      videoId: widget.videoId,
      parentCommentId: _replyingTo?.id,
      authorUsername: 'you',
      authorDisplayName: 'You',
      body: _replyingTo != null ? '@${_replyingTo!.authorUsername} $text' : text,
    );

    setState(() {
      _comments = [optimistic, ..._comments];
      _inputController.clear();
      _replyingTo = null;
    });

    try {
      await ref.read(engagementRepositoryProvider).postComment(
            videoId: widget.videoId,
            body: text,
            parentCommentId: optimistic.parentCommentId,
          );
    } catch (_) {
      // Optimistic row remains visible in offline preview mode
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  @override
  void dispose() {
    _inputController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;

    return Container(
      height: MediaQuery.sizeOf(context).height * 0.65,
      padding: EdgeInsets.only(bottom: bottomInset),
      decoration: const BoxDecoration(
        color: NeiraTheme.surfaceElevated,
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '${_comments.length} Comments',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                ),
                IconButton(
                  icon: const Icon(Icons.close_rounded),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
          ),
          const Divider(height: 1, color: Colors.white12),
          Expanded(
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: _comments.length,
              separatorBuilder: (_, _) => const SizedBox(height: 14),
              itemBuilder: (context, idx) {
                final c = _comments[idx];
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    CircleAvatar(
                      radius: 16,
                      backgroundColor: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
                      child: Text(
                        c.authorDisplayName[0].toUpperCase(),
                        style: const TextStyle(fontSize: 12, color: NeiraTheme.oceanTeal),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Text(
                                '@${c.authorUsername}',
                                style: const TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w600,
                                  color: Colors.white70,
                                ),
                              ),
                              if (c.isPinned) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                  decoration: BoxDecoration(
                                    color: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: const Text(
                                    'Pinned',
                                    style: TextStyle(fontSize: 10, color: NeiraTheme.oceanTeal),
                                  ),
                                ),
                              ],
                              if (c.likedByCreator) ...[
                                const SizedBox(width: 6),
                                const Text(
                                  'Liked by creator',
                                  style: TextStyle(fontSize: 10, color: NeiraTheme.spiceCoral),
                                ),
                              ],
                            ],
                          ),
                          const SizedBox(height: 3),
                          Text(c.body, style: const TextStyle(fontSize: 13.5)),
                          const SizedBox(height: 4),
                          Row(
                            children: [
                              GestureDetector(
                                onTap: () => setState(() => _replyingTo = c),
                                child: Text(
                                  c.repliesCount > 0
                                      ? 'Reply · ${c.repliesCount} replies'
                                      : 'Reply',
                                  style: const TextStyle(fontSize: 11.5, color: Colors.white54),
                                ),
                              ),
                              const SizedBox(width: 14),
                              GestureDetector(
                                onTap: () {
                                  ref
                                      .read(studioControllerProvider.notifier)
                                      .setOverlayText('Replying to @${c.authorUsername}: ${c.body}');
                                  Navigator.of(context).pop();
                                  context.go('/create');
                                },
                                child: const Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(Icons.videocam_outlined,
                                        size: 13, color: NeiraTheme.oceanTeal),
                                    SizedBox(width: 3),
                                    Text(
                                      'Reply with Video',
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        color: NeiraTheme.oceanTeal,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    Column(
                      children: [
                        GestureDetector(
                          onTap: () {
                            setState(() {
                              _comments[idx] = c.copyWith(
                                hasLiked: !c.hasLiked,
                                likesCount: c.likesCount + (c.hasLiked ? -1 : 1),
                              );
                            });
                          },
                          child: Icon(
                            c.hasLiked ? Icons.favorite_rounded : Icons.favorite_border_rounded,
                            size: 18,
                            color: c.hasLiked ? NeiraTheme.spiceCoral : Colors.white54,
                          ),
                        ),
                        Text('${c.likesCount}', style: const TextStyle(fontSize: 11)),
                      ],
                    ),
                  ],
                );
              },
            ),
          ),
          if (_replyingTo != null)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              color: Colors.black26,
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Replying to @${_replyingTo!.authorUsername}',
                      style: const TextStyle(fontSize: 12, color: NeiraTheme.oceanTeal),
                    ),
                  ),
                  GestureDetector(
                    onTap: () => setState(() => _replyingTo = null),
                    child: const Icon(Icons.close, size: 16),
                  ),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _inputController,
                    decoration: const InputDecoration(
                      hintText: 'Add a comment...',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                    onSubmitted: (_) => _submit(),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filled(
                  onPressed: _isSubmitting ? null : _submit,
                  icon: const Icon(Icons.send_rounded, size: 18),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
