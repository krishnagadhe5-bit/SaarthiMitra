export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (msg) => new HttpError(400, msg, 'bad_request');
export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found.`, 'not_found');
export const conflict = (msg) => new HttpError(409, msg, 'conflict');

/** Trimmed string or throws. Returns undefined for optional empty input. */
export function str(value, name, { required = false, max = 500, min = 0 } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest(`${name} is required.`);
    return undefined;
  }
  if (typeof value !== 'string') throw badRequest(`${name} must be text.`);
  const v = value.trim();
  if (required && !v) throw badRequest(`${name} is required.`);
  if (v.length < min) throw badRequest(`${name} must be at least ${min} characters.`);
  if (v.length > max) throw badRequest(`${name} must be at most ${max} characters.`);
  return v;
}

export function oneOf(value, name, allowed, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest(`${name} is required.`);
    return undefined;
  }
  if (!allowed.includes(value)) throw badRequest(`${name} must be one of: ${allowed.join(', ')}.`);
  return value;
}

export function intParam(value, name) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw badRequest(`Invalid ${name}.`); // ids are 32-bit integers
  return n;
}

// Database errors caused by what the caller sent, not by the server: a number too large for its column, text where a
// number belongs, a hidden NUL character, an impossible date. They are answered as 400 with a plain message.
const INPUT_ERRORS = new Set(['22P02', '22003', '22021', '22007', '22008', '22001']);

/** The 400 answer for a bad-input error from the database or from decoding the request, else null. */
export function inputError(err, code = 'bad_request') {
  if (INPUT_ERRORS.has(err?.code)) return new HttpError(400, 'Some of the information sent is not valid. Please check it and try again.', code);
  if (err instanceof URIError) return new HttpError(400, 'The address of this request is not valid.', code);
  return null;
}

export function pageParams(q) {
  const page = Math.max(1, Math.floor(Number(q.page) || 1));
  const pageSize = Math.min(100, Math.max(5, Math.floor(Number(q.pageSize) || 20)));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/** Escape LIKE wildcards in user search input. */
export const likeTerm = (s) => `%${String(s).replace(/[\\%_]/g, (c) => '\\' + c)}%`;

export function maskPhone(p) {
  if (!p) return p;
  const digits = p.replace(/\D/g, '');
  if (digits.length < 6) return '••••';
  return `${p.startsWith('+') ? '+' + digits.slice(0, digits.length - 10) + ' ' : ''}${digits.slice(-10, -8)}••• ••${digits.slice(-3)}`;
}

export function maskEmail(e) {
  if (!e) return e;
  const [u, d] = e.split('@');
  if (!d) return '•••';
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}`;
}

export function daysAgoIso(days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}
