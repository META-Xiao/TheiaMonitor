import type { CoordinateBoundary, ProcessedImageData } from '../serial/image-processor';
import { fittedPerspectiveView, isIpmSourcePointValid, projectImagePointToOutput, projectOutputPointToImage, warpPerspectiveWithHomography,
  type HomographyMatrix } from './inversePerspective';
import type { IpmSourceRegion, NearLateralCorrection } from './ipmMcuProtocol';

type IpmView = NonNullable<ReturnType<typeof fittedPerspectiveView>>;

// MCU 用原图黄色线组的五点闭环表示斑马线框；普通循迹组仍逐点绘制。
function isZebraBox(line: CoordinateBoundary): boolean {
  if (line.space !== 'image' || line.color !== 0xffe0 || line.points.length !== 5) return false;
  const [a, b, c, d, close] = line.points;
  return a.x < b.x && a.y < d.y && a.y === b.y && b.x === c.x &&
    c.y === d.y && d.x === a.x && close.x === a.x && close.y === a.y;
}

function isCrossCornerMarker(line: CoordinateBoundary): boolean {
  return line.space === 'image' &&
    ((line.color === 0xf81f && line.points.length === 9) ||
      (line.color === 0x07ff && line.points.length === 4));
}

function drawSegment(pixels: Uint8ClampedArray, width: number, color: number[],
  x: number, y: number, endX: number, endY: number): void {
  const dx = Math.abs(endX - x), dy = -Math.abs(endY - y);
  const sx = x < endX ? 1 : -1, sy = y < endY ? 1 : -1;
  let error = dx + dy;
  while (true) {
    pixels.set(color, (y * width + x) * 4);
    if (x === endX && y === endY) break;
    const twice = 2 * error;
    if (twice >= dy) { error += dy; x += sx; }
    if (twice <= dx) { error += dx; y += sy; }
  }
}

/** Overview、Vision与录像使用同一坐标层；IPM点不经原图栅格化再投影。 */
export function renderVisionFrame(frame: ProcessedImageData, matrix: HomographyMatrix,
  view?: IpmView, smoothing = true, showOverlay = true, destination?: Uint8ClampedArray,
  nearCorrection?: NearLateralCorrection, sourceRegion?: IpmSourceRegion): Uint8ClampedArray {
  const width = view?.width ?? frame.width, height = view?.height ?? frame.height;
  let pixels: Uint8ClampedArray;
  if (view) {
    pixels = warpPerspectiveWithHomography(frame.pixelData, frame.width, frame.height,
      view.matrix, width, height, smoothing, destination, nearCorrection, sourceRegion, view.offsetX);
  } else if (destination?.length === frame.pixelData.length) {
    destination.set(frame.pixelData);
    pixels = destination;
  } else {
    pixels = new Uint8ClampedArray(frame.pixelData);
  }
  if (!showOverlay || !frame.boundaries?.length) return pixels;

  for (const line of frame.boundaries ?? []) {
    const color = [((line.color >> 11) & 31) << 3, ((line.color >> 5) & 63) << 2, (line.color & 31) << 3, 255];
    const connect = isZebraBox(line) || isCrossCornerMarker(line);
    let lastX = -1, lastY = 0;
    for (const point of line.points) {
      let projected = point;
      if (view && line.space === 'image') {
        if (!isIpmSourcePointValid(point, sourceRegion)) { lastX = -1; continue; }
        const output = projectImagePointToOutput(point, view.matrix, nearCorrection, view.offsetX);
        if (connect && !output) { lastX = -1; continue; }
        projected = output ?? point;
      } else if (view && line.space === 'ipm') {
        projected = { x: point.x + view.offsetX, y: point.y + view.offsetY };
      } else if (!view && line.space === 'ipm') {
        projected = projectOutputPointToImage(point, matrix, nearCorrection) ?? point;
      }
      const x = Math.round(projected.x);
      const y = Math.round(projected.y);
      if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x < width && y >= 0 && y < height) {
        if (connect && lastX >= 0) drawSegment(pixels, width, color, lastX, lastY, x, y);
        else pixels.set(color, (y * width + x) * 4);
        if (connect) { lastX = x; lastY = y; }
      } else {
        lastX = -1;
      }
    }
  }
  return pixels;
}
