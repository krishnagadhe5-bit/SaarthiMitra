import {Config} from '@remotion/cli/config';

// MP4 output: H.264 video + AAC audio (Remotion's defaults for .mp4, set explicitly).
Config.setCodec('h264');
Config.setAudioCodec('aac');
Config.setPixelFormat('yuv420p');
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(95);
Config.setCrf(16);
Config.setOverwriteOutput(true);
Config.setEntryPoint('src/index.ts');
