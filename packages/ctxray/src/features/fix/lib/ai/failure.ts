import type { MessageKey, Params } from "#shared/i18n/index.ts";

// Why `--ai` can't run, in the user's language once the command shows it.
export class AiFailure extends Error {
  readonly key: MessageKey;
  readonly params: Params;
  constructor(key: MessageKey, params: Params = {}) {
    super(key);
    this.key = key;
    this.params = params;
  }
  static throw(key: MessageKey, params: Params = {}): never {
    throw new AiFailure(key, params);
  }
}
