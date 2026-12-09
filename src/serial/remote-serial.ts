import { FrameParseError, FrameParser } from './parser';
import { SerialPortManager, deviceNameFromInfo } from './port';
import type { CliFrame } from './protocol';

/** A Web Serial connection dedicated to RC replies and commands. */
export class RemoteSerialLink {
  private port: SerialPortManager | null = null;
  private closeTask: Promise<void> | undefined;

  constructor(
    private readonly onReply: (frame: CliFrame) => void,
    private readonly onLost: (message: string) => void,
  ) {}

  get connected(): boolean { return this.port?.getIsOpen() ?? false; }

  async open(baud: number): Promise<string> {
    if (this.port || this.closeTask) throw new Error('Remote serial is already in use.');
    const port = new SerialPortManager();
    this.port = port;
    try {
      await port.requestPort();
      if (this.port !== port) throw new Error('Remote serial setup was cancelled.');
      await port.open(baud);
      if (this.port !== port) throw new Error('Remote serial setup was cancelled.');
      void this.read(port);
      const info = port.getPortInfo();
      return info ? deviceNameFromInfo(info) : 'Serial';
    } catch (error) {
      if (this.port === port) this.port = null;
      await port.close().catch(() => {});
      throw error;
    }
  }

  async write(bytes: Uint8Array): Promise<void> {
    const port = this.port;
    if (!port?.getIsOpen()) throw new Error('Remote serial is disconnected.');
    try {
      await port.write(bytes);
    } catch (error) {
      this.lose(port, 'Remote serial write failed.');
      throw error;
    }
  }

  close(): Promise<void> {
    const port = this.port;
    if (!port) return this.closeTask ?? Promise.resolve();
    this.port = null;
    this.closeTask = port.close().finally(() => { this.closeTask = undefined; });
    return this.closeTask;
  }

  private lose(port: SerialPortManager, message: string): void {
    if (this.port !== port) return;
    const closing = this.close();
    this.onLost(message);
    void closing.catch(error => console.error('Remote serial close failed:', error));
  }

  private async read(port: SerialPortManager): Promise<void> {
    const parser = new FrameParser();
    try {
      for await (const bytes of port.readBytes()) {
        if (this.port !== port) break;
        for (const frame of parser.parse(bytes)) {
          if (!(frame instanceof FrameParseError) && frame.type === 'CLI') this.onReply(frame);
        }
      }
    } catch {
      this.lose(port, 'Remote serial read failed.');
      return;
    }
    this.lose(port, 'Remote serial disconnected.');
  }
}
