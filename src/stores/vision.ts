import { ref, shallowRef, watch } from 'vue';
import { expandedPerspectiveView, fittedPerspectiveView, type HomographyMatrix, type PerspectiveViewScale } from '../utils/inversePerspective';
import { DEFAULT_IPM_SOURCE_REGION, DEFAULT_NEAR_LATERAL_CORRECTION, type IpmSourceRegion, type NearLateralCorrection, parseIpmSourceRegion, parseNearLateralCorrection } from '../utils/ipmMcuProtocol';

// Trace-Vector visiontest/img/ipm/out/2/calibration.json: homography_image_to_output_px.
export const DEFAULT_IPM_MATRIX: HomographyMatrix = [
  [-9.16431420734647, -14.510219189575693, 844.901045814603],
  [-0.7500063271560397, -25.13398815892652, 848.2067437881466],
  [-0.006302574177781848, -0.15971596971429344, 1.0],
];

export function getIpmView(
  matrix: HomographyMatrix,
  width: number,
  height: number,
  fieldOfView: PerspectiveViewScale = ipmViewScale.value,
) {
  if (fieldOfView === 'infinite') return fittedPerspectiveView(matrix, width, height);
  return expandedPerspectiveView(matrix, width, height, width, height, fieldOfView);
}

export function canUseInfiniteIpmView(matrix: HomographyMatrix, width: number, height: number): boolean {
  return fittedPerspectiveView(matrix, width, height) !== null;
}

export interface IpmSettings {
  matrix: HomographyMatrix;
  enabled: boolean;
  smoothing: boolean;
  viewScale: PerspectiveViewScale;
  nearLateralCorrection: NearLateralCorrection;
  sourceRegion: IpmSourceRegion;
}

const LAST_IPM_STORAGE_KEY = 'theia-monitor.ipm.last.v1';
const DEFAULT_IPM_STORAGE_KEY = 'theia-monitor.ipm.default.v1';

function cloneMatrix(matrix: HomographyMatrix): HomographyMatrix {
  return matrix.map(row => [...row]) as HomographyMatrix;
}

function cloneNearLateralCorrection(correction: NearLateralCorrection): NearLateralCorrection {
  return { ...correction };
}

function cloneSourceRegion(region: IpmSourceRegion): IpmSourceRegion {
  return {
    ...region,
    validRectPxXyxy: [...region.validRectPxXyxy] as [number, number, number, number],
    excludedRectPxXyxy: region.excludedRectPxXyxy
      ? [...region.excludedRectPxXyxy] as [number, number, number, number]
      : undefined,
  };
}

function cloneSettings(settings: IpmSettings): IpmSettings {
  return {
    ...settings,
    matrix: cloneMatrix(settings.matrix),
    nearLateralCorrection: cloneNearLateralCorrection(settings.nearLateralCorrection),
    sourceRegion: cloneSourceRegion(settings.sourceRegion),
  };
}

function isMatrix(value: unknown): value is HomographyMatrix {
  return Array.isArray(value) && value.length === 3 && value.every(row =>
    Array.isArray(row) && row.length === 3 && row.every(entry => typeof entry === 'number' && Number.isFinite(entry)));
}

function isPerspectiveViewScale(value: unknown): value is PerspectiveViewScale {
  return value === 0 || value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 'infinite';
}

function readSettings(key: string): IpmSettings | null {
  if (typeof window === 'undefined') return null;
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    if (!isMatrix(record.matrix) || typeof record.enabled !== 'boolean' || typeof record.smoothing !== 'boolean') {
      return null;
    }
    const viewScale = isPerspectiveViewScale(record.viewScale) ? record.viewScale : 5;
    return {
      matrix: cloneMatrix(record.matrix),
      enabled: record.enabled,
      smoothing: record.smoothing,
      viewScale,
      nearLateralCorrection: cloneNearLateralCorrection(parseNearLateralCorrection(record.nearLateralCorrection) ?? DEFAULT_NEAR_LATERAL_CORRECTION),
      sourceRegion: cloneSourceRegion(parseIpmSourceRegion(record.sourceRegion) ?? DEFAULT_IPM_SOURCE_REGION),
    };
  } catch {
    return null;
  }
}

function writeSettings(key: string, settings: IpmSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable in privacy-restricted browser contexts.
  }
}

const builtInDefault: IpmSettings = {
  matrix: cloneMatrix(DEFAULT_IPM_MATRIX),
  enabled: true,
  smoothing: true,
  viewScale: 5,
  nearLateralCorrection: cloneNearLateralCorrection(DEFAULT_NEAR_LATERAL_CORRECTION),
  sourceRegion: cloneSourceRegion(DEFAULT_IPM_SOURCE_REGION),
};
const storedDefault = readSettings(DEFAULT_IPM_STORAGE_KEY);
const storedLast = readSettings(LAST_IPM_STORAGE_KEY);
const initialSettings = storedLast ?? storedDefault ?? builtInDefault;
if (initialSettings.viewScale === 'infinite' && !canUseInfiniteIpmView(initialSettings.matrix, 188, 120)) {
  initialSettings.viewScale = 5;
}

export const ipmMatrix = shallowRef<HomographyMatrix>(cloneMatrix(initialSettings.matrix));
export const ipmEnabled = ref(initialSettings.enabled);
export const ipmSmoothing = ref(initialSettings.smoothing);
export const ipmViewScale = ref<PerspectiveViewScale>(initialSettings.viewScale);
export const ipmNearLateralCorrection = shallowRef<NearLateralCorrection>(cloneNearLateralCorrection(initialSettings.nearLateralCorrection));
export const ipmSourceRegion = shallowRef<IpmSourceRegion>(cloneSourceRegion(initialSettings.sourceRegion));
export const ipmDefaultSettings = shallowRef<IpmSettings>(cloneSettings(storedDefault ?? builtInDefault));

export function getIpmSettings(): IpmSettings {
  return {
    matrix: cloneMatrix(ipmMatrix.value),
    enabled: ipmEnabled.value,
    smoothing: ipmSmoothing.value,
    viewScale: ipmViewScale.value,
    nearLateralCorrection: cloneNearLateralCorrection(ipmNearLateralCorrection.value),
    sourceRegion: cloneSourceRegion(ipmSourceRegion.value),
  };
}

export function applyIpmSettings(settings: IpmSettings): void {
  ipmMatrix.value = cloneMatrix(settings.matrix);
  ipmEnabled.value = settings.enabled;
  ipmSmoothing.value = settings.smoothing;
  ipmViewScale.value = settings.viewScale;
  ipmNearLateralCorrection.value = cloneNearLateralCorrection(settings.nearLateralCorrection);
  ipmSourceRegion.value = cloneSourceRegion(settings.sourceRegion);
}

export function setIpmAsDefault(settings: IpmSettings = getIpmSettings()): void {
  const next = cloneSettings(settings);
  ipmDefaultSettings.value = next;
  writeSettings(DEFAULT_IPM_STORAGE_KEY, next);
  applyIpmSettings(next);
}

export function resetIpmToDefault(): void {
  applyIpmSettings(ipmDefaultSettings.value);
}

// Every applied setting becomes the next-session starting point automatically.
watch([ipmMatrix, ipmEnabled, ipmSmoothing, ipmViewScale, ipmNearLateralCorrection, ipmSourceRegion], () => {
  writeSettings(LAST_IPM_STORAGE_KEY, getIpmSettings());
});

watch([ipmMatrix, ipmViewScale], () => {
  if (ipmViewScale.value === 'infinite' && !canUseInfiniteIpmView(ipmMatrix.value, 188, 120)) {
    ipmViewScale.value = 5;
  }
});

// Codec 7 carries track-edge points separately from the image pixels.
export const showCodec7Overlay = ref(true);
