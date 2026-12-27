import { test, expect } from '@playwright/test';
import { PageCdp } from '../../packages/jankless/src/cdp.js';
import type { CdpSession, PageDriver } from '../../packages/jankless/src/driver.js';

type FrameEvent = { data: string; sessionId: number; metadata: { timestamp: number } };

test('screencast: frames that arrive out of order are put back in the order they were shown', async () => {
  let emit: (e: FrameEvent) => void = () => undefined;
  const session: CdpSession = {
    send: () => Promise.resolve({}),
    on: (_event, handler) => {
      emit = handler;
    },
    off: () => undefined,
    detach: () => Promise.resolve(),
  };
  const cdp = await PageCdp.open({ cdp: () => Promise.resolve(session) } as unknown as PageDriver);
  const cast = await cdp.screencast({ width: 100, height: 100 });
  // Seconds since the epoch, as Chrome sends them.
  for (const [data, timestamp] of [
    ['second', 2],
    ['first', 1],
    ['fourth', 4],
    ['third', 3],
  ] as const) {
    emit({ data, sessionId: 1, metadata: { timestamp } });
  }
  expect(await cast.stop()).toEqual({
    jpegs: ['first', 'second', 'third', 'fourth'],
    epochMs: [1000, 2000, 3000, 4000],
  });
});
