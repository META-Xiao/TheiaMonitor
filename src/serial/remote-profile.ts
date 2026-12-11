import { encodeRemoteCommand, REMOTE_MAX_ANGLE_MDEG, remoteRequestId } from './remote-control';

export type VehicleProfile = {
  model: 'da';
  speed: number;
  maxSpeed: number;
  angle: number;
  maxAngle: number;
  wheelbase: number;
  track: number;
};

const TIMEOUT_MS = 1000;
function decodeProfile(fields: string[]): VehicleProfile | null {
  const [model, ...values] = fields;
  if (model !== 'da' || values.length !== 6 || !values.every(value => /^[1-9][0-9]{0,4}$/.test(value))) return null;
  const [speed, maxSpeed, angle, maxAngle, wheelbase, track] = values.map(Number);
  if (speed !== maxSpeed || maxSpeed > 3000 || angle !== maxAngle || maxAngle > REMOTE_MAX_ANGLE_MDEG || track >= 2 * wheelbase) return null;
  return { model, speed, maxSpeed, angle, maxAngle, wheelbase, track };
}

export class RemoteProfileClient {
  private pending?: {
    id: string;
    timer: ReturnType<typeof setTimeout>;
    resolve: (profile: VehicleProfile) => void;
    reject: (error: Error) => void;
  };
  private writeCount = 0;

  constructor(private readonly write: (bytes: Uint8Array) => Promise<void>) {}

  get isWriting(): boolean { return this.writeCount !== 0; }

  getProfile(): Promise<VehicleProfile> {
    if (this.pending || this.isWriting) return Promise.reject(new Error('A vehicle profile request is already in progress.'));
    const id = remoteRequestId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.takePending()?.reject(this.isWriting
          ? new Error('Serial write timed out. Reconnect the remote serial port.')
          : new Error('No vehicle profile response.'));
      }, TIMEOUT_MS);
      this.pending = { id, timer, resolve, reject };
      this.writeCount++;
      void this.write(encodeRemoteCommand(`rc get ${id}`)).catch(() => {
        if (this.pending?.id === id) this.cancel('Failed to request the vehicle profile.');
      }).finally(() => { this.writeCount--; });
    });
  }

  acceptReply(text: string, flags: number): void {
    const [prefix, command, id, ...fields] = text.split(' ');
    if (prefix !== 'rc' || !this.pending || this.pending.id !== id) return;
    if (command === 'profile' && flags === 1) {
      const profile = decodeProfile(fields);
      if (profile) this.takePending()?.resolve(profile);
      else this.cancel('Invalid vehicle profile. Expected angle-based differential steering (da).');
    }
  }

  cancel(message: string): void {
    this.takePending()?.reject(new Error(message));
  }

  private takePending() {
    const pending = this.pending;
    this.pending = undefined;
    if (pending) clearTimeout(pending.timer);
    return pending;
  }
}
