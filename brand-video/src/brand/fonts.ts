import {continueRender, delayRender, staticFile} from 'remotion';

/**
 * Poppins and Inter (SIL Open Font License, from Google Fonts), bundled in
 * public/fonts so renders work offline and never depend on a font CDN.
 */
export const displayFont = 'Poppins';
export const bodyFont = 'Inter';

const faces: [string, string, string][] = [
  ['Poppins', '500', 'fonts/Poppins-500.woff2'],
  ['Poppins', '600', 'fonts/Poppins-600.woff2'],
  ['PoppinsDeva', '600', 'fonts/Poppins-600-devanagari.woff2'],
  ['Inter', '400', 'fonts/Inter-400.woff2'],
  ['Inter', '500', 'fonts/Inter-500.woff2'],
  ['Inter', '600', 'fonts/Inter-600.woff2'],
];

if (typeof document !== 'undefined') {
  const handle = delayRender('Loading local brand fonts');
  Promise.all(
    faces.map(([family, weight, file]) => {
      const face = new FontFace(family, `url(${staticFile(file)}) format('woff2')`, {weight, style: 'normal'});
      return face.load().then((f) => document.fonts.add(f));
    }),
  )
    .then(() => continueRender(handle))
    .catch((err) => {
      console.error(err);
      continueRender(handle);
    });
}
