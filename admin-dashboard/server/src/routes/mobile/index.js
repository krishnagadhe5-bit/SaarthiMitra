// Mobile app API, mounted at /api/v1. Used by the truck driver app and the mechanic app
// (mobile-app/). Apps sign in with bearer tokens; no cookies are involved, so the staff
// console's session and CSRF handling do not apply here.
import express, { Router } from 'express';
import multer from 'multer';
import { HttpError, inputError } from '../../lib/http.js';
import driverRoutes from './driver.js';
import mechanicRoutes from './mechanic.js';

const router = Router();

// The app also runs in a browser (Expo web) from another origin. Bearer tokens are sent
// explicitly, never by the browser on its own, so any origin may call this API.
router.use((req, res, next) => {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store',
  });
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

router.use(mechanicRoutes); // parses its own (larger) bodies
router.use(express.json({ limit: '1mb' }));
router.use(driverRoutes);
router.use((_req, _res, next) => next(new HttpError(404, 'Not found', 'NOT_FOUND')));

// eslint-disable-next-line no-unused-vars
router.use((err, req, res, _next) => {
  if (err instanceof multer.MulterError) {
    err = new HttpError(400, err.code === 'LIMIT_FILE_SIZE' ? 'That photo is too large. Please choose one under 12 MB.' : 'The upload could not be read.', 'UPLOAD_ERROR');
  }
  if (err?.type === 'entity.parse.failed') err = new HttpError(400, 'Malformed request.', 'BAD_JSON');
  if (err?.type === 'entity.too.large') err = new HttpError(413, 'That is too much data to send at once. Use fewer or smaller photos.', 'TOO_LARGE');
  err = inputError(err, 'INVALID_INPUT') ?? err;
  if (err instanceof HttpError) {
    // Refused uploads are logged: the app only tells the user that a photo "could not be uploaded".
    if (req.is('multipart/form-data')) console.warn(`[upload refused] ${req.method} ${req.originalUrl} -> ${err.status} ${err.code}: ${err.message}`);
    return res.status(err.status).json({ error: { message: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) } });
  }
  console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: { message: 'Something went wrong on the server. Please try again.', code: 'SERVER_ERROR' } });
});

export default router;
