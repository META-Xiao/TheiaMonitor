import { encodeRemoteCommand, remoteRequestId } from './remote-control';

export type DifferentialSettings = { model: 'differential'; speed: number; radius: number };
export type ServoSettings = { model: 'servo'; speed: number; left: number; right: number };
export type VehicleSettings = DifferentialSettings | ServoSettings;
export type VehicleProfile =
  | (DifferentialSettings & { maxSpeed: number; minRadius: number; maxRadius: number; track: number })
  | (ServoSettings & { maxSpeed: number; maxLeft: number; maxRight: number; wheelbase: number });

const TIMEOUT_MS = 1000;
const MAX_DIMENSION = 99999;
const MAX_ANGLE = 89999;

function positiveInteger(value: number, max: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= max;
}

export function validSettings(profile: VehicleProfile, settings: VehicleSettings): boolean {
  if (!positiveInteger(settings.speed, profile.maxSpeed)) return false;
  if (settings.model === 'differential' && profile.model === 'differential') {
    return positiveInteger(settings.radius, profile.maxRadius) && settings.radius >= profile.minRadius;
  }
  return settings.model === 'servo' && profile.model === 'servo'
    && positiveInteger(settings.left, profile.maxLeft) && positiveInteger(settings.right, profile.maxRight);
}

function decodeProfile(fields: string[]): VehicleProfile | null {
  const [model, ...values] = fields;
  if (!values.every(value => /^[1-9][0-9]{0,4}$/.test(value))) return null;
  const [speed, maxSpeed, first, second, third, fourth, fifth] = values.map(Number);
  if (!positiveInteger(maxSpeed, 99999)) return null;
  let profile: VehicleProfile;
  if (model === 'd' && values.length === 6 && positiveInteger(fourth, MAX_DIMENSION)
      && positiveInteger(third, MAX_DIMENSION) && positiveInteger(second, third)) {
    profile = { model: 'differential', speed, maxSpeed, radius: first, minRadius: second, maxRadius: third, track: fourth };
  } else if (model === 's' && values.length === 7 && positiveInteger(third, MAX_ANGLE)
      && positiveInteger(fourth, MAX_ANGLE) && positiveInteger(fifth, MAX_DIMENSION)) {
    profile = { model: 'servo', speed, maxSpeed, left: first, right: second, maxLeft: third, maxRight: fourth, wheelbase: fifth };
  } else {
    return null;
  }
  return validSettings(profile, profile) ? profile : null;
}

export class RemoteProfileRejected extends Error {
  constructor(readonly reason: string, message: string) {
    super(message);
  }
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
    return this.request('get');
  }

  setProfile(profile: VehicleProfile, settings: VehicleSettings): Promise<VehicleProfile> {
    if (!validSettings(profile, settings)) return Promise.reject(new Error('Settings are outside the vehicle limits.'));
    const values = settings.model === 'differential' ? `${settings.radius} 0` : `${settings.left} ${settings.right}`;
    return this.request('set', ` ${settings.speed} ${values}`).then(applied => {
      if (applied.model !== profile.model) throw new Error('The vehicle reported a different steering type. Read settings again.');
      return applied;
    });
  }

  acceptReply(text: string, flags: number): void {
    const [prefix, command, id, ...fields] = text.split(' ');
    if (prefix !== 'rc' || !this.pending || this.pending.id !== id) return;
    if (command === 'profile' && flags === 1) {
      const profile = decodeProfile(fields);
      if (profile) this.takePending()?.resolve(profile);
      else this.cancel('Invalid settings received from the vehicle.');
    } else if (command === 'profile-error' && flags === 3) {
      const reason = fields.length === 1 ? fields[0] : '';
      const message = reason === 'busy' ? 'Vehicle is busy. Wait until it stops, then retry Apply.'
        : reason === 'range' ? 'The vehicle rejected a value outside its limits.' : 'The vehicle rejected the settings request.';
      this.takePending()?.reject(new RemoteProfileRejected(reason, message));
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

  private request(command: 'get' | 'set', data = ''): Promise<VehicleProfile> {
    if (this.pending || this.isWriting) return Promise.reject(new Error('A settings request is already in progress.'));
    const id = remoteRequestId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const pending = this.takePending();
        pending?.reject(this.isWriting
          ? new Error('Serial write timed out. Reconnect the remote serial port.')
          : new Error('No vehicle settings response.'));
      }, TIMEOUT_MS);
      this.pending = { id, timer, resolve, reject };
      this.writeCount++;
      void this.write(encodeRemoteCommand(`rc ${command} ${id}${data}`)).catch(() => {
        if (this.pending?.id === id) this.cancel('Failed to write vehicle settings to the remote serial port.');
      }).finally(() => { this.writeCount--; });
    });
  }
}
