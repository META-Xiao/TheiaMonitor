import { describe, expect, it } from 'vitest';
import { FrameParser } from '../parser';
import { calculateChecksum, FRAME_TYPE } from '../protocol';

const header = new TextEncoder().encode('Theia MonitorTHEIAv1');

function frame(type: number, data: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(data.length + 4);
  bytes.set([type, data.length >> 8, data.length & 0xff]);
  bytes.set(data, 3);
  bytes[bytes.length - 1] = calculateChecksum(bytes.subarray(0, -1));
  return bytes;
}

function log(text: string): Uint8Array {
  return frame(FRAME_TYPE.LOG, new TextEncoder().encode(text));
}

function parseChunks(chunks: Uint8Array[]) {
  const buffer = new Uint8Array(header.length + chunks.reduce((size, chunk) => size + 4 + chunk.length, 0));
  const view = new DataView(buffer.buffer);
  buffer.set(header);
  let offset = header.length;
  for (const [index, chunk] of chunks.entries()) {
    view.setUint16(offset, index * 15, true);
    view.setUint16(offset + 2, chunk.length, true);
    buffer.set(chunk, offset + 4);
    offset += 4 + chunk.length;
  }

  const parser = new FrameParser();
  const frames: ReturnType<FrameParser['parse']> = [];
  offset = header.length;
  while (offset + 4 <= buffer.length) {
    const length = view.getUint16(offset + 2, true);
    offset += 4;
    frames.push(...parser.parse(buffer.subarray(offset, offset + length)));
    offset += length;
  }
  return frames;
}

describe('Theia recording format', () => {
  it('parses log and resource frames in separate recorded chunks', () => {
    const resData = Uint8Array.of(50, 32, 3, 128, 62, 244, 1, 90, 0);
    const frames = parseChunks([log('Boot OK'), frame(FRAME_TYPE.RESOURCE, resData), log('Track OK')]);
    expect(frames).toMatchObject([
      { type: 'LOG', logData: 'Boot OK' },
      { type: 'RESOURCE', resData },
      { type: 'LOG', logData: 'Track OK' },
    ]);
  });

  it('parses a frame that spans two recorded chunks', () => {
    const bytes = log('Split frame');
    const frames = parseChunks([bytes.subarray(0, 5), bytes.subarray(5)]);
    expect(frames).toMatchObject([{ type: 'LOG', logData: 'Split frame' }]);
  });

  it('parses multiple frames in one recorded chunk', () => {
    const bytes = Uint8Array.of(...log('First frame'), ...log('Second frame'));
    const frames = parseChunks([bytes]);
    expect(frames).toMatchObject([
      { type: 'LOG', logData: 'First frame' },
      { type: 'LOG', logData: 'Second frame' },
    ]);
  });
});
