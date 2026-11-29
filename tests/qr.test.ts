import test from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { encodeQr, inspectQrText, QR_MAX_UTF8_BYTES, QR_QUIET_ZONE, QrInputError } from '../src/lib/qr';

// A separate decoder checks actual module placement, error correction and
// UTF-8 bytes; no snapshots of the encoder's own output or mock QR generator.
async function decode(text: string) {
  const code = await encodeQr(text);
  const scale = 4, width = (code.size + QR_QUIET_ZONE * 2) * scale;
  const data = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    const index = (y * width + x) * 4;
    const dark = code.get(Math.floor(x / scale) - QR_QUIET_ZONE, Math.floor(y / scale) - QR_QUIET_ZONE);
    data[index] = data[index + 1] = data[index + 2] = dark ? 0 : 255;
    data[index + 3] = 255;
  }
  const decoded = jsQR(data, width, width, { inversionAttempts: 'dontInvert' });
  assert.ok(decoded, 'independent decoder must find the generated QR code');
  assert.equal(decoded.data, text);
  assert.deepEqual(decoded.binaryData, [...new TextEncoder().encode(text)]);
  return decoded;
}

test('QR preserves URLs, Unicode, whitespace, line breaks and binary control characters', async () => {
  for (const text of [
    'https://example.com/path?a=1&a=2#fragment',
    'https://例子.测试/路径?q=中文&emoji=😀#片段',
    'DevPocket · 中文 👩🏽‍💻 café e\u0301 日本語 العربية',
    '  first\nsecond\t\n ', ' ', '\u0000\u0001\u007f\ufeff',
    '1234567890'.repeat(60),
  ]) await decode(text);
});

test('QR reports UTF-8 byte counts, rejects empty input and never trims user content', async () => {
  for (const text of ['', 'a', '中', '😀', 'e\u0301', '\r\n', '  ', '👩🏽‍💻']) {
    assert.equal(inspectQrText(text).bytes, new TextEncoder().encode(text).length);
  }
  assert.equal(inspectQrText('').problem, 'empty');
  assert.equal(inspectQrText('  ').problem, undefined);
  await assert.rejects(encodeQr(''), (error: unknown) => error instanceof QrInputError && error.problem === 'empty');
});

test('QR rejects malformed UTF-16 rather than silently replacing characters with U+FFFD', async () => {
  for (const text of ['\ud800', '\udfff', 'before\ud800after', '\udfff\ud800', '😀\ud800']) {
    assert.equal(inspectQrText(text).problem, 'unicode');
    await assert.rejects(encodeQr(text), (error: unknown) => error instanceof QrInputError && error.problem === 'unicode');
  }
  await decode('\ufffd'); // An intentional replacement character is valid text.
});

test('QR accepts the exact UTF-8/ECI/M capacity and rejects one byte over it', async () => {
  const maximums = ['a'.repeat(QR_MAX_UTF8_BYTES), '中'.repeat(776) + 'ab', '😀'.repeat(582) + 'ab'];
  for (const text of maximums) {
    assert.equal(inspectQrText(text).bytes, QR_MAX_UTF8_BYTES);
    assert.equal(inspectQrText(text).problem, undefined);
    assert.equal((await decode(text)).version, 40);
    assert.equal(inspectQrText(text + 'x').problem, 'capacity');
    await assert.rejects(encodeQr(text + 'x'), (error: unknown) => error instanceof QrInputError && error.problem === 'capacity');
  }
  assert.equal(inspectQrText('😀'.repeat(583)).problem, 'capacity');
  assert.equal(inspectQrText('0'.repeat(100_000)).problem, 'capacity');
});
