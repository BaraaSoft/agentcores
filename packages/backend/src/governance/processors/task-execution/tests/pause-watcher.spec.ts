import { PauseWatcher } from '../pause-watcher';

const EVERY_MS = 50;

/** Lets the promises of the checks already in flight settle. */
async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

/** Lets the timer fire `times` times, settling each check before the next. */
async function tick(times: number): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    jest.advanceTimersByTime(EVERY_MS);
    await settle();
  }
}

describe('PauseWatcher', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('leaves the step alone while the run is not paused', async () => {
    const watcher = new PauseWatcher(async () => false, EVERY_MS);
    watcher.start();

    await tick(5);

    expect(watcher.hasStopped).toBe(false);
    expect(watcher.signal.aborted).toBe(false);
    watcher.stop();
  });

  it('aborts the step once the owner pauses the run', async () => {
    let paused = false;
    const watcher = new PauseWatcher(async () => paused, EVERY_MS);
    watcher.start();

    await tick(2);
    expect(watcher.signal.aborted).toBe(false);

    paused = true;
    await tick(1);

    expect(watcher.signal.aborted).toBe(true);
    expect(watcher.hasStopped).toBe(true);
  });

  it('stops asking once it has aborted, so a paused run costs one more query and no others', async () => {
    const isPaused = jest.fn().mockResolvedValue(true);
    const watcher = new PauseWatcher(isPaused, EVERY_MS);
    watcher.start();
    await settle();
    expect(watcher.hasStopped).toBe(true);

    await tick(4);

    expect(isPaused).toHaveBeenCalledTimes(1);
  });

  it('keeps working when the check itself fails, since the step loop asks again between steps', async () => {
    const watcher = new PauseWatcher(async () => {
      throw new Error('the database is down');
    }, EVERY_MS);
    watcher.start();

    await tick(3);

    expect(watcher.hasStopped).toBe(false);
    watcher.stop();
  });

  it('asks as soon as it starts, since the run can be paused before the step reaches the screen', async () => {
    const watcher = new PauseWatcher(async () => true, EVERY_MS);
    watcher.start();

    await settle();

    expect(watcher.hasStopped).toBe(true);
  });

  it('asks nothing after it is stopped', async () => {
    const isPaused = jest.fn().mockResolvedValue(false);
    const watcher = new PauseWatcher(isPaused, EVERY_MS);
    watcher.start();
    await tick(1);
    watcher.stop();

    await tick(5);

    // The one on start, and the one tick before it was stopped.
    expect(isPaused).toHaveBeenCalledTimes(2);
  });

  it('can be stopped more than once', () => {
    const watcher = new PauseWatcher(async () => false, EVERY_MS);
    watcher.start();

    expect(() => {
      watcher.stop();
      watcher.stop();
    }).not.toThrow();
  });
});
