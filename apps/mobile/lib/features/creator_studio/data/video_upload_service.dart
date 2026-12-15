import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;

import '../../../core/config/env_config.dart';
import '../../../core/network/dio_client.dart';

class UploadProgress {
  const UploadProgress({
    required this.stage,
    required this.progress,
    this.videoId,
  });

  final String stage; // EXPORTING | INIT | UPLOADING | COMPLETING | PROCESSING
  final double progress;
  final String? videoId;
}

/// 3-step resilient video uploader (strictly via Gateway Media Upload Proxy — no direct MinIO access):
/// 1. POST /videos/upload-init -> obtains short-lived HMAC-signed Gateway upload URL
/// 2. Streaming HTTP PUT to Gateway Upload Proxy (`/api/v1/media/upload/:videoId?token=...`)
/// 3. POST /videos/:id/upload-complete -> triggers RabbitMQ FFmpeg CMAF/HLS job
class VideoUploadService {
  VideoUploadService({required this.apiDio, Dio? uploadDio})
      : _uploadDio = uploadDio ?? Dio();

  final Dio apiDio;
  final Dio _uploadDio;

  Future<String> uploadVideoFile({
    required File file,
    String? caption,
    String visibility = 'PUBLIC',
    String? soundId,
    String? originalSoundTitle,
    String? placeId,
    String? parentVideoId,
    String? replyCommentId,
    String remixType = 'NONE',
    Map<String, dynamic>? remixMetadata,
    bool allowComments = true,
    bool allowDuet = true,
    bool allowStitch = true,
    bool allowDownload = true,
    void Function(UploadProgress progress)? onProgress,
    CancelToken? cancelToken,
  }) async {
    final fileSizeBytes = await file.length();
    final ext = p.extension(file.path).replaceFirst('.', '').toLowerCase();
    final resolvedExt =
        (ext == 'mov' || ext == 'webm' || ext == 'mp4') ? ext : 'mp4';
    final contentType = resolvedExt == 'mov'
        ? 'video/quicktime'
        : resolvedExt == 'webm'
            ? 'video/webm'
            : 'video/mp4';

    onProgress?.call(const UploadProgress(stage: 'INIT', progress: 0.08));

    final payload = <String, dynamic>{
      if (caption != null && caption.trim().isNotEmpty)
        'caption': caption.trim(),
      'visibility': visibility,
      'fileExtension': resolvedExt,
      'contentType': contentType,
      'fileSizeBytes': fileSizeBytes,
      'allowComments': allowComments,
      'allowDuet': allowDuet,
      'allowStitch': allowStitch,
      'allowDownload': allowDownload,
      if (soundId != null && soundId.isNotEmpty) 'soundId': soundId,
      if (originalSoundTitle != null && originalSoundTitle.trim().isNotEmpty)
        'originalSoundTitle': originalSoundTitle.trim(),
      if (placeId != null && placeId.isNotEmpty) 'placeId': placeId,
      if (parentVideoId != null && parentVideoId.isNotEmpty)
        'parentVideoId': parentVideoId,
      if (replyCommentId != null && replyCommentId.isNotEmpty)
        'replyCommentId': replyCommentId,
      if (remixType != 'NONE') 'remixType': remixType,
      if (remixMetadata != null && remixMetadata.isNotEmpty)
        'remixMetadata': remixMetadata,
    };

    final initRes = await apiDio.post<Map<String, dynamic>>(
      '/videos/upload-init',
      data: payload,
      cancelToken: cancelToken,
    );

    final initData = initRes.data!['data'] as Map<String, dynamic>;
    final videoId = initData['videoId'] as String;
    final rawUploadUrl = initData['uploadUrl'] as String;
    final uploadUrl = EnvConfig.resolveGatewayUrl(rawUploadUrl);

    onProgress?.call(
      UploadProgress(stage: 'UPLOADING', progress: 0.12, videoId: videoId),
    );

    final stream = file.openRead();
    await _uploadDio.put<void>(
      uploadUrl,
      data: stream,
      options: Options(
        headers: {
          Headers.contentLengthHeader: fileSizeBytes,
          Headers.contentTypeHeader: contentType,
        },
      ),
      cancelToken: cancelToken,
      onSendProgress: (sent, total) {
        if (total > 0) {
          final pct = 0.12 + (sent / total) * 0.78;
          onProgress?.call(
            UploadProgress(
              stage: 'UPLOADING',
              progress: pct.clamp(0.12, 0.9),
              videoId: videoId,
            ),
          );
        }
      },
    );

    onProgress?.call(
      UploadProgress(stage: 'COMPLETING', progress: 0.95, videoId: videoId),
    );

    await apiDio.post<Map<String, dynamic>>(
      '/videos/$videoId/upload-complete',
      cancelToken: cancelToken,
    );

    onProgress?.call(
      UploadProgress(stage: 'PROCESSING', progress: 1.0, videoId: videoId),
    );
    return videoId;
  }
}

final videoUploadServiceProvider = Provider<VideoUploadService>((ref) {
  return VideoUploadService(apiDio: ref.watch(dioProvider));
});
