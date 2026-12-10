export const REMOTE_PERIOD_MS = 50;
export const REMOTE_TIMEOUT_MS = 250;
export const REMOTE_MAX_TARGET = 1000;
export const REMOTE_MAX_ANGLE_MDEG = 45000;
const ARM_TIMEOUT_MS = 1000;
const ID_PATTERN = '[0-9A-F]{8}';
const encoder = new TextEncoder();

export function remoteRequestId(): string {
  const nonce = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
  return nonce.toString(16).toUpperCase().padStart(8, '0');
}

export function encodeRemoteCommand(command: string): Uint8Array {
  const bytes = encoder.encode(command);
  let crc = 0xFFFF;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xFFFF;
    }
  }
  return encoder.encode(`${command} *${crc.toString(16).toUpperCase().padStart(4, '0')}\n`);
}

type Reply =
  | { type: 'armed'; request: string; session: string }
  | { type: 'rejected'; request: string; reason: string }
  | { type: 'off'; session: string; reason: string };

const armedPattern = new RegExp(`^rc armed (${ID_PATTERN}) (${ID_PATTERN})$`);
const rejectedPattern = new RegExp(`^rc rejected (${ID_PATTERN}) (busy|unavailable)$`);
const offPattern = new RegExp(`^rc off (${ID_PATTERN}) (disarm|timeout|revoked)$`);

export function decodeRemoteReply(text: string, flags: number): Reply | null {
  if (text.trimEnd() !== text) return null;
  const armed = flags === 1 && armedPattern.exec(text);
  if (armed && armed[1] !== '00000000' && armed[2] !== '00000000') {
    return { type: 'armed', request: armed[1], session: armed[2] };
  }
  const rejected = flags === 3 && rejectedPattern.exec(text);
  if (rejected && rejected[1] !== '00000000') {
    return { type: 'rejected', request: rejected[1], reason: rejected[2] };
  }
  const off = flags === 1 && offPattern.exec(text);
  return off && off[1] !== '00000000' ? { type: 'off', session: off[1], reason: off[2] } : null;
}

export type RemoteInput = { throttle: number; steering: number; brake?: boolean };
export type RemoteStatus = 'off' | 'arming' | 'active';
type Write = { kind: 'arm' | 'neutral' | 'angle' | 'brake' | 'disarm'; command: string };

export class RemoteSession {
  private request: string | null = null;
  private session: string | null = null;
  private sequence = 0;
  private angleLimit = 0;
  private armDeadline = 0;
  private primed = false;
  private armTimer: ReturnType<typeof setTimeout> | undefined;
  private driveTimer: ReturnType<typeof setInterval> | undefined;
  private sending = false;
  private drainTask: Promise<void> | undefined;
  private pending: Write | undefined;
  private lastTick = 0;
  private generation = 0;

  constructor(
    private readonly write: (bytes: Uint8Array) => Promise<void>,
    private readonly canWrite: () => boolean,
    private readonly readInput: () => RemoteInput,
    private readonly notify: (state: RemoteStatus, message?: string) => void,
  ) {}

  arm(angleLimit: number): void {
    if (this.request || this.session || this.sending) return;
    if (!this.canWrite()) {
      this.notify('off', 'Connect a vehicle first.');
      return;
    }
    if (!Number.isInteger(angleLimit) || angleLimit < 1 || angleLimit > REMOTE_MAX_ANGLE_MDEG) {
      this.notify('off', 'Vehicle steering limit is invalid.');
      return;
    }
    this.angleLimit = angleLimit;
    this.request = remoteRequestId();
    this.armDeadline = performance.now() + ARM_TIMEOUT_MS;
    this.armTimer = setTimeout(() => this.stop('Vehicle did not confirm remote control.'), ARM_TIMEOUT_MS);
    this.notify('arming');
    this.enqueue({ kind: 'arm', command: `rc arm ${this.request}` });
  }

  acceptReply(text: string, flags: number): void {
    const reply = decodeRemoteReply(text, flags);
    if (!reply) return;
    if (reply.type === 'off') {
      if (reply.session === this.session) this.stop(`Remote control ended (${reply.reason}).`, false);
      return;
    }
    if (reply.request !== this.request) return;
    if (performance.now() >= this.armDeadline) {
      this.stop('Vehicle did not confirm remote control.');
      return;
    }
    if (reply.type === 'rejected') {
      this.stop(`Vehicle rejected remote control (${reply.reason}).`, false);
      return;
    }
    clearTimeout(this.armTimer);
    this.request = null;
    this.session = reply.session;
    this.sequence = 1;
    this.lastTick = performance.now();
    this.driveTimer = setInterval(() => this.refresh(true), REMOTE_PERIOD_MS);
    this.enqueue({ kind: 'neutral', command: `rc angle ${reply.session} 0 0 0` });
  }

  refresh(advance = false): void {
    if (!this.session) return;
    const now = performance.now();
    if (now - this.lastTick >= REMOTE_TIMEOUT_MS) {
      this.stop('Remote control update timed out.');
      return;
    }
    if (!this.primed) return;
    if (advance) this.lastTick = now;
    this.sendInput(this.readInput());
  }

  stop(message?: string, sendDisarm = true): void {
    const session = this.session;
    clearTimeout(this.armTimer);
    clearInterval(this.driveTimer);
    this.request = this.session = null;
    this.angleLimit = 0;
    this.primed = false;
    this.pending = undefined;
    this.notify('off', message);
    if (session && sendDisarm && this.canWrite()) {
      this.enqueue({ kind: 'disarm', command: `rc disarm ${session}` });
    }
  }

  whenIdle(): Promise<void> {
    return this.drainTask ?? Promise.resolve();
  }

  get isWriting(): boolean { return this.sending; }

  resetLink(message: string): void {
    this.generation++;
    this.stop(message, false);
  }

  private sendInput(input: RemoteInput): void {
    const seq = this.sequence;
    this.sequence = (seq + 1) & 0xFFFF;
    if (input.brake) {
      this.enqueue({ kind: 'brake', command: `rc brake ${this.session} ${seq}` });
      return;
    }
    const target = (value: number) => Number.isFinite(value)
      ? Math.max(-REMOTE_MAX_TARGET, Math.min(REMOTE_MAX_TARGET, value)) : 0;
    const throttle = Math.round(target(input.throttle));
    const angle = Math.round(target(input.steering) * this.angleLimit / REMOTE_MAX_TARGET);
    this.enqueue({ kind: 'angle', command: `rc angle ${this.session} ${seq} ${throttle} ${angle}` });
  }

  private enqueue(next: Write): void {
    if ((this.pending?.kind === 'brake' || this.pending?.kind === 'disarm') && next.kind === 'angle') return;
    this.pending = next;
    if (!this.sending) this.drainTask = this.drain();
  }

  private async drain(): Promise<void> {
    this.sending = true;
    while (this.pending) {
      const next = this.pending;
      this.pending = undefined;
      const generation = this.generation;
      try {
        if (!this.canWrite()) throw new Error('Vehicle connection is unavailable.');
        const isNeutral = next.kind === 'neutral';
        const session = this.session;
        await this.write(encodeRemoteCommand(next.command));
        if (isNeutral && session && this.session === session && generation === this.generation) {
          if (performance.now() - this.lastTick >= REMOTE_TIMEOUT_MS) {
            this.stop('Remote control update timed out.');
          } else {
            this.primed = true;
            this.notify('active');
          }
        }
      } catch {
        if (generation === this.generation) this.stop('Vehicle communication failed.', false);
      }
    }
    this.sending = false;
  }
}
