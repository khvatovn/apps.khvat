const TOKEN_MAX_AGE = 8 * 60_000;

export class ChallengeTokens {
  private token: { value: string; at: number } | null = null;

  private failed = false;

  private waiter: ((token: string | undefined) => void) | null = null;

  constructor(private readonly restart: () => void) {}

  onSolved = (value: string) => {
    this.failed = false;
    if (this.waiter) {
      this.settle(value);
      this.restart();
      return;
    }
    this.token = { value, at: Date.now() };
  };

  onFailed = () => {
    this.failed = true;
    this.settle(undefined);
  };

  take = (timeout: number): Promise<string | undefined> => {
    const ready = this.token;
    this.token = null;

    if (ready) {
      this.restart();
      if (Date.now() - ready.at < TOKEN_MAX_AGE) return Promise.resolve(ready.value);
    } else if (this.failed) {
      this.failed = false;
      this.restart();
    }

    return new Promise((resolve) => {
      const timer = setTimeout(() => this.settle(undefined), timeout);
      this.waiter = (token) => {
        clearTimeout(timer);
        resolve(token);
      };
    });
  };

  dispose = () => this.settle(undefined);

  private settle = (token: string | undefined) => {
    const waiter = this.waiter;
    this.waiter = null;
    waiter?.(token);
  };
}

const FIRST_WAIT = 6_000;
const RETRY_WAIT = 20_000;

export const sendWithChallenge = async <T extends { body: { error?: string } }>(
  tokens: Pick<ChallengeTokens, "take">,
  send: (challenge?: string) => Promise<T>,
): Promise<T> => {
  const result = await send(await tokens.take(FIRST_WAIT));
  if (result.body?.error !== "challenge_required") return result;

  const retry = await tokens.take(RETRY_WAIT);
  return retry ? send(retry) : result;
};
