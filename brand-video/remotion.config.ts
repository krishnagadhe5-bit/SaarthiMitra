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

// Playback robustness for phones/browsers. Frames reach FFmpeg as JPEGs, which
// are full-range ("PC") colour; without this the MP4 is tagged yuvj420p/full
// range, which some players show with crushed colours or glitches. We convert
// to standard TV range BT.709, put a keyframe every second (clean seeking and
// scrubbing), disable B-frames and move the index to the front of the file.
Config.overrideFfmpegCommand(({type, args}) => {
  const extra =
    type === 'pre-stitcher'
      ? [
          '-vf', 'scale=out_range=tv:out_color_matrix=bt709,format=yuv420p',
          '-color_range', 'tv',
          '-colorspace', 'bt709',
          '-color_primaries', 'bt709',
          '-color_trc', 'bt709',
          '-g', '30',
          '-keyint_min', '30',
          '-bf', '0',
        ]
      : ['-movflags', '+faststart'];
  const at = args.lastIndexOf('-y') >= 0 ? args.lastIndexOf('-y') : args.length - 1;
  return [...args.slice(0, at), ...extra, ...args.slice(at)];
});
