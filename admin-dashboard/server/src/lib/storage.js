// Where uploaded files (request photos, ID documents, licence and truck photos) are kept.
//
//  - With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set: a private Supabase Storage bucket
//    (SUPABASE_BUCKET, default "uploads"). Files are only ever read by this server.
//  - Otherwise: the SM_UPLOAD_DIR folder on this machine.
//
// Files are addressed by a path relative to the store, e.g. "requests/SM-R-000001/ab12.jpg".
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { UPLOAD_DIR } from './constants.js';

const key = (path) => path.replace(/\\/g, '/');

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
/** @type {{ describe: string, put: (path: string, bytes: Buffer, mime: string) => Promise<void>, get: (path: string) => Promise<Buffer | null>, remove: (path: string) => Promise<void> }} */
export const storage = useSupabase ? await supabaseStore() : diskStore();

/** Sends a stored file as the response, or returns false when it is missing. */
export async function sendStoredFile(res, path, mime) {
  const bytes = path ? await storage.get(path) : null;
  if (!bytes) return false;
  res.set({ 'Content-Type': mime || 'application/octet-stream', 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
  res.send(bytes);
  return true;
}

/** Removes stored files after the database change that dropped them has been committed. Failures are logged, not thrown. */
export async function removeStoredFiles(paths) {
  for (const p of paths) {
    if (p) await storage.remove(p).catch((err) => console.error(`[storage] could not remove ${p}: ${err.message}`));
  }
}
