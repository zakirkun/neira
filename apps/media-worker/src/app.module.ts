import { Module } from '@nestjs/common';
import { TranscodeConsumerService } from './transcoder/transcode.consumer';
import { TranscoderPipeline } from './transcoder/transcoder.pipeline';

@Module({
  providers: [TranscoderPipeline, TranscodeConsumerService],
})
export class AppModule {}
