import type { HomographyMatrix } from './inversePerspective';

export interface NearLateralCorrection {
  enabled: boolean;
  sourceRowStartPx: number;
  sourceRowEndPx: number;
  centerOutputXPx: number;
  scaleStart: number;
  scaleEnd: number;
}

export interface IpmSourceRegion {
  validTopPx: number;
  validRectPxXyxy: [number, number, number, number];
  excludedRectPxXyxy?: [number, number, number, number];
}

export const DEFAULT_NEAR_LATERAL_CORRECTION: NearLateralCorrection = {
  enabled: true,
  sourceRowStartPx: 90,
  sourceRowEndPx: 119,
  centerOutputXPx: 92,
  scaleStart: 1,
  scaleEnd: 1.115,
};

export const DEFAULT_IPM_SOURCE_REGION: IpmSourceRegion = {
  validTopPx: 7,
  validRectPxXyxy: [0, 7, 188, 120],
  excludedRectPxXyxy: [68, 82, 112, 120],
};

export interface IpmMcuConfiguration {
  protocol: 'theia.ipm';
  version: 1;
  source_px: [number, number];
  output_px: [number, number];
  enabled: boolean;
  linear_sampling: boolean;
  homography_image_to_output_px: HomographyMatrix;
  ground_plane_source_valid_top_px: number;
  ground_plane_source_valid_rect_px_xyxy: [number, number, number, number];
  excluded_source_rect_px_xyxy?: [number, number, number, number];
  near_lateral_correction: {
    enabled: boolean;
    source_row_start_px: number;
    source_row_end_px: number;
    center_output_x_px: number;
    scale_start: number;
    scale_end: number;
  };
}

export function createIpmMcuConfiguration(
  settings: {
    matrix: HomographyMatrix;
    enabled: boolean;
    smoothing: boolean;
    sourceRegion: IpmSourceRegion;
  },
  nearCorrection: NearLateralCorrection,
): IpmMcuConfiguration {
  return {
    protocol: 'theia.ipm',
    version: 1,
    source_px: [188, 120],
    output_px: [188, 120],
    enabled: settings.enabled,
    linear_sampling: settings.smoothing,
    homography_image_to_output_px: settings.matrix.map(row => [...row]) as HomographyMatrix,
    ground_plane_source_valid_top_px: settings.sourceRegion.validTopPx,
    ground_plane_source_valid_rect_px_xyxy: [...settings.sourceRegion.validRectPxXyxy],
    ...(settings.sourceRegion.excludedRectPxXyxy
      ? { excluded_source_rect_px_xyxy: [...settings.sourceRegion.excludedRectPxXyxy] as [number, number, number, number] }
      : {}),
    near_lateral_correction: {
      enabled: nearCorrection.enabled,
      source_row_start_px: nearCorrection.sourceRowStartPx,
      source_row_end_px: nearCorrection.sourceRowEndPx,
      center_output_x_px: nearCorrection.centerOutputXPx,
      scale_start: nearCorrection.scaleStart,
      scale_end: nearCorrection.scaleEnd,
    },
  };
}

function tupleFromUnknown(value: unknown): [number, number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(item => typeof item === 'number' && Number.isFinite(item))) return null;
  return value as [number, number, number, number];
}

export function parseIpmSourceRegion(value: unknown): IpmSourceRegion | null {
  if (!value || typeof value !== 'object') return null;
  const root = value as Record<string, unknown>;
  const candidateValue = root.source_region ?? root.sourceRegion ?? root;
  if (!candidateValue || typeof candidateValue !== 'object') return null;
  const candidate = candidateValue as Record<string, unknown>;
  const validTop = candidate.ground_plane_source_valid_top_px ?? candidate.validTopPx;
  const validRect = tupleFromUnknown(candidate.ground_plane_source_valid_rect_px_xyxy ?? candidate.validRectPxXyxy);
  const excludedRect = tupleFromUnknown(candidate.excluded_source_rect_px_xyxy ?? candidate.excludedRectPxXyxy);
  if (typeof validTop !== 'number' || !Number.isFinite(validTop) || !validRect) return null;
  return {
    validTopPx: validTop,
    validRectPxXyxy: validRect,
    excludedRectPxXyxy: excludedRect ?? undefined,
  };
}

export function parseNearLateralCorrection(value: unknown): NearLateralCorrection | null {
  if (!value || typeof value !== 'object') return null;
  const root = value as Record<string, unknown>;
  const candidate = root.near_lateral_correction ?? root.nearLateralCorrection ?? root;
  if (!candidate || typeof candidate !== 'object') return null;
  const record = candidate as Record<string, unknown>;
  const sourceRowStartPx = record.source_row_start_px ?? record.sourceRowStartPx;
  const sourceRowEndPx = record.source_row_end_px ?? record.sourceRowEndPx;
  const centerOutputXPx = record.center_output_x_px ?? record.centerOutputXPx;
  const scaleStart = record.scale_start ?? record.scaleStart;
  const scaleEnd = record.scale_end ?? record.scaleEnd;
  const enabled = record.enabled === undefined ? true : record.enabled;
  const values = [sourceRowStartPx, sourceRowEndPx, centerOutputXPx, scaleStart, scaleEnd];
  if (typeof enabled !== 'boolean' || !values.every(item => typeof item === 'number' && Number.isFinite(item))) return null;
  if ((sourceRowEndPx as number) <= (sourceRowStartPx as number) || (scaleStart as number) <= 0 || (scaleEnd as number) <= 0) return null;
  return {
    enabled,
    sourceRowStartPx: sourceRowStartPx as number,
    sourceRowEndPx: sourceRowEndPx as number,
    centerOutputXPx: centerOutputXPx as number,
    scaleStart: scaleStart as number,
    scaleEnd: scaleEnd as number,
  };
}
