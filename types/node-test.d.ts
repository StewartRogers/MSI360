declare module "node:test" {
  type TestCallback = () => void | Promise<void>;
  type HookCallback = () => void | Promise<void>;

  function test(name: string, callback: TestCallback): void;
  function test(name: string, options: unknown, callback: TestCallback): void;

  function beforeEach(callback: HookCallback): void;
  function afterEach(callback: HookCallback): void;

  const mock: {
    method<T extends object>(object: T, methodName: keyof T & string, implementation?: (...args: any[]) => unknown): unknown;
    restoreAll(): void;
  };

  export { test, beforeEach, afterEach, mock };
  export default test;
}

declare module "node:assert/strict" {
  type AssertionMessage = string | Error;

  function ok(value: unknown, message?: AssertionMessage): asserts value;
  function equal(actual: unknown, expected: unknown, message?: AssertionMessage): void;
  function notEqual(actual: unknown, expected: unknown, message?: AssertionMessage): void;
  function deepEqual(actual: unknown, expected: unknown, message?: AssertionMessage): void;
  function match(value: string, pattern: RegExp, message?: AssertionMessage): void;
  function rejects(promise: Promise<unknown>, validate?: (error: unknown) => boolean, message?: AssertionMessage): Promise<void>;

  const assert: {
    ok: typeof ok;
    equal: typeof equal;
    notEqual: typeof notEqual;
    deepEqual: typeof deepEqual;
    match: typeof match;
    rejects: typeof rejects;
  };

  export { ok, equal, notEqual, deepEqual, match, rejects };
  export default assert;
}

declare module "node:fs" {
  function readdirSync(path: string): string[];
  function readFileSync(path: string, encoding: "utf8"): string;

  export { readdirSync, readFileSync };
}
