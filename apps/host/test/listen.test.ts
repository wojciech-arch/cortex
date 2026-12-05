import { afterEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { listen } from '../src/listen';

const log = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
});

describe('listen', () => {
  it('exits with 1 and a hint when the port is taken, and never logs "listening"', async () => {
    const blocker = createServer();
    servers.push(blocker);
    await new Promise<void>((r) => blocker.listen(0, '127.0.0.1', r));
    const { port } = blocker.address() as AddressInfo;
    const l = log();
    const exited = new Promise<number>((resolve) => {
      servers.push(listen(express(), { port, host: '127.0.0.1', apps: [] }, l, resolve));
    });
    expect(await exited).toBe(1);
    expect(l.info).not.toHaveBeenCalled();
    expect(JSON.stringify(l.error.mock.calls)).toMatch(/port in use\? set PORT in \.env/);
  });
  it('binds to the configured host and logs "listening"', async () => {
    const l = log();
    const exit = vi.fn();
    const server = listen(express(), { port: 0, host: '127.0.0.1', apps: ['aporia:ok'] }, l, exit);
    servers.push(server);
    await vi.waitFor(() => expect(l.info).toHaveBeenCalledWith('listening', expect.objectContaining({ host: '127.0.0.1', apps: ['aporia:ok'] })));
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
    expect(exit).not.toHaveBeenCalled();
  });
});
