import type { GeoPoint } from '../types';

/**
 * Decoder (and a small encoder, used by tests) for the HERE "flexible polyline" format.
 * https://github.com/heremaps/flexible-polyline
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const DECODE: Record<string, number> = {};
for (let i = 0; i < ALPHABET.length; i++) DECODE[ALPHABET[i]] = i;

function readUnsigned(text: string, state: { i: number }): number {
  let result = 0;
  let shift = 0;
  for (;;) {
    const ch = text[state.i++];
    const v = ch === undefined ? undefined : DECODE[ch];
    if (v === undefined) throw new Error('Invalid polyline');
    result += (v & 0x1f) * 2 ** shift;
    if ((v & 0x20) === 0) return result;
    shift += 5;
  }
}

const toSigned = (u: number): number => (u % 2 === 1 ? -(u + 1) / 2 : u / 2);

/** Decodes to latitude/longitude points (a third dimension, if present, is ignored). */
export function decodePolyline(encoded: string): GeoPoint[] {
  const state = { i: 0 };
  const version = readUnsigned(encoded, state);
  if (version !== 1) throw new Error('Unsupported polyline version');
  const header = readUnsigned(encoded, state);
  const precision = header % 16;
  const thirdDim = Math.floor(header / 16) % 8;
  const factor = 10 ** precision;
  const points: GeoPoint[] = [];
  let lat = 0;
  let lng = 0;
  while (state.i < encoded.length) {
    lat += toSigned(readUnsigned(encoded, state));
    lng += toSigned(readUnsigned(encoded, state));
    if (thirdDim !== 0) readUnsigned(encoded, state);
    points.push({ lat: lat / factor, lng: lng / factor });
  }
  return points;
}

function writeUnsigned(value: number): string {
  let v = value;
  let out = '';
  while (v >= 0x20) {
    out += ALPHABET[(v % 0x20) + 0x20];
    v = Math.floor(v / 0x20);
  }
  return out + ALPHABET[v];
}

const fromSigned = (n: number): number => (n < 0 ? -2 * n - 1 : 2 * n);

/** Encodes points (precision 5, no third dimension). Used by tests and to build fixtures. */
export function encodePolyline(points: GeoPoint[], precision = 5): string {
  const factor = 10 ** precision;
  let out = writeUnsigned(1) + writeUnsigned(precision);
  let lat = 0;
  let lng = 0;
  for (const p of points) {
    const la = Math.round(p.lat * factor);
    const ln = Math.round(p.lng * factor);
    out += writeUnsigned(fromSigned(la - lat)) + writeUnsigned(fromSigned(ln - lng));
    lat = la;
    lng = ln;
  }
  return out;
}
