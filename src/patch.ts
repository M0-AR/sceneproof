import { createHash } from "node:crypto";
import { z } from "zod";

const JSON_POINTER = /^(?:\/(?:[^~/]|~[01])*)*$/;

export const JsonPointerSchema = z
  .string()
  .regex(JSON_POINTER, 'Use a JSON Pointer such as /entities/0/id or "" for the whole document');

export const JsonPatchOperationSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add"), path: JsonPointerSchema, value: z.unknown() }).describe("Add or replace a value at path."),
  z.strictObject({ op: z.literal("remove"), path: JsonPointerSchema }).describe("Remove the value at path."),
  z.strictObject({ op: z.literal("replace"), path: JsonPointerSchema, value: z.unknown() }).describe("Replace an existing value at path."),
  z.strictObject({ op: z.literal("move"), from: JsonPointerSchema, path: JsonPointerSchema }).describe("Move a value from one path to another."),
  z.strictObject({ op: z.literal("copy"), from: JsonPointerSchema, path: JsonPointerSchema }).describe("Copy a value from one path to another."),
  z.strictObject({ op: z.literal("test"), path: JsonPointerSchema, value: z.unknown() }).describe("Fail unless the value at path equals value."),
]);

export const JsonPatchSchema = z.array(JsonPatchOperationSchema).min(1).max(1000);

export type JsonPatchOperation = z.infer<typeof JsonPatchOperationSchema>;

export class PatchError extends Error {
  readonly index: number;
  readonly code: string;
  readonly path: string;
  readonly operation?: string;

  constructor(index: number, code: string, path: string, message: string, operation?: string) {
    super(`Patch operation ${index} failed [${code}] at ${path || "/"}: ${message}`);
    this.name = "PatchError";
    this.index = index;
    this.code = code;
    this.path = path;
    this.operation = operation;
  }
}

export function escapePointerToken(token: string): string {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

export function parseJsonPointer(pointer: string): string[] {
  if (pointer === "") return [];
  if (!JSON_POINTER.test(pointer)) {
    throw new Error(`Invalid JSON Pointer "${pointer}"`);
  }
  return pointer
    .slice(1)
    .split("/")
    .map((token) => token.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function isArrayIndex(token: string): boolean {
  return /^(?:0|[1-9][0-9]*)$/.test(token);
}

function arrayIndex(token: string, length: number, allowAppend: boolean, index: number, path: string): number {
  if (token === "-" && allowAppend) return length;
  if (!isArrayIndex(token)) {
    throw new PatchError(index, "invalid_index", path, `Expected an array index${allowAppend ? ' or "-"' : ""}, got "${token}"`);
  }
  const parsed = Number(token);
  const maximum = allowAppend ? length : length - 1;
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maximum) {
    throw new PatchError(index, "index_out_of_bounds", path, `Array index ${token} is outside length ${length}`);
  }
  return parsed;
}

function resolveParent(
  root: unknown,
  tokens: readonly string[],
  index: number,
  path: string,
): { parent: unknown; key: string | number } {
  if (tokens.length === 0) {
    throw new PatchError(index, "root_parent", path, "The document root has no parent");
  }
  let current: unknown = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const token = tokens[i]!;
    if (Array.isArray(current)) {
      const at = arrayIndex(token, current.length, false, index, path);
      current = current[at];
    } else if (current !== null && typeof current === "object") {
      const record = current as Record<string, unknown>;
      if (!Object.hasOwn(record, token)) {
        throw new PatchError(index, "path_not_found", path, `Parent path segment "${token}" does not exist`);
      }
      current = record[token];
    } else {
      throw new PatchError(index, "path_not_found", path, `Cannot traverse through ${current === null ? "null" : typeof current}`);
    }
  }
  const key = tokens[tokens.length - 1]!;
  if (Array.isArray(current)) {
    return { parent: current, key: arrayIndex(key, current.length, false, index, path) };
  }
  if (current !== null && typeof current === "object") {
    return { parent: current, key };
  }
  throw new PatchError(index, "path_not_found", path, `Parent is ${current === null ? "null" : typeof current}, not an object or array`);
}

function getAt(root: unknown, tokens: readonly string[], index: number, path: string): unknown {
  let current: unknown = root;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      const at = arrayIndex(token, current.length, false, index, path);
      current = current[at];
    } else if (current !== null && typeof current === "object") {
      const record = current as Record<string, unknown>;
      if (!Object.hasOwn(record, token)) {
        throw new PatchError(index, "path_not_found", path, `Path segment "${token}" does not exist`);
      }
      current = record[token];
    } else {
      throw new PatchError(index, "path_not_found", path, `Cannot traverse through ${current === null ? "null" : typeof current}`);
    }
  }
  return current;
}

function addAt(root: unknown, tokens: readonly string[], value: unknown, index: number, path: string): unknown {
  if (tokens.length === 0) return value;
  const { parent, key } = resolveParentAllowAppend(root, tokens, index, path);
  if (Array.isArray(parent)) {
    const at = arrayIndex(String(key), parent.length, true, index, path);
    parent.splice(at, 0, value);
  } else {
    setOwn(parent as Record<string, unknown>, String(key), value);
  }
  return root;
}

function setOwn(record: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(record, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function resolveParentAllowAppend(
  root: unknown,
  tokens: readonly string[],
  index: number,
  path: string,
): { parent: unknown; key: string | number } {
  const last = tokens[tokens.length - 1]!;
  let current: unknown = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const token = tokens[i]!;
    if (Array.isArray(current)) {
      const at = arrayIndex(token, current.length, false, index, path);
      current = current[at];
    } else if (current !== null && typeof current === "object") {
      const record = current as Record<string, unknown>;
      if (!Object.hasOwn(record, token)) {
        throw new PatchError(index, "path_not_found", path, `Parent path segment "${token}" does not exist`);
      }
      current = record[token];
    } else {
      throw new PatchError(index, "path_not_found", path, `Cannot traverse through ${current === null ? "null" : typeof current}`);
    }
  }
  if (Array.isArray(current)) {
    if (last === "-") return { parent: current, key: "-" };
    const at = arrayIndex(last, current.length, true, index, path);
    return { parent: current, key: at };
  }
  if (current !== null && typeof current === "object") {
    return { parent: current, key: last };
  }
  throw new PatchError(index, "path_not_found", path, `Parent is ${current === null ? "null" : typeof current}, not an object or array`);
}

function removeAt(root: unknown, tokens: readonly string[], index: number, path: string): { root: unknown; removed: unknown } {
  if (tokens.length === 0) {
    throw new PatchError(index, "root_remove", path, "Removing the whole document is not supported");
  }
  const { parent, key } = resolveParent(root, tokens, index, path);
  if (Array.isArray(parent)) {
    if (typeof key !== "number") {
      throw new PatchError(index, "invalid_index", path, "Array removal requires a numeric index");
    }
    const [removed] = parent.splice(key, 1);
    return { root, removed };
  }
  const record = parent as Record<string, unknown>;
  const name = String(key);
  if (!Object.hasOwn(record, name)) {
    throw new PatchError(index, "path_not_found", path, `Path segment "${name}" does not exist`);
  }
  const removed = record[name];
  delete record[name];
  return { root, removed };
}

function replaceAt(root: unknown, tokens: readonly string[], value: unknown, index: number, path: string): unknown {
  if (tokens.length === 0) return value;
  const { parent, key } = resolveParent(root, tokens, index, path);
  if (Array.isArray(parent)) {
    if (typeof key !== "number") {
      throw new PatchError(index, "invalid_index", path, "Array replacement requires a numeric index");
    }
    if (key >= parent.length) {
      throw new PatchError(index, "path_not_found", path, "Array index does not exist");
    }
    parent[key] = value;
  } else {
    const record = parent as Record<string, unknown>;
    const name = String(key);
    if (!Object.hasOwn(record, name)) {
      throw new PatchError(index, "path_not_found", path, `Path segment "${name}" does not exist`);
    }
    setOwn(record, name, value);
  }
  return root;
}

export function jsonDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => jsonDeepEqual(item, b[i]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.hasOwn(right, key) && jsonDeepEqual(left[key], right[key]));
}

function isJsonValue(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    const ok = value.every((item) => isJsonValue(item, seen));
    seen.delete(value);
    return ok;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) return false;
  const ok = Object.values(value as Record<string, unknown>).every((item) => isJsonValue(item, seen));
  seen.delete(value);
  return ok;
}

function cloneJson<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function assertJsonValue(value: unknown, index: number, path: string): void {
  if (!isJsonValue(value)) {
    throw new PatchError(index, "invalid_value", path, "Patch values must be JSON-serializable data");
  }
}

function tokensArePrefix(prefix: readonly string[], full: readonly string[]): boolean {
  return prefix.length < full.length && prefix.every((token, i) => token === full[i]);
}

export function applyJsonPatch<T>(document: T, operations: readonly JsonPatchOperation[]): T {
  if (!Array.isArray(operations) || operations.length > 1000) {
    throw new PatchError(0, "invalid_patch", "", "A patch must be an array of at most 1000 operations");
  }
  let root: unknown = cloneJson(document);
  operations.forEach((operation, index) => {
    const parsed = JsonPatchOperationSchema.safeParse(operation);
    if (!parsed.success) {
      const pointer =
        operation && typeof operation === "object" && "path" in operation && typeof operation.path === "string"
          ? operation.path
          : "";
      const from =
        operation && typeof operation === "object" && "from" in operation && typeof operation.from === "string"
          ? operation.from
          : undefined;
      if (typeof pointer === "string" && pointer.length > 0 && !JSON_POINTER.test(pointer)) {
        throw new PatchError(index, "invalid_pointer", pointer, `Invalid JSON Pointer "${pointer}". Use "/" tokens with "~0" and "~1" escapes.`);
      }
      if (from !== undefined && !JSON_POINTER.test(from)) {
        throw new PatchError(index, "invalid_pointer", from, `Invalid JSON Pointer "${from}". Use "/" tokens with "~0" and "~1" escapes.`);
      }
      throw new PatchError(index, "invalid_operation", pointer, parsed.error.issues[0]?.message ?? "Invalid operation");
    }
    const op = parsed.data;
    const path = op.path;
    const tokens = parseJsonPointer(path);
    try {
      switch (op.op) {
        case "add": {
          assertJsonValue(op.value, index, path);
          root = addAt(root, tokens, cloneJson(op.value), index, path);
          break;
        }
        case "remove": {
          root = removeAt(root, tokens, index, path).root;
          break;
        }
        case "replace": {
          assertJsonValue(op.value, index, path);
          if (tokens.length > 0) getAt(root, tokens, index, path);
          root = replaceAt(root, tokens, cloneJson(op.value), index, path);
          break;
        }
        case "move": {
          const fromTokens = parseJsonPointer(op.from);
          if (tokensArePrefix(fromTokens, tokens)) {
            throw new PatchError(index, "invalid_move", path, "Cannot move a value into one of its own children");
          }
          const { removed } = removeAt(root, fromTokens, index, op.from);
          root = addAt(root, tokens, removed, index, path);
          break;
        }
        case "copy": {
          const fromTokens = parseJsonPointer(op.from);
          const value = cloneJson(getAt(root, fromTokens, index, op.from));
          root = addAt(root, tokens, value, index, path);
          break;
        }
        case "test": {
          assertJsonValue(op.value, index, path);
          const actual = getAt(root, tokens, index, path);
          if (!jsonDeepEqual(actual, op.value)) {
            throw new PatchError(index, "test_failed", path, "The value at path does not equal the test value");
          }
          break;
        }
      }
    } catch (error) {
      if (error instanceof PatchError) throw error;
      throw new PatchError(index, "invalid_operation", path, error instanceof Error ? error.message : String(error), op.op);
    }
  });
  return root as T;
}

function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  const kind = typeof value;
  if (kind === "string" || kind === "number" || kind === "boolean") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(",")}]`;
  }
  if (kind === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return "null";
}

export function hashJson(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}
