import { describe, expect, it } from 'vitest';
import { ImageFrameProcessor } from '../image-processor';
import { FrameParser } from '../parser';
import { Codec, PixelFormat, type ImageFrame } from '../protocol';
import { expandedPerspectiveView, fittedPerspectiveView, projectImagePointToOutput, projectOutputPointToImage, warpPerspectiveWithHomography, type HomographyMatrix } from '../../utils/inversePerspective';
import type { IpmSourceRegion, NearLateralCorrection } from '../../utils/ipmMcuProtocol';
import { renderVisionFrame } from '../../utils/visionFrame';
import { canUseInfiniteIpmView, DEFAULT_IPM_MATRIX, getIpmView, ipmEnabled } from '../../stores/vision';

const matrix: HomographyMatrix = [[1, 0, -10], [0, 1, -20], [0, 0, 1]];
const processor = new ImageFrameProcessor({ imageWidth: 4, imageHeight: 3, fps: 25 });
const section = [2, 0, 0xf8, 0, 1, 0, 1, 0, 1, 1, 7, 0xe0, 1, 0xff, 0xf8, 0xff, 0xed];
function frame(boundaries = section): ImageFrame {
  const payload = new Uint8Array([...Array(12).fill(60), ...boundaries]);
  return { type: 'IMAGE', frameId: 0, width: 4, height: 3, pixelFormat: PixelFormat.Gray8,
    codec: Codec.CoordinateBoundary, format: 0x17, payload, length: payload.length + 5, checksum: 0 };
}
const pixel = (data: Uint8ClampedArray, x: number, y: number, width = 4) =>
  Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));

describe('Codec 7 RAW + Line Overlay', () => {
  it.each([
    {
      name: 'Gray8',
      hex: 'CC 00 16 00 01 02 02 17 00 40 80 FF 01 00 F8 00 02 00 00 00 00 00 01 00 01 BA',
      boundaries: [{ space: 'image', color: 0xf800, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }],
    },
    {
      name: 'Binary1 with a partial final byte',
      hex: 'CC 00 10 00 01 03 03 07 80 80 01 00 00 1F 01 00 02 00 02 0F',
      boundaries: [{ space: 'image', color: 0x001f, points: [{ x: 2, y: 2 }] }],
    },
  ])('parses and decodes a $name frame from the wire', ({ hex, boundaries }) => {
    const bytes = Uint8Array.from(hex.split(' '), (byte) => parseInt(byte, 16));
    const [parsed] = new FrameParser().parse(bytes);
    if (!(parsed && 'type' in parsed && parsed.type === 'IMAGE')) {
      throw new Error('Expected a valid image frame');
    }

    const image = processor.process(parsed);
    expect(image.boundaries).toEqual(boundaries);
    expect(pixel(image.pixelData, image.width - 1, image.height - 1, image.width))
      .toEqual([255, 255, 255, 255]);
  });

  it('rejects overlay frames with an RGB565 base image', () => {
    const rgb565 = frame([0]);
    rgb565.pixelFormat = PixelFormat.RGB565;
    rgb565.format = 0x27;
    expect(() => processor.process(rgb565)).toThrow('only supports Binary1/Gray8');
  });

  it('decodes signed coordinates and keeps the image free of baked overlays', () => {
    const result = processor.process(frame());
    expect(result.boundaries).toEqual([
      { space: 'image', color: 0xf800, points: [{ x: 1, y: 1 }] },
      { space: 'ipm', color: 0x07e0, points: [{ x: -8, y: -19 }] },
    ]);
    expect(pixel(result.pixelData, 1, 1)).toEqual([60, 60, 60, 255]);
  });

  it('renders selected edge and inverse-projected center in the source view', () => {
    const result = processor.process(frame());
    const pixels = renderVisionFrame(result, matrix);
    expect(pixel(pixels, 1, 1)).toEqual([248, 0, 0, 255]);
    expect(pixel(pixels, 2, 1)).toEqual([0, 252, 0, 255]);
    expect(pixel(result.pixelData, 2, 1)).toEqual([60, 60, 60, 255]);
    const changed: HomographyMatrix = [[1, 0, -9], [0, 1, -20], [0, 0, 1]];
    expect(pixel(renderVisionFrame(result, changed), 1, 1)).toEqual([0, 252, 0, 255]);
    expect(pixel(renderVisionFrame(result, changed), 2, 1)).toEqual([60, 60, 60, 255]);
  });

  describe('zebra box', () => {
    // Matches the MCU wire order: top-left, top-right, bottom-right, bottom-left, top-left.
    const corners = [0, 0, 0, 0, 0, 3, 0, 0, 0, 3, 0, 2, 0, 0, 0, 2];
    const closed = [5, ...corners, ...corners.slice(0, 4)];
    const yellow = [248, 252, 0, 255];
    const gray = [60, 60, 60, 255];

    it('connects the yellow corners on all four sides without filling the box', () => {
      const zebra = processor.process(frame([1, 0, 0xff, 0xe0, ...closed]));
      const result = renderVisionFrame(zebra, matrix);
      for (const [x, y] of [[1, 0], [3, 1], [2, 2], [0, 1]]) expect(pixel(result, x, y)).toEqual(yellow);
      expect(pixel(result, 1, 1)).toEqual(gray);
      expect(renderVisionFrame(zebra, matrix, undefined, true, false)).toEqual(zebra.pixelData);
    });

    it('connects the projected corners in the IPM view', () => {
      const zebra = processor.process(frame([1, 0, 0xff, 0xe0, ...closed]));
      const view = { width: 8, height: 5, offsetX: 1, offsetY: 1,
        matrix: [[1, 1, 1], [0, 1, 1], [0, 0, 1]] as HomographyMatrix };
      const result = renderVisionFrame(zebra, matrix, view, false);
      for (const [x, y] of [[2, 1], [5, 2], [4, 3], [2, 2]]) expect(pixel(result, x, y, 8)).toEqual(yellow);
      expect(pixel(result, 3, 2, 8)).toEqual(gray);
    });

    it.each([
      { name: 'red edge', space: 0, color: [0xf8, 0], points: closed, expected: [248, 0, 0, 255] },
      { name: 'blue edge', space: 0, color: [0, 0x1f], points: closed, expected: [0, 0, 248, 255] },
      { name: 'green centerline', space: 1, color: [7, 0xe0], points: closed, expected: [0, 252, 0, 255] },
      { name: 'open yellow group', space: 0, color: [0xff, 0xe0], points: [4, ...corners], expected: yellow },
    ])('leaves a $name as individual dots', ({ space, color, points, expected }) => {
      const dots = processor.process(frame([1, space, ...color, ...points]));
      const result = renderVisionFrame(dots, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
      expect(pixel(result, 0, 0)).toEqual(expected);
      expect(pixel(result, 1, 0)).toEqual(gray);
    });
  });

  it('can hide Codec 7 boundaries without changing the base image', () => {
    const result = processor.process(frame());
    const pixels = renderVisionFrame(result, matrix, undefined, true, false);
    expect(pixel(pixels, 1, 1)).toEqual([60, 60, 60, 255]);
    expect(pixel(pixels, 2, 1)).toEqual([60, 60, 60, 255]);
  });

  it('draws IPM points directly with the same display translation as the image', () => {
    const result = processor.process(frame());
    const view = fittedPerspectiveView(matrix, 4, 3)!;
    expect([view.width, view.height, view.offsetX, view.offsetY]).toEqual([4, 3, 10, 20]);
    const pixels = renderVisionFrame(result, matrix, view, false);
    expect(pixel(pixels, 1, 1)).toEqual([248, 0, 0, 255]);
    expect(pixel(pixels, 2, 1)).toEqual([0, 252, 0, 255]);
  });

  it('renders into reusable source and IPM buffers without retaining stale pixels', () => {
    const result = processor.process(frame());
    const sourceBuffer = new Uint8ClampedArray(result.pixelData.length).fill(17);
    const sourceRendered = renderVisionFrame(result, matrix, undefined, true, true, sourceBuffer);
    expect(sourceRendered).toBe(sourceBuffer);
    expect(sourceRendered).toEqual(renderVisionFrame(result, matrix));

    const view = fittedPerspectiveView(matrix, 4, 3)!;
    const ipmBuffer = new Uint8ClampedArray(view.width * view.height * 4).fill(17);
    const ipmRendered = renderVisionFrame(result, matrix, view, false, true, ipmBuffer);
    expect(ipmRendered).toBe(ipmBuffer);
    expect(ipmRendered).toEqual(renderVisionFrame(result, matrix, view, false));
  });

  it('clears old lines on empty and RAW frames', () => {
    processor.process(frame());
    expect(processor.process(frame([0])).boundaries).toEqual([]);
    const empty = processor.process(frame([2, 0, 0xf8, 0, 0, 1, 7, 0xe0, 0]));
    expect(renderVisionFrame(empty, matrix)).toEqual(empty.pixelData);
    const raw = frame(); raw.codec = Codec.RAW; raw.payload = raw.payload.slice(0, 12);
    expect(processor.process(raw).boundaries).toBeUndefined();
  });

  it.each([[], [1], [1, 0, 0, 0], [1, 0, 0, 0, 1], [1, 2, 0, 0, 0], [0, 1]])(
    'rejects truncated, unknown-space or trailing data: %j', (...data) => {
      expect(() => processor.process(frame(data))).toThrow();
    });

  it('applies near lateral correction once in each direction', () => {
    const identity: HomographyMatrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const correction: NearLateralCorrection = {
      enabled: true, sourceRowStartPx: 0, sourceRowEndPx: 3, centerOutputXPx: 1, scaleStart: 1, scaleEnd: 2,
    };
    expect(projectImagePointToOutput({ x: 2, y: 2 }, identity, correction)?.x).toBeCloseTo(2.6666666667);
    expect(projectOutputPointToImage({ x: 2.6666666667, y: 2 }, identity, correction)?.x).toBeCloseTo(2);
  });

  it('rejects bilinear samples touching the excluded source rectangle', () => {
    const identity: HomographyMatrix = [[1, 0, -0.5], [0, 1, 0], [0, 0, 1]];
    const source = new Uint8ClampedArray(4 * 3 * 4);
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 4; x++) source[(y * 4 + x) * 4] = x + 1;
    }
    const region: IpmSourceRegion = { validTopPx: 0, validRectPxXyxy: [0, 0, 4, 3], excludedRectPxXyxy: [2, 2, 4, 3] };
    const output = warpPerspectiveWithHomography(source, 4, 3, identity, 4, 3, true, undefined, undefined, region);
    expect(Array.from(output.slice((2 * 4 + 1) * 4, (2 * 4 + 1) * 4 + 4))).toEqual([0, 0, 0, 0]);
    expect(Array.from(output.slice((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4))).toEqual([2, 0, 0, 0]);
  });

  it('does not draw image-space overlays outside the calibrated IPM source region', () => {
    const result = processor.process(frame());
    result.boundaries = [{ space: 'image', color: 0xf800, points: [{ x: 2, y: 2 }] }];
    const identity: HomographyMatrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const view = expandedPerspectiveView(identity, 4, 3, 4, 3, 0)!;
    const region: IpmSourceRegion = { validTopPx: 0, validRectPxXyxy: [0, 0, 4, 3], excludedRectPxXyxy: [2, 2, 4, 3] };
    expect(pixel(renderVisionFrame(result, identity, view, false, true, undefined, undefined, region), 2, 2)).toEqual([0, 0, 0, 0]);
  });

  it('uses the Trace-Vector five-times expanded output window', () => {
    expect(ipmEnabled.value).toBe(true);
    expect(fittedPerspectiveView(DEFAULT_IPM_MATRIX, 188, 120)).toBeNull();
    const view = getIpmView(DEFAULT_IPM_MATRIX, 188, 120)!;
    expect([view.width, view.height, view.offsetX, view.offsetY]).toEqual([940, 600, 376, 480]);
    expect(view.matrix[0][2]).toBeCloseTo(DEFAULT_IPM_MATRIX[0][2] + 376);
    expect(view.matrix[1][2]).toBeCloseTo(DEFAULT_IPM_MATRIX[1][2] + 480);
    expect(getIpmView(matrix, 4, 3)).toEqual(expandedPerspectiveView(matrix, 4, 3, 4, 3));
  });

  it('supports original, finite expanded and bounded full-footprint IPM views', () => {
    expect([getIpmView(matrix, 4, 3, 0)?.width, getIpmView(matrix, 4, 3, 0)?.height]).toEqual([4, 3]);
    expect([getIpmView(matrix, 4, 3, 2)?.width, getIpmView(matrix, 4, 3, 2)?.height]).toEqual([8, 6]);
    expect(canUseInfiniteIpmView(matrix, 4, 3)).toBe(true);
    expect(getIpmView(matrix, 4, 3, 'infinite')).toEqual(fittedPerspectiveView(matrix, 4, 3));
    expect(canUseInfiniteIpmView(DEFAULT_IPM_MATRIX, 188, 120)).toBe(false);
    expect(getIpmView(DEFAULT_IPM_MATRIX, 188, 120, 'infinite')).toBeNull();
  });

  it('rejects singular matrices, a horizon inside the image and oversized output', () => {
    expect(fittedPerspectiveView([[0, 0, 0], [0, 0, 0], [0, 0, 0]], 4, 3)).toBeNull();
    expect(fittedPerspectiveView([[1, 0, 0], [0, 1, 0], [1, 0, -1]], 4, 3)).toBeNull();
    expect(fittedPerspectiveView([[1e6, 0, 0], [0, 1, 0], [0, 0, 1]], 4, 3)).toBeNull();
  });
});
