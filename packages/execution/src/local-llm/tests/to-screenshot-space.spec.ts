import { QWEN_DIALECT } from '../dialects/qwen.dialect';
import { toScreenshotSpace } from '../to-screenshot-space';

const SCREEN = { width: 1280, height: 800 };
const convert = (input: unknown) => toScreenshotSpace(input, QWEN_DIALECT.toScreenshotPoint, SCREEN);

describe('toScreenshotSpace with the qwen dialect', () => {
  it('turns a point on the 0-1000 grid into screenshot pixels', () => {
    expect(convert({ coordinate: [500, 500] })).toEqual({ coordinate: [640, 400] });
  });

  it('maps the far corner to the far corner', () => {
    expect(convert({ coordinate: [1000, 1000] })).toEqual({ coordinate: [1280, 800] });
    expect(convert({ coordinate: [0, 0] })).toEqual({ coordinate: [0, 0] });
  });

  it('converts both ends of a drag', () => {
    expect(convert({ start_coordinate: [250, 250], coordinate: [750, 500] })).toEqual({
      start_coordinate: [320, 200],
      coordinate: [960, 400],
    });
  });

  it('converts a zoom region as two points', () => {
    expect(convert({ region: [100, 200, 300, 400] })).toEqual({ region: [128, 160, 384, 320] });
  });

  it('leaves everything that is not a coordinate alone', () => {
    expect(convert({ text: 'hello', scroll_amount: 3, duration: 2 })).toEqual({ text: 'hello', scroll_amount: 3, duration: 2 });
  });

  it('passes a malformed coordinate through, so the schema reports it instead of this', () => {
    expect(convert({ coordinate: 'middle' })).toEqual({ coordinate: 'middle' });
    expect(convert({ coordinate: [10] })).toEqual({ coordinate: [10] });
  });

  it('returns a non-object input unchanged', () => {
    expect(convert(null)).toBeNull();
    expect(convert([1, 2])).toEqual([1, 2]);
  });
});
