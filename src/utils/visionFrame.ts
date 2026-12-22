import type { ProcessedImageData } from '../serial/image-processor';
import { fittedPerspectiveView, isIpmSourcePointValid, projectImagePointToOutput, projectOutputPointToImage, warpPerspectiveWithHomography,
  type HomographyMatrix } from './inversePerspective';
import type { IpmSourceRegion, NearLateralCorrection } from './ipmMcuProtocol';

type IpmView = NonNullable<ReturnType<typeof fittedPerspectiveView>>;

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
    for (const point of line.points) {
      let projected = point;
      if (view && line.space === 'image') {
        if (!isIpmSourcePointValid(point, sourceRegion)) continue;
        projected = projectImagePointToOutput(point, view.matrix, nearCorrection, view.offsetX) ?? point;
      } else if (view && line.space === 'ipm') {
        projected = { x: point.x + view.offsetX, y: point.y + view.offsetY };
      } else if (!view && line.space === 'ipm') {
        projected = projectOutputPointToImage(point, matrix, nearCorrection) ?? point;
      }
      const x = Math.round(projected.x);
      const y = Math.round(projected.y);
      if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x < width && y >= 0 && y < height) {
        pixels.set(color, (y * width + x) * 4);
      }
    }
  }
  return pixels;
}
