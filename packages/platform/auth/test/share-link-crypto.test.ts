import { describe, expect, it } from 'vitest';
import { decryptToken, deriveShareLinkKey, encryptToken } from '../src/phrase/share-link-crypto';

const key = deriveShareLinkKey('s'.repeat(40));
const swap = (stored: string, index: number, to: (part: string) => string) =>
  stored.split('.').map((p, i) => (i === index ? to(p) : p)).join('.');
const flip = (part: string) => {
  const bytes = Buffer.from(part, 'base64url');
  bytes[0] = (bytes[0] ?? 0) ^ 1;
  return bytes.toString('base64url');
};

describe('share link token encryption', () => {
  it('derives a stable 32-byte key per secret', () => {
    expect(key).toHaveLength(32);
    expect(deriveShareLinkKey('s'.repeat(40)).equals(key)).toBe(true);
    expect(deriveShareLinkKey('t'.repeat(40)).equals(key)).toBe(false);
  });
  it('round-trips a token and stores it as v1.iv.tag.ciphertext', () => {
    const stored = encryptToken(key, 'link-1', 'tok-abc');
    expect(stored).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(stored).not.toContain('tok-abc');
    expect(decryptToken(key, 'link-1', stored)).toBe('tok-abc');
  });
  it('uses a fresh IV on every call', () => {
    const a = encryptToken(key, 'link-1', 'tok');
    const b = encryptToken(key, 'link-1', 'tok');
    expect(a).not.toBe(b);
    expect(a.split('.')[1]).not.toBe(b.split('.')[1]);
  });
  it('returns null under a different key', () => {
    expect(decryptToken(deriveShareLinkKey('rotated'.repeat(8)), 'link-1', encryptToken(key, 'link-1', 'tok'))).toBeNull();
  });
  it('returns null when the ciphertext or tag was tampered with', () => {
    const stored = encryptToken(key, 'link-1', 'tok');
    expect(decryptToken(key, 'link-1', swap(stored, 3, flip))).toBeNull();
    expect(decryptToken(key, 'link-1', swap(stored, 2, flip))).toBeNull();
  });
  it('returns null for another link id', () => {
    expect(decryptToken(key, 'link-2', encryptToken(key, 'link-1', 'tok'))).toBeNull();
  });
  it('returns null for an unknown version or malformed value', () => {
    const stored = encryptToken(key, 'link-1', 'tok');
    expect(decryptToken(key, 'link-1', swap(stored, 0, () => 'v2'))).toBeNull();
    for (const bad of ['', 'v1', 'v1.a.b', 'v1.a.b.c.d', 'garbage']) expect(decryptToken(key, 'link-1', bad)).toBeNull();
  });
});
