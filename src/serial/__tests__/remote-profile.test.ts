import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeRemoteCommand } from '../remote-control';
import { RemoteProfileClient } from '../remote-profile';

const profileFields = 'da 2000 2000 45000 45000 160 150';

function setup() {
  const writes: string[] = [];
  const client = new RemoteProfileClient(async bytes => { writes.push(new TextDecoder().decode(bytes)); });
  const request = () => writes.at(-1)!.split(' ')[2];
  const reply = (fields: string) => client.acceptReply(`rc profile ${request()} ${fields}`, 1);
  return { client, request, reply, writes };
}

describe('read-only vehicle profile', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('reads the firmware angle, speed and geometry using rc get', async () => {
    const { client, reply, request, writes } = setup();
    const reading = client.getProfile();
    expect(writes).toEqual([new TextDecoder().decode(encodeRemoteCommand(`rc get ${request()}`))]);
    reply(profileFields);
    await expect(reading).resolves.toEqual({ model: 'da', speed: 2000, maxSpeed: 2000, angle: 45000, maxAngle: 45000, wheelbase: 160, track: 150 });
  });

  it.each([
    'd 2000 2000 300 250 2000 150',
    's 2000 2000 28000 28000 28000 28000 160',
    'da 2000 2100 28000 28000 160 150',
    'da 3001 3001 28000 28000 160 150',
    'da 2000 2000 27000 28000 160 150',
    'da 2000 2000 45001 45001 160 150',
    'da 2000 2000 28000 28000 160 320',
    `${profileFields} 0`,
  ])('rejects an incompatible profile %s', async fields => {
    const { client, reply } = setup();
    const reading = client.getProfile();
    reply(fields);
    await expect(reading).rejects.toThrow('Invalid vehicle profile');
  });

  it('ignores unmatched replies and times out if there is no vehicle response', async () => {
    vi.useFakeTimers();
    const { client, request } = setup();
    const rejected = expect(client.getProfile()).rejects.toThrow('No vehicle profile response.');
    client.acceptReply(`rc profile 00000000 ${profileFields}`, 1);
    client.acceptReply(`rc profile ${request()} ${profileFields}`, 3);
    await vi.advanceTimersByTimeAsync(1000);
    await rejected;
  });

  it('distinguishes a stalled serial write from firmware that does not respond', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const client = new RemoteProfileClient(() => new Promise(resolve => { finish = resolve; }));
    const rejected = expect(client.getProfile()).rejects.toThrow('Serial write timed out');
    await vi.advanceTimersByTimeAsync(1000);
    await rejected;
    expect(client.isWriting).toBe(true);
    await expect(client.getProfile()).rejects.toThrow('already in progress');
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.isWriting).toBe(false);
  });

  it('discards a pending response across disconnect and reads a fresh profile', async () => {
    const { client, reply, request } = setup();
    const reading = client.getProfile();
    const oldId = request();
    client.cancel('Disconnected');
    await expect(reading).rejects.toThrow('Disconnected');
    const next = client.getProfile();
    client.acceptReply(`rc profile ${oldId} ${profileFields}`, 1);
    reply('da 1800 1800 23000 23000 165 140');
    await expect(next).resolves.toMatchObject({ speed: 1800, angle: 23000 });
  });
});
