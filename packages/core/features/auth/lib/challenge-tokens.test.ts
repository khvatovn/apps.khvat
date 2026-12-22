import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChallengeTokens, sendWithChallenge } from "./challenge-tokens";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("ChallengeTokens", () => {
  it("gives a ready token once and starts solving the next one", async () => {
    const restart = vi.fn();
    const tokens = new ChallengeTokens(restart);
    tokens.onSolved("first");

    expect(await tokens.take(100)).toBe("first");
    expect(restart).toHaveBeenCalledTimes(1);

    const second = tokens.take(100);
    tokens.onSolved("second");
    expect(await second).toBe("second");
    expect(restart).toHaveBeenCalledTimes(2);
  });

  it("gives up after the timeout", async () => {
    const tokens = new ChallengeTokens(vi.fn());
    const token = tokens.take(100);
    await vi.advanceTimersByTimeAsync(100);
    expect(await token).toBeUndefined();

    tokens.onSolved("late");
    expect(await tokens.take(100)).toBe("late");
  });

  it("does not give an old token", async () => {
    const tokens = new ChallengeTokens(vi.fn());
    tokens.onSolved("old");
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    const token = tokens.take(100);
    tokens.onSolved("new");
    expect(await token).toBe("new");
  });

  it("tries again after a failure", async () => {
    const restart = vi.fn();
    const tokens = new ChallengeTokens(restart);
    tokens.onFailed();
    const token = tokens.take(100);
    expect(restart).toHaveBeenCalledTimes(1);
    tokens.onFailed();
    expect(await token).toBeUndefined();
  });
});

describe("sendWithChallenge", () => {
  const take = (...values: (string | undefined)[]) => ({ take: vi.fn(async () => values.shift()) });

  it("sends without a token when it is not solved", async () => {
    const send = vi.fn(async (_challenge?: string) => ({ body: {} }));
    await sendWithChallenge(take(undefined), send);
    expect(send.mock.calls).toEqual([[undefined]]);
  });

  it("repeats once when the server requires a challenge", async () => {
    const send = vi.fn(async (_challenge?: string) => ({ body: { error: "challenge_required" } }));
    await sendWithChallenge(take(undefined, "token", "unused"), send);
    expect(send.mock.calls).toEqual([[undefined], ["token"]]);
  });

  it("does not repeat other errors", async () => {
    const send = vi.fn(async (_challenge?: string) => ({ body: { error: "resend_cooldown" } }));
    await sendWithChallenge(take("token", "unused"), send);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
