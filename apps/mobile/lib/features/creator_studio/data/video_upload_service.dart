import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';

class UploadProgress {
  const UploadProgress({
    required this.stage,
    required this.progress,
    this.videoId,
  });

  final String stage; // INIT | UPLOADING | COMPLETING | PROCESSING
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
    void Function(UploadProgress progress)? onProgress,
    CancelToken? cancelToken,
  }) async {
    final fileSizeBytes = await file.length();
    onProgress?.call(const UploadProgress(stage: 'INIT', progress: 0.05));

    final initRes = await apiDio.post<Map<String, dynamic>>(
      '/videos/upload-init',
      data: {
        'caption': caption,
        'visibility': visibility,
        'fileExtension': 'mp4',
        'contentType': 'video/mp4',
        'fileSizeBytes': fileSizeBytes,
      },
      cancelToken: cancelToken,
    );

    final initData = initRes.data!['data'] as Map<String, dynamic>;
    final videoId = initData['videoId'] as String;
    final uploadUrl = initData['uploadUrl'] as String;

    onProgress?.call(UploadProgress(stage: 'UPLOADING', progress: 0.1, videoId: videoId));

    final stream = file.openRead();
    await _uploadDio.put<void>(
      uploadUrl,
      data: stream,
      options: Options(
        headers: {
          Headers.contentLengthHeader: fileSizeBytes,
          Headers.contentTypeHeader: 'video/mp4',
        },
      ),
      cancelToken: cancelToken,
      onSendProgress: (sent, total) {
        if (total > 0) {
          final pct = 0.1 + (sent / total) * 0.8;
          onProgress?.call(
            UploadProgress(stage: 'UPLOADING', progress: pct.clamp(0.1, 0.9), videoId: videoId),
          );
        }
      },
    );

    onProgress?.call(UploadProgress(stage: 'COMPLETING', progress: 0.95, videoId: videoId));

    await apiDio.post<Map<String, dynamic>>(
      '/videos/$videoId/upload-complete',
      cancelToken: cancelToken,
    );

    onProgress?.call(UploadProgress(stage: 'PROCESSING', progress: 1.0, videoId: videoId));
    return videoId;
  }
}

final videoUploadServiceProvider = Provider<VideoUploadService>((ref) {
  return VideoUploadService(apiDio: ref.watch(dioProvider));
});
