import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const load = async () => {
  vi.resetModules();
  return (await import("./cache")).cached;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

// An answer that takes a moment, like a provider's.
const slowly = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 5));

describe("cached", () => {
  it("asks once when several visitors want the same thing at the same moment", async () => {
    const cached = await load();
    const ask = vi.fn(() => slowly("chart"));
    const answers = await Promise.all([cached("a", 1000, ask), cached("a", 1000, ask), cached("a", 1000, ask)]);
    expect(answers).toEqual(["chart", "chart", "chart"]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("asks again when the answer is too old", async () => {
    const cached = await load();
    const ask = vi.fn(() => slowly(Date.now()));
    expect(await cached("a", 1000, ask)).toBe(0);
    vi.setSystemTime(999);
    expect(await cached("a", 1000, ask)).toBe(0);
    vi.setSystemTime(1000);
    expect(await cached("a", 1000, ask)).toBe(1000);
  });

  it("gives the old answer when the source fails, but only for half an hour", async () => {
    const cached = await load();
    const fail = () => Promise.reject(new Error("down"));
    await cached("a", 1000, () => slowly("old"));
    vi.setSystemTime(1000 + 29 * 60_000);
    expect(await cached("a", 1000, fail)).toBe("old");
    vi.setSystemTime(1000 + 31 * 60_000);
    await expect(cached("a", 1000, fail)).rejects.toThrow("down");
  });

  it("never keeps a failure", async () => {
    const cached = await load();
    await expect(cached("a", 1000, () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(await cached("a", 1000, () => slowly("fine"))).toBe("fine");
  });
});
