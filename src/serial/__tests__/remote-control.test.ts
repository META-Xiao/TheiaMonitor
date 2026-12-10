import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeRemoteReply, encodeRemoteCommand, RemoteSession } from '../remote-control';

const decoder = new TextDecoder();

function setup() {
  const writes: string[] = [];
  const state = vi.fn();
  const write = vi.fn(async (bytes: Uint8Array) => { writes.push(decoder.decode(bytes)); });
  const readInput = vi.fn(() => ({ throttle: 1000, steering: 1000, brake: false }));
  const canWrite = vi.fn(() => true);
  const session = new RemoteSession(write, canWrite, readInput, state);
  const accept = () => {
    const request = /^rc arm ([0-9A-F]{8}) /.exec(writes[0])?.[1];
    expect(request).toBeDefined();
    session.acceptReply(`rc armed ${request} 0000002A`, 1);
  };
  return { session, writes, state, write, readInput, canWrite, accept };
}

describe('remote control protocol', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  });
  afterEach(() => { vi.useRealTimers(); });

  it('encodes the documented CRC and validates response flags', () => {
    expect(decoder.decode(encodeRemoteCommand('rc arm 00000001'))).toBe('rc arm 00000001 *D5CA\n');
    expect(decodeRemoteReply('rc armed 00000001 0000002A', 1)).toEqual({ type: 'armed', request: '00000001', session: '0000002A' });
    expect(decodeRemoteReply('rc armed 00000001 0000002A\n', 1)).toBeNull();
    expect(decodeRemoteReply('rc armed 00000001 00000000', 1)).toBeNull();
    expect(decodeRemoteReply('rc armed 00000001 0000002A', 3)).toBeNull();
    expect(decodeRemoteReply('rc rejected 00000001 busy', 3)).toEqual({ type: 'rejected', request: '00000001', reason: 'busy' });
  });

  it('waits for a matching arm reply and sends zero before the first periodic target', async () => {
    const { session, writes, state, readInput, accept } = setup();
    session.arm(45000);
    session.acceptReply('rc armed 00000000 0000002A', 1);
    await vi.advanceTimersByTimeAsync(50);
    expect(writes).toHaveLength(1);
    expect(readInput).not.toHaveBeenCalled();
    accept();
    await vi.advanceTimersByTimeAsync(0);
    expect(state).toHaveBeenLastCalledWith('active');
    expect(writes[1]).toBe('rc angle 0000002A 0 0 0 *DBFE\n');
    await vi.advanceTimersByTimeAsync(50);
    expect(writes[2]).toBe('rc angle 0000002A 1 1000 45000 *AB32\n');
    session.stop();
    expect(writes[3]).toBe('rc disarm 0000002A *FF16\n');
    await vi.advanceTimersByTimeAsync(250);
    expect(writes).toHaveLength(4);
  });

  it('ignores an extra arm field and sends steering within the vehicle limit, including release', async () => {
    const { session, writes, state, readInput, accept } = setup();
    session.arm(24100);
    const request = writes[0].split(' ')[2];
    session.acceptReply(`rc armed 2 ${request} 0000002A`, 1);
    await session.whenIdle();
    expect(state).toHaveBeenLastCalledWith('arming');
    expect(writes).toHaveLength(1);

    accept();
    await session.whenIdle();
    expect(writes[1]).toMatch(/^rc angle 0000002A 0 0 0 /);
    session.refresh();
    await vi.advanceTimersByTimeAsync(100);
    expect(writes.slice(2, 5).map(line => line.split(' ').slice(4, 6))).toEqual(Array(3).fill(['1000', '24100']));
    readInput.mockReturnValue({ throttle: 1000, steering: 0, brake: false });
    session.refresh();
    expect(writes[5]).toMatch(/^rc angle 0000002A 4 1000 0 /);
    readInput.mockReturnValue({ throttle: -1000, steering: -500, brake: false });
    await session.whenIdle();
    session.refresh();
    expect(writes[6]).toMatch(/^rc angle 0000002A 5 -1000 -12050 /);
    session.stop();
  });

  it('does not arm with an invalid vehicle angle limit', () => {
    const { session, writes, state } = setup();
    session.arm(0);
    session.arm(45001);
    expect(writes).toEqual([]);
    expect(state).toHaveBeenLastCalledWith('off', 'Vehicle steering limit is invalid.');
  });

  it('times out without movement when firmware does not confirm', async () => {
    const { session, writes, state, accept } = setup();
    session.arm(28000);
    await vi.advanceTimersByTimeAsync(1000);
    accept();
    expect(writes).toHaveLength(1);
    expect(state).toHaveBeenLastCalledWith('off', expect.stringMatching(/did not confirm/));
  });

  it('does not accept movement while the zero-speed first command is still waiting to be sent', async () => {
    const { session, writes, write, state, readInput, accept } = setup();
    let finish = () => {};
    write.mockImplementationOnce(bytes => {
      writes.push(decoder.decode(bytes));
      return new Promise<void>(resolve => { finish = resolve; });
    });
    session.arm(28000);
    accept();
    session.refresh();
    await vi.advanceTimersByTimeAsync(100);
    expect(readInput).not.toHaveBeenCalled();
    expect(writes).toHaveLength(1);
    expect(state).toHaveBeenLastCalledWith('arming');
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes[1]).toBe('rc angle 0000002A 0 0 0 *DBFE\n');
    expect(state).toHaveBeenLastCalledWith('active');
  });

  it('keeps pending brake ahead of a newer drive while a write is in progress', async () => {
    const { session, writes, write, readInput, accept } = setup();
    session.arm(28000);
    await vi.advanceTimersByTimeAsync(0);
    let finish = () => {};
    accept();
    await vi.advanceTimersByTimeAsync(0);
    write.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    session.refresh();
    readInput.mockReturnValueOnce({ throttle: 0, steering: 0, brake: true });
    session.refresh();
    session.refresh();
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes[2]).toMatch(/^rc brake 0000002A 2 /);
  });

  it('drops queued movement on peer replacement', async () => {
    const { session, write, writes, state, accept } = setup();
    session.arm(28000);
    await vi.advanceTimersByTimeAsync(0);
    let finish = () => {};
    write.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    accept();
    session.refresh();
    session.resetLink('Vehicle connection changed.');
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(state).toHaveBeenLastCalledWith('off', 'Vehicle connection changed.');
    expect(writes).toHaveLength(1);
  });

  it('drops a queued turn when control is stopped while a drive write is in flight', async () => {
    const { session, write, writes, readInput, state, accept } = setup();
    session.arm(28000);
    accept();
    await session.whenIdle();

    let finish = () => {};
    write.mockImplementationOnce(bytes => {
      writes.push(decoder.decode(bytes));
      return new Promise<void>(resolve => { finish = resolve; });
    });
    readInput.mockReturnValue({ throttle: 1000, steering: 0, brake: false });
    session.refresh();
    readInput.mockReturnValue({ throttle: 1000, steering: 1000, brake: false });
    session.refresh();
    session.stop();
    expect(state).toHaveBeenLastCalledWith('off', undefined);

    finish();
    await session.whenIdle();
    await vi.advanceTimersByTimeAsync(250);
    expect(writes.slice(2)).toEqual([
      expect.stringMatching(/^rc angle 0000002A 1 1000 0 /),
      'rc disarm 0000002A *FF16\n',
    ]);
  });

  it('drops active control on a failed write', async () => {
    const { session, write, state, accept } = setup();
    session.arm(28000);
    await vi.advanceTimersByTimeAsync(0);
    write.mockRejectedValueOnce(new Error('closed'));
    accept();
    await vi.advanceTimersByTimeAsync(50);
    expect(state).toHaveBeenLastCalledWith('off', 'Vehicle communication failed.');
    expect(write).toHaveBeenCalledTimes(2);
  });
});
