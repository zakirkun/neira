import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../creator_studio/presentation/studio_controller.dart';
import '../data/engagement_repository.dart';

class CommentsBottomSheet extends ConsumerStatefulWidget {
  const CommentsBottomSheet({
    super.key,
    required this.videoId,
    required this.initialCount,
    this.videoAuthorId,
    this.onCommentPosted,
  });

  final String videoId;
  final int initialCount;
  final String? videoAuthorId;
  final VoidCallback? onCommentPosted;

  @override
  ConsumerState<CommentsBottomSheet> createState() =>
      _CommentsBottomSheetState();
}

class _CommentsBottomSheetState extends ConsumerState<CommentsBottomSheet> {
  final _inputController = TextEditingController();
  List<CommentItem> _comments = const [];
  final Map<String, List<CommentItem>> _repliesByParent = {};
  final Set<String> _loadingReplies = {};
  CommentItem? _replyingTo;
  bool _isLoading = true;
  bool _isSubmitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadRemote();
  }

  Future<void> _loadRemote() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final fetched = await ref
          .read(engagementRepositoryProvider)
          .fetchComments(widget.videoId);
      if (!mounted) return;
      setState(() {
        _comments = fetched;
        _isLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _error = 'Unable to load comments right now.';
      });
    }
  }

  Future<void> _toggleReplies(CommentItem parent) async {
    if (_repliesByParent.containsKey(parent.id)) {
      setState(() => _repliesByParent.remove(parent.id));
      return;
    }
    setState(() => _loadingReplies.add(parent.id));
    try {
      final replies = await ref
          .read(engagementRepositoryProvider)
          .fetchCommentReplies(parent.id);
      if (!mounted) return;
      setState(() {
        _repliesByParent[parent.id] = replies;
        _loadingReplies.remove(parent.id);
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadingReplies.remove(parent.id));
    }
  }

  Future<void> _toggleCommentLike(CommentItem comment, {String? parentId}) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Sign in to like comments.')),
      );
      return;
    }

    final nextLiked = !comment.hasLiked;
    final nextCount =
        (comment.likesCount + (nextLiked ? 1 : -1)).clamp(0, 1 << 30);
    final updated = comment.copyWith(hasLiked: nextLiked, likesCount: nextCount);

    _replaceComment(comment.id, updated, parentId: parentId);
    try {
      await ref
          .read(engagementRepositoryProvider)
          .toggleCommentLike(comment.id, like: nextLiked);
    } catch (_) {
      if (mounted) {
        _replaceComment(comment.id, comment, parentId: parentId);
      }
    }
  }

  void _replaceComment(
    String id,
    CommentItem replacement, {
    String? parentId,
  }) {
    setState(() {
      if (parentId != null && _repliesByParent.containsKey(parentId)) {
        _repliesByParent[parentId] = [
          for (final r in _repliesByParent[parentId]!)
            if (r.id == id) replacement else r,
        ];
      } else {
        _comments = [
          for (final c in _comments)
            if (c.id == id) replacement else c,
        ];
      }
    });
  }

  Future<void> _deleteComment(CommentItem comment) async {
    try {
      await ref.read(engagementRepositoryProvider).deleteComment(comment.id);
      if (!mounted) return;
      setState(() {
        _comments = _comments.where((c) => c.id != comment.id).toList();
        _repliesByParent.remove(comment.id);
      });
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Unable to delete comment.')),
        );
      }
    }
  }

  Future<void> _pinComment(CommentItem comment) async {
    try {
      await ref.read(engagementRepositoryProvider).pinComment(comment.id);
      if (!mounted) return;
      await _loadRemote();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Unable to pin comment.')),
        );
      }
    }
  }

  Future<void> _reportComment(CommentItem comment) async {
    try {
      await ref.read(engagementRepositoryProvider).reportContent(
            targetType: 'COMMENT',
            targetId: comment.id,
            reason: 'HARASSMENT',
            details: 'Reported comment on video ${widget.videoId}',
          );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Comment reported for moderation.')),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Failed to submit report.')),
        );
      }
    }
  }

  Future<void> _submit() async {
    final text = _inputController.text.trim();
    if (text.isEmpty || _isSubmitting) return;

    final currentUser = ref.read(authControllerProvider).user;
    if (currentUser == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Sign in to post a comment.')),
      );
      return;
    }

    final parent = _replyingTo;
    setState(() => _isSubmitting = true);

    try {
      final created = await ref.read(engagementRepositoryProvider).postComment(
            videoId: widget.videoId,
            body: text,
            parentCommentId: parent?.id,
          );
      if (!mounted) return;
      setState(() {
        _inputController.clear();
        _replyingTo = null;
        if (parent != null) {
          final existingReplies = _repliesByParent[parent.id] ?? const [];
          _repliesByParent[parent.id] = [...existingReplies, created];
          _comments = [
            for (final c in _comments)
              if (c.id == parent.id)
                c.copyWith(repliesCount: c.repliesCount + 1)
              else
                c,
          ];
        } else {
          _comments = [created, ..._comments];
        }
      });
      widget.onCommentPosted?.call();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Failed to post comment. Please retry.')),
        );
      }
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  @override
  void dispose() {
    _inputController.dispose();
    super.dispose();
  }

  String _avatarInitial(CommentItem c) {
    final name = c.authorDisplayName.trim();
    if (name.isNotEmpty) return name[0].toUpperCase();
    final uname = c.authorUsername.trim();
    if (uname.isNotEmpty) return uname[0].toUpperCase();
    return '?';
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
    final currentUser = ref.watch(authControllerProvider).user;
    final displayCount =
        _comments.isNotEmpty ? _comments.length : widget.initialCount;

    return Container(
      height: MediaQuery.sizeOf(context).height * 0.68,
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
                  '$displayCount Comments',
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 15,
                  ),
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
            child: _isLoading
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
                            OutlinedButton(
                              onPressed: _loadRemote,
                              child: const Text('Retry'),
                            ),
                          ],
                        ),
                      )
                    : _comments.isEmpty
                        ? const Center(
                            child: Text(
                              'No comments yet. Be the first to say hello!',
                              style: TextStyle(color: Colors.white60),
                            ),
                          )
                        : ListView.separated(
                            padding: const EdgeInsets.all(16),
                            itemCount: _comments.length,
                            separatorBuilder: (_, _) =>
                                const SizedBox(height: 14),
                            itemBuilder: (context, idx) {
                              final c = _comments[idx];
                              final replies = _repliesByParent[c.id];
                              final loadingReplies =
                                  _loadingReplies.contains(c.id);
                              final canDelete = currentUser != null &&
                                  (currentUser.id == c.authorId ||
                                      currentUser.id == widget.videoAuthorId);
                              final canPin = currentUser != null &&
                                  widget.videoAuthorId != null &&
                                  currentUser.id == widget.videoAuthorId;

                              return Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  _buildCommentRow(
                                    c,
                                    canDelete: canDelete,
                                    canPin: canPin,
                                    showReplyActions: true,
                                    repliesExpanded: replies != null,
                                  ),
                                  if (loadingReplies)
                                    const Padding(
                                      padding: EdgeInsets.only(left: 42, top: 6),
                                      child: SizedBox(
                                        width: 14,
                                        height: 14,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                        ),
                                      ),
                                    ),
                                  if (replies != null && replies.isNotEmpty)
                                    Padding(
                                      padding: const EdgeInsets.only(
                                        left: 42,
                                        top: 8,
                                      ),
                                      child: Column(
                                        children: [
                                          for (final reply in replies)
                                            Padding(
                                              padding: const EdgeInsets.only(
                                                bottom: 8,
                                              ),
                                              child: _buildCommentRow(
                                                reply,
                                                parentId: c.id,
                                                canDelete: currentUser != null &&
                                                    (currentUser.id ==
                                                            reply.authorId ||
                                                        currentUser.id ==
                                                            widget
                                                                .videoAuthorId),
                                                canPin: false,
                                                showReplyActions: false,
                                              ),
                                            ),
                                        ],
                                      ),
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
                      style: const TextStyle(
                        fontSize: 12,
                        color: NeiraTheme.oceanTeal,
                      ),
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
                  icon: _isSubmitting
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.send_rounded, size: 18),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCommentRow(
    CommentItem c, {
    String? parentId,
    required bool canDelete,
    required bool canPin,
    required bool showReplyActions,
    bool repliesExpanded = false,
  }) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        CircleAvatar(
          radius: 16,
          backgroundColor: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
          child: Text(
            _avatarInitial(c),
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
                  Flexible(
                    child: Text(
                      '@${c.authorUsername}',
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: Colors.white70,
                      ),
                    ),
                  ),
                  if (c.isPinned) ...[
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 1,
                      ),
                      decoration: BoxDecoration(
                        color: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: const Text(
                        'Pinned',
                        style: TextStyle(
                          fontSize: 10,
                          color: NeiraTheme.oceanTeal,
                        ),
                      ),
                    ),
                  ],
                  if (c.likedByCreator) ...[
                    const SizedBox(width: 6),
                    const Text(
                      'Liked by creator',
                      style: TextStyle(
                        fontSize: 10,
                        color: NeiraTheme.spiceCoral,
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 3),
              Text(c.body, style: const TextStyle(fontSize: 13.5)),
              const SizedBox(height: 4),
              Wrap(
                spacing: 14,
                runSpacing: 4,
                children: [
                  if (showReplyActions)
                    GestureDetector(
                      onTap: () => setState(() => _replyingTo = c),
                      child: const Text(
                        'Reply',
                        style: TextStyle(fontSize: 11.5, color: Colors.white54),
                      ),
                    ),
                  if (showReplyActions && c.repliesCount > 0)
                    GestureDetector(
                      onTap: () => _toggleReplies(c),
                      child: Text(
                        repliesExpanded
                            ? 'Hide replies'
                            : 'View ${c.repliesCount} ${c.repliesCount == 1 ? 'reply' : 'replies'}',
                        style: const TextStyle(
                          fontSize: 11.5,
                          color: NeiraTheme.oceanTeal,
                        ),
                      ),
                    ),
                  if (showReplyActions)
                    GestureDetector(
                      onTap: () {
                        ref
                            .read(studioControllerProvider.notifier)
                            .setOverlayText(
                              'Replying to @${c.authorUsername}: ${c.body}',
                            );
                        Navigator.of(context).pop();
                        context.go(
                          '/create?remix=VIDEO_REPLY&parentVideoId=${widget.videoId}&replyCommentId=${c.id}',
                        );
                      },
                      child: const Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.videocam_outlined,
                            size: 13,
                            color: NeiraTheme.oceanTeal,
                          ),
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
                  if (canPin)
                    GestureDetector(
                      onTap: () => _pinComment(c),
                      child: const Text(
                        'Pin',
                        style: TextStyle(fontSize: 11.5, color: Colors.white54),
                      ),
                    ),
                  if (canDelete)
                    GestureDetector(
                      onTap: () => _deleteComment(c),
                      child: const Text(
                        'Delete',
                        style: TextStyle(fontSize: 11.5, color: Colors.redAccent),
                      ),
                    )
                  else
                    GestureDetector(
                      onTap: () => _reportComment(c),
                      child: const Text(
                        'Report',
                        style: TextStyle(fontSize: 11.5, color: Colors.white38),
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
              onTap: () => _toggleCommentLike(c, parentId: parentId),
              child: Icon(
                c.hasLiked
                    ? Icons.favorite_rounded
                    : Icons.favorite_border_rounded,
                size: 18,
                color: c.hasLiked ? NeiraTheme.spiceCoral : Colors.white54,
              ),
            ),
            Text('${c.likesCount}', style: const TextStyle(fontSize: 11)),
          ],
        ),
      ],
    );
  }
}
