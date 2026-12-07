// Where uploaded files (request photos, ID documents, licence and truck photos) are kept.
//
//  - With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set: a private Supabase Storage bucket
//    (SUPABASE_BUCKET, default "uploads"). Nobody can read the bucket directly. After this server
//    has checked that the caller may see a file, it hands out a signed link to that one file
//    which stops working after SIGNED_URL_SECONDS.
//  - Otherwise: the SM_UPLOAD_DIR folder on this machine.
//
// Files are addressed by a path relative to the store, e.g. "requests/SM-R-000001/ab12.jpg".
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { UPLOAD_DIR } from './constants.js';

const key = (path) => path.replace(/\\/g, '/');
/** How long a signed link to a private file works. Long enough to load it, too short to pass around. */
export const SIGNED_URL_SECONDS = 300;

function diskStore() {
  const full = (path) => {
    const p = resolve(UPLOAD_DIR, path);
    if (!p.startsWith(UPLOAD_DIR + sep)) throw new Error('Refusing a file path outside the upload folder.');
    return p;
  };
  return {
    describe: `folder ${UPLOAD_DIR}`,
    async put(path, bytes) {
      await mkdir(dirname(full(path)), { recursive: true });
      await writeFile(full(path), bytes, { flag: 'wx' });
    },
    /** @returns {Promise<Buffer | null>} null when the file does not exist */
    async get(path) {
      try { return await readFile(full(path)); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
    },
    remove: (path) => rm(full(path), { force: true }),
  };
}

async function supabaseStore() {
  const { createClient } = await import('@supabase/supabase-js');
  const bucket = process.env.SUPABASE_BUCKET || 'uploads';
  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const files = client.storage.from(bucket);
  return {
    describe: `Supabase Storage bucket "${bucket}"`,
    async put(path, bytes, mime) {
      const { error } = await files.upload(key(path), bytes, { contentType: mime, upsert: false });
      if (error) throw new Error(`Could not store the file: ${error.message}`);
    },
    /** @returns {Promise<Buffer | null>} null when the file does not exist */
    async get(path) {
      const { data, error } = await files.download(key(path));
      if (error) {
        if (/not.?found|does not exist/i.test(error.message ?? '') || error.status === 404 || error.statusCode === '404') return null;
        throw new Error(`Could not read the file: ${error.message}`);
      }
      return Buffer.from(await data.arrayBuffer());
    },
    /** @returns {Promise<string | null>} a short-lived link to the file, or null when it does not exist */
    async signedUrl(path) {
      const { data, error } = await files.createSignedUrl(key(path), SIGNED_URL_SECONDS);
      if (error) {
        if (/not.?found|does not exist/i.test(error.message ?? '') || error.status === 404 || error.statusCode === '404') return null;
        throw new Error(`Could not sign the file link: ${error.message}`);
      }
      return data.signedUrl;
    },
    async remove(path) {
      const { error } = await files.remove([key(path)]);
      if (error) throw new Error(`Could not delete the file: ${error.message}`);
    },
  };
}

const useSupabase = !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
if (!!process.env.SUPABASE_URL !== !!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or neither.');
}
/** @type {{ describe: string, put: (path: string, bytes: Buffer, mime: string) => Promise<void>, get: (path: string) => Promise<Buffer | null>, remove: (path: string) => Promise<void>, signedUrl?: (path: string) => Promise<string | null> }} */
export const storage = useSupabase ? await supabaseStore() : diskStore();

/**
 * Answers with a stored file, or returns false when it is missing. Call only after checking that
 * the caller may see it. From Supabase Storage the answer is a redirect to a signed link, so the
 * file travels straight from storage to the viewer; from the local folder the bytes are sent.
 */
export async function sendStoredFile(res, path, mime, cacheControl = 'private, max-age=3600') {
  if (!path) return false;
  if (storage.signedUrl) {
    let url;
    try {
      url = await storage.signedUrl(path);
    } catch (err) {
      console.error(`[storage] ${err.message}; sending the file through the server instead.`);
    }
    if (url === null) return false;
    if (url) {
      res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });
      res.redirect(302, url);
      return true;
    }
  }
  const bytes = await storage.get(path);
  if (!bytes) return false;
  res.set({ 'Content-Type': mime || 'application/octet-stream', 'Content-Disposition': 'inline', 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff' });
  res.send(bytes);
  return true;
}

/** Removes stored files after the database change that dropped them has been committed. Failures are logged, not thrown. */
export async function removeStoredFiles(paths) {
  for (const p of paths) {
    if (p) await storage.remove(p).catch((err) => console.error(`[storage] could not remove ${p}: ${err.message}`));
  }
}
