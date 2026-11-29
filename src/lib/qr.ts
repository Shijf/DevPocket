import type { Bitmap2D } from 'lean-qr';

// Version 40, correction M: 18,672 data bits, less ECI 26 (12 bits),
// byte-mode marker (4 bits) and byte count (16 bits). Always encode UTF-8
// explicitly so capacity and decoding do not depend on the input alphabet.
export const QR_MAX_UTF8_BYTES = 2330;
export const QR_QUIET_ZONE = 4;
export type QrInputProblem = 'empty' | 'unicode' | 'capacity';

export function inspectQrText(text: string): { bytes: number; problem?: QrInputProblem } {
  let bytes = 0, malformed = false;
  for (const character of text) {
    const point = character.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) malformed = true;
    bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
  }
  return {
    bytes,
    problem: !text ? 'empty' : malformed ? 'unicode' : bytes > QR_MAX_UTF8_BYTES ? 'capacity' : undefined,
  };
}

export class QrInputError extends Error {
  constructor(readonly problem: QrInputProblem) {
    super(`QR input: ${problem}`);
    this.name = 'QrInputError';
  }
}

export async function encodeQr(text: string): Promise<Bitmap2D> {
  const { problem } = inspectQrText(text);
  if (problem) throw new QrInputError(problem);
  // A local Vite chunk, never a CDN or remote generation request.
  const { generate, mode, correction } = await import('lean-qr');
  return generate(mode.utf8(text), {
    minVersion: 1, maxVersion: 40,
    minCorrectionLevel: correction.M, maxCorrectionLevel: correction.M,
  });
}

export interface QrPng {
  dataUrl: string;
  pixels: number;
  previewPixels: number;
}

export async function createQrPng(text: string): Promise<QrPng> {
  const code = await encodeQr(text);
  const side = code.size + QR_QUIET_ZONE * 2;
  // Integer module sizes, opaque white quiet zone, no smoothing or logo.
  const scale = Math.max(3, Math.ceil(512 / side));
  const dataUrl = code.toDataURL({
    type: 'image/png', scale, pad: QR_QUIET_ZONE,
    on: [0, 0, 0, 255], off: [255, 255, 255, 255],
  });
  if (!dataUrl.startsWith('data:image/png;base64,')) throw new Error('QR PNG rendering failed');
  return {
    dataUrl, pixels: side * scale,
    previewPixels: side * Math.max(1, Math.floor(208 / side)),
  };
}
