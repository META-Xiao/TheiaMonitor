import { ref, shallowRef } from 'vue';
import type { HomographyMatrix } from '../utils/inversePerspective';

// Trace-Vector visiontest/img/ipm/out/2/calibration.json: image pixels -> IPM pixels (188 x 120).
export const DEFAULT_IPM_MATRIX: HomographyMatrix = [
  [1.3335682459941445, 2.3339683111232183, -29.19069334937322],
  [0.021937244926226014, 4.112063134898632, -16.353706049321843],
  [0.00018434659601870745, 0.024996949862553162, 1.0]
];
export const ipmMatrix = shallowRef<HomographyMatrix>(DEFAULT_IPM_MATRIX);
export const ipmEnabled = ref(true);
export const ipmSmoothing = ref(true);
