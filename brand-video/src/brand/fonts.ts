import {loadFont as loadPoppins} from '@remotion/google-fonts/Poppins';
import {loadFont as loadInter} from '@remotion/google-fonts/Inter';

// Only the weights we actually use are downloaded. Remotion waits for them
// before rendering each frame, so Studio and the MP4 always match.
export const {fontFamily: displayFont} = loadPoppins('normal', {
  weights: ['500', '600'],
  subsets: ['latin'],
});
export const {fontFamily: bodyFont} = loadInter('normal', {
  weights: ['400', '500', '600'],
  subsets: ['latin'],
});
