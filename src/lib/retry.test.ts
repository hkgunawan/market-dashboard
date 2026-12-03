import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retry } from "./retry";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

const noSleep = () => vi.fn(async () => {});

describe("retry", () => {
  it("returns the first success without waiting", async () => {
    const sleep = noSleep();
    expect(await retry(async () => "ok", [10, 20], sleep)).toBe("ok");
    expect(sleep).not.toHaveBeenCalled();
  });

  it("waits longer before each new try", async () => {
    const sleep = noSleep();
    const task = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("gemini 503"))
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValue("third time lucky");
    expect(await retry(task, [10, 20, 30], sleep)).toBe("third time lucky");
    expect(sleep.mock.calls).toEqual([[10], [20]]);
  });

  it("gives up after the last wait and throws the last error", async () => {
    const sleep = noSleep();
    let n = 0;
    const task = vi.fn(async () => {
      throw new Error(`failure ${++n}`);
    });
    await expect(retry(task, [10, 20], sleep)).rejects.toThrow("failure 3");
    expect(task).toHaveBeenCalledTimes(3);
  });
});
