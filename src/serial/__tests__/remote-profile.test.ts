import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeRemoteCommand } from '../remote-control';
import { RemoteProfileClient, RemoteProfileRejected } from '../remote-profile';

function setup() {
  const writes: string[] = [];
  const client = new RemoteProfileClient(async bytes => { writes.push(new TextDecoder().decode(bytes)); });
  const request = () => writes.at(-1)!.split(' ')[2];
  const reply = (fields: string) => client.acceptReply(`rc profile ${request()} ${fields}`, 1);
  return { client, request, reply, writes };
}

describe('remote vehicle settings', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('reads differential parameters and trusts the confirmed settings after applying', async () => {
    const { client, reply, request, writes } = setup();
    const reading = client.getProfile();
    expect(writes[0]).toBe(new TextDecoder().decode(encodeRemoteCommand(`rc get ${request()}`)));
    reply('d 1800 2000 400 250 2000 150');
    const profile = await reading;
    expect(profile).toEqual({ model: 'differential', speed: 1800, maxSpeed: 2000, radius: 400, minRadius: 250, maxRadius: 2000, track: 150 });

    await expect(client.setProfile(profile, { model: 'differential', speed: 2001, radius: 400 })).rejects.toThrow('outside');
    expect(writes).toHaveLength(1);
    const applying = client.setProfile(profile, { model: 'differential', speed: 1755, radius: 450 });
    expect(writes[1]).toMatch(/^rc set [0-9A-F]{8} 1755 450 0 /);
    reply('d 1750 2000 450 250 2000 150');
    await expect(applying).resolves.toMatchObject({ speed: 1750, radius: 450 });
  });

  it('reads servo limits, validates the model and ranges, and surfaces a vehicle rejection', async () => {
    const { client, reply, request, writes } = setup();
    const reading = client.getProfile();
    reply('s 1800 2000 23000 25000 30000 32000 220');
    const profile = await reading;
    expect(profile).toEqual({ model: 'servo', speed: 1800, maxSpeed: 2000, left: 23000, right: 25000, maxLeft: 30000, maxRight: 32000, wheelbase: 220 });
    await expect(client.setProfile(profile, { model: 'differential', speed: 1700, radius: 500 })).rejects.toThrow('outside');
    await expect(client.setProfile(profile, { model: 'servo', speed: 1700, left: 30001, right: 25000 })).rejects.toThrow('outside');
    const applying = client.setProfile(profile, { model: 'servo', speed: 1700, left: 25000, right: 27000 });
    expect(writes[1]).toMatch(/^rc set [0-9A-F]{8} 1700 25000 27000 /);
    client.acceptReply(`rc profile-error ${request()} busy`, 3);
    await expect(applying).rejects.toBeInstanceOf(RemoteProfileRejected);
  });

  it('allows a fresh request after a busy rejection and ignores the old reply', async () => {
    const { client, reply, request } = setup();
    const reading = client.getProfile();
    await new Promise<void>(resolve => setImmediate(resolve));
    reply('d 1800 2000 400 250 2000 150');
    const profile = await reading;
    const settings = { model: 'differential' as const, speed: 1755, radius: 450 };
    const applying = client.setProfile(profile, settings);
    const oldId = request();
    client.acceptReply(`rc profile-error ${oldId} busy`, 3);
    await expect(applying).rejects.toMatchObject({ reason: 'busy' });

    const retry = client.setProfile(profile, settings);
    expect(request()).not.toBe(oldId);
    client.acceptReply(`rc profile ${oldId} d 1800 2000 400 250 2000 150`, 1);
    reply('d 1750 2000 450 250 2000 150');
    await expect(retry).resolves.toMatchObject({ speed: 1750, radius: 450 });
  });

  it('ignores unmatched replies and times out if there is no vehicle response', async () => {
    vi.useFakeTimers();
    const { client } = setup();
    const reading = client.getProfile();
    const rejected = expect(reading).rejects.toThrow('No vehicle settings response.');
    client.acceptReply('rc profile 00000000 d 1800 2000 400 250 2000 150', 1);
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

  it('discards a disconnected request and rejects malformed vehicle limits', async () => {
    const { client, reply, request } = setup();
    const reading = client.getProfile();
    const oldId = request();
    client.cancel('Disconnected');
    await expect(reading).rejects.toThrow('Disconnected');
    const next = client.getProfile();
    client.acceptReply(`rc profile ${oldId} d 1800 2000 400 250 2000 150`, 1);
    reply('d 2100 2000 400 250 2000 150');
    await expect(next).rejects.toThrow('Invalid settings');
  });
});
