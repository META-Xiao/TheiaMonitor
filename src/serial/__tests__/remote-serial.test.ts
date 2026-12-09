import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateChecksum, CliFlags, FRAME_TYPE } from '../protocol';
import { RemoteSession } from '../remote-control';
import { RemoteSerialLink } from '../remote-serial';

function serialDevice() {
  let incoming!: ReadableStreamDefaultController<Uint8Array>;
  const writes: string[] = [];
  const write = vi.fn((bytes: Uint8Array) => { writes.push(new TextDecoder().decode(bytes)); });
  const port = {
    readable: new ReadableStream<Uint8Array>({ start(controller) { incoming = controller; } }),
    writable: new WritableStream<Uint8Array>({ write }),
    getInfo: () => ({ usbVendorId: 0x1A86 }),
    open: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
  vi.stubGlobal('navigator', { serial: { requestPort: vi.fn(async () => port) } });
  return { port, incoming, writes, write };
}

function reply(text: string): Uint8Array {
  const payload = new TextEncoder().encode(text);
  const frame = new Uint8Array(payload.length + 5);
  frame.set([FRAME_TYPE.CLI, 0, payload.length + 1, CliFlags.END]);
  frame.set(payload, 4);
  frame[frame.length - 1] = calculateChecksum(frame.subarray(0, -1));
  return frame;
}

describe('dedicated remote serial connection', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('opens at 8N1 without arming, receives fragmented CLI replies, and resets on serial EOF', async () => {
    const { port, incoming, writes } = serialDevice();
    const status = vi.fn();
    const link = new RemoteSerialLink(frame => session.acceptReply(frame.text, frame.flags), reason => session.resetLink(reason));
    const session = new RemoteSession(bytes => link.write(bytes), () => link.connected, () => ({ throttle: 0, steering: -1000 }), status);
    try {
      expect(await link.open(115200)).toBe('CH340');
      expect(port.open).toHaveBeenCalledWith({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
      expect(writes).toEqual([]);
      session.arm();
      await vi.waitFor(() => expect(writes[0]).toMatch(/^rc arm [0-9A-F]{8} /));
      const request = writes[0].split(' ')[2];
      const frame = reply(`rc armed ${request} 0000002A`);
      const corrupted = frame.slice();
      corrupted[corrupted.length - 1] ^= 1;
      incoming.enqueue(corrupted);
      incoming.enqueue(frame.subarray(0, 5));
      expect(status).toHaveBeenLastCalledWith('arming');
      incoming.enqueue(frame.subarray(5));
      await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith('active'));
      expect(writes[1]).toBe('rc motion 0000002A 0 0 0 *28B4\n');
      incoming.close();
      await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith('off', 'Remote serial disconnected.'));
      expect(link.connected).toBe(false);
      await link.close();
      expect(port.close).toHaveBeenCalledOnce();
    } finally {
      session.resetLink('Test finished');
      await link.close();
    }
  });

  it('reports failed writes, releases the port, and honors a non-default baud rate', async () => {
    const { port, write } = serialDevice();
    const lost = vi.fn();
    const link = new RemoteSerialLink(vi.fn(), lost);
    await link.open(57600);
    expect(port.open).toHaveBeenCalledWith(expect.objectContaining({ baudRate: 57600 }));
    write.mockImplementationOnce(() => { throw new Error('Unplugged'); });
    await expect(link.write(Uint8Array.of(1))).rejects.toThrow('Unplugged');
    expect(lost).toHaveBeenCalledTimes(1);
    expect(lost).toHaveBeenCalledWith('Remote serial write failed.');
    expect(link.connected).toBe(false);
    await link.close();
    expect(port.close).toHaveBeenCalledOnce();
    expect(port.readable.locked).toBe(false);
    expect(port.writable.locked).toBe(false);
  });

  it('does not open a port selected after the setup is cancelled', async () => {
    const { port } = serialDevice();
    let choose!: (value: typeof port) => void;
    vi.stubGlobal('navigator', { serial: { requestPort: () => new Promise(resolve => { choose = resolve; }) } });
    const link = new RemoteSerialLink(vi.fn(), vi.fn());
    const opening = link.open(115200);
    const rejected = expect(opening).rejects.toThrow('was cancelled');
    await link.close();
    choose(port);
    await rejected;
    expect(port.open).not.toHaveBeenCalled();
    expect(link.connected).toBe(false);
  });
});
