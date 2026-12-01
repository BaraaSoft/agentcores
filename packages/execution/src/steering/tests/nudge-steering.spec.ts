import { NudgeSteering } from '../nudge-steering';
import type { TurnCall } from '../turn-call';

const CLICK: TurnCall = { name: 'click', arguments: '{"x":10,"y":20}' };
const SCROLL: TurnCall = { name: 'scroll', arguments: '{"amount":3}' };
const ZOOM: TurnCall = { name: 'zoom', arguments: '{"region":"top"}' };

/** Runs the turns in order and returns the note the steering sent after each one, or null when it sent none. */
function run(steering: NudgeSteering, turns: readonly (readonly TurnCall[])[]): (string | null)[] {
  return turns.map((calls) => steering.observe(calls)?.nudge ?? null);
}

/** `count` turns of the same calls. */
function repeat(calls: readonly TurnCall[], count: number): (readonly TurnCall[])[] {
  return Array.from({ length: count }, () => calls);
}

describe('NudgeSteering', () => {
  it('says nothing about a turn it has not seen before', () => {
    expect(new NudgeSteering().observe([CLICK])).toBeNull();
  });

  it('says nothing when a failed action is retried once, because that is not a loop', () => {
    expect(run(new NudgeSteering(), repeat([CLICK], 2))).toEqual([null, null]);
  });

  it('nudges on the third run of one repeated turn', () => {
    const said = run(new NudgeSteering(), repeat([CLICK], 3));

    expect(said.slice(0, 2)).toEqual([null, null]);
    expect(said[2]).toContain('submit_task_report');
  });

  it('nudges on a two-turn cycle, which a test against the last turn alone would miss', () => {
    const said = run(new NudgeSteering(), [[ZOOM], [SCROLL], [ZOOM], [SCROLL], [ZOOM], [SCROLL]]);

    expect(said.slice(0, 5)).toEqual([null, null, null, null, null]);
    expect(said[5]).not.toBeNull();
  });

  it('nudges on a three-turn cycle', () => {
    const cycle = [[ZOOM], [SCROLL], [CLICK]];
    const said = run(new NudgeSteering(), [...cycle, ...cycle, ...cycle]);

    expect(said.slice(0, 8).every((entry) => entry === null)).toBe(true);
    expect(said[8]).not.toBeNull();
  });

  it('leaves work alone when every turn differs', () => {
    const turns = [1, 2, 3, 4, 5, 6, 7, 8].map((y) => [{ name: 'click', arguments: `{"x":1,"y":${y}}` }]);

    expect(run(new NudgeSteering(), turns)).toEqual(turns.map(() => null));
  });

  it('treats a turn as repeated when only the key order and spacing of its arguments differ', () => {
    const written = [
      [{ name: 'click', arguments: '{"x":10,"y":20}' }],
      [{ name: 'click', arguments: '{"y":20, "x":10}' }],
      [{ name: 'click', arguments: '{ "x" : 10 , "y" : 20 }' }],
    ];

    expect(run(new NudgeSteering(), written)[2]).not.toBeNull();
  });

  it('tells two turns apart when they call the same tool with different arguments', () => {
    const turns = [[CLICK], [{ name: 'click', arguments: '{"x":10,"y":21}' }], [CLICK]];

    expect(run(new NudgeSteering(), turns)).toEqual([null, null, null]);
  });

  it('compares every call of a turn, not only the first', () => {
    const both = [CLICK, SCROLL];
    const other = [CLICK, ZOOM];

    expect(run(new NudgeSteering(), [both, other, both])).toEqual([null, null, null]);
    expect(run(new NudgeSteering(), repeat(both, 3))[2]).not.toBeNull();
  });

  it('starts the count again when the model moves on and only returns to the pattern much later', () => {
    const away = [1, 2, 3, 4, 5, 6, 7].map((y) => [{ name: 'click', arguments: `{"x":9,"y":${y}}` }]);
    const said = run(new NudgeSteering(), [[CLICK], [CLICK], ...away, [CLICK], [CLICK]]);

    expect(said.every((entry) => entry === null)).toBe(true);
  });

  it('stays quiet for several turns after it speaks, so one loop is not nudged every turn', () => {
    const said = run(new NudgeSteering(), repeat([CLICK], 6));

    expect(said.filter((entry) => entry !== null)).toHaveLength(1);
  });

  it('never speaks more than twice in one task', () => {
    const said = run(new NudgeSteering(), repeat([CLICK], 60));

    expect(said.filter((entry) => entry !== null)).toHaveLength(2);
  });

  it('keeps the model working rather than stopping it', () => {
    const said = run(new NudgeSteering(), repeat([CLICK], 3));

    expect(said[2]).toContain('carry on');
  });

  describe('what it reports', () => {
    it('reports nothing about a turn that repeated nothing', () => {
      expect(new NudgeSteering().observe([CLICK])).toBeNull();
    });

    it('reports a repeat it is not ready to answer yet, so a near miss still reaches the log', () => {
      const steering = new NudgeSteering();
      steering.observe([CLICK]);

      expect(steering.observe([CLICK])).toEqual({ patternTurns: 1, runs: 2, nudge: null });
    });

    it('reports how long the repeated pattern is', () => {
      const steering = new NudgeSteering();
      run(steering, [[ZOOM], [SCROLL], [ZOOM]]);

      expect(steering.observe([SCROLL])).toMatchObject({ patternTurns: 2, runs: 2 });
    });

    it('reports the run that earned the nudge, with the note it sent', () => {
      const steering = new NudgeSteering();
      run(steering, repeat([CLICK], 2));

      expect(steering.observe([CLICK])).toEqual({ patternTurns: 1, runs: 3, nudge: expect.any(String) });
    });
  });

  it('compares turns whose arguments are not valid JSON as the model wrote them', () => {
    const broken = [{ name: 'click', arguments: '{"x":10,' }];

    expect(run(new NudgeSteering(), repeat(broken, 3))[2]).not.toBeNull();
  });

  describe('coordinates a few pixels apart', () => {
    const clickAt = (x: number, y: number): readonly TurnCall[] => [
      { name: 'left_click', arguments: `{"coordinate":[${x}, ${y}]}` },
    ];

    it('reads a run of clicks on one control as one repeated turn', () => {
      // The points a 27B sent while stuck on one Canva button, from the run that prompted the rounding.
      const said = run(new NudgeSteering(), [clickAt(603, 537), clickAt(603, 545), clickAt(604, 545), clickAt(605, 544)]);

      expect(said.slice(0, 2)).toEqual([null, null]);
      expect(said[2]).toContain('submit_task_report');
    });

    it('still tells two real controls apart', () => {
      // From the same run: a click 42 units above the button is a different control, and 42 spans three cells.
      const steering = new NudgeSteering();
      steering.observe(clickAt(607, 498));

      // A repeat would collapse and report itself, so null is the only answer that means "these two differ".
      expect(steering.observe(clickAt(607, 540))).toBeNull();
    });

    it('rounds a zoom region too', () => {
      const zoomAt = (x0: number): readonly TurnCall[] => [{ name: 'zoom', arguments: `{"region":[${x0},200,930,700]}` }];

      expect(run(new NudgeSteering(), [zoomAt(320), zoomAt(323), zoomAt(318)])[2]).not.toBeNull();
    });

    it('leaves every other number alone, so two scroll amounts never read as one', () => {
      const scrollBy = (amount: number): readonly TurnCall[] => [
        { name: 'scroll', arguments: `{"scroll_direction":"down","scroll_amount":${amount}}` },
      ];

      expect(run(new NudgeSteering(), [scrollBy(1), scrollBy(2), scrollBy(3), scrollBy(4)])).toEqual([null, null, null, null]);
    });
  });
});
