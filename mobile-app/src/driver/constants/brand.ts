import type { ImageSourcePropType } from 'react-native';

export const APP_NAME = 'SaarthiMitra';

/**
 * The official SaarthiMitra logo (assets/images/saarthimitra-logo.png).
 *
 * It was prepared from the supplied image with scripts/logo-prepare.py: the checkerboard background and
 * the "AI-generated content" watermark lie outside the logo's circle and were made transparent. Nothing
 * inside the circle was redrawn or recoloured. Always display it with its aspect ratio (it is square).
 */
export const LOGO_IMAGE: ImageSourcePropType = require('../../../assets/driver/saarthimitra-logo.png');

/** Width / height of the logo image. */
export const LOGO_ASPECT = 1;
