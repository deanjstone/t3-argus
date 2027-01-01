import { describe, expect, it } from "vite-plus/test";

import {
  chooseCookoutTarget,
  parseStoredLastThread,
  resolveCookoutBoardAddress,
} from "./cookoutBoard";

const openThread = { environmentId: "env-open", threadId: "thread-open" };
const lastThread = { environmentId: "env-last", threadId: "thread-last" };

describe("resolveCookoutBoardAddress", () => {
  it("accepts http and https addresses and trims whitespace", () => {
    expect(resolveCookoutBoardAddress("  https://board.example.test/  ")).toBe(
      "https://board.example.test/",
    );
    expect(resolveCookoutBoardAddress("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080/");
  });

  it("refuses every other scheme", () => {
    expect(resolveCookoutBoardAddress("javascript:alert(1)")).toBeNull();
    expect(resolveCookoutBoardAddress("file:///etc/passwd")).toBeNull();
    expect(resolveCookoutBoardAddress("tauri://localhost")).toBeNull();
  });

  it("treats empty, missing and unparseable values as no address", () => {
    expect(resolveCookoutBoardAddress(null)).toBeNull();
    expect(resolveCookoutBoardAddress(undefined)).toBeNull();
    expect(resolveCookoutBoardAddress("")).toBeNull();
    expect(resolveCookoutBoardAddress("   ")).toBeNull();
    expect(resolveCookoutBoardAddress("not a url")).toBeNull();
  });
});

describe("chooseCookoutTarget", () => {
  it("prefers the open thread over the last open thread", () => {
    expect(chooseCookoutTarget({ openThread, lastThread })).toEqual({
      kind: "thread",
      threadRef: openThread,
    });
  });

  it("falls back to the last open thread when no thread is open", () => {
    expect(chooseCookoutTarget({ openThread: null, lastThread })).toEqual({
      kind: "thread",
      threadRef: lastThread,
    });
  });

  it("uses the normal browser when no thread is known, and never creates one", () => {
    expect(chooseCookoutTarget({ openThread: null, lastThread: null })).toEqual({
      kind: "system-browser",
    });
  });
});

describe("parseStoredLastThread", () => {
  it("reads a stored thread reference", () => {
    expect(parseStoredLastThread(JSON.stringify(lastThread))).toEqual(lastThread);
  });

  it("returns null for missing, malformed or partial values", () => {
    expect(parseStoredLastThread(null)).toBeNull();
    expect(parseStoredLastThread("{not json")).toBeNull();
    expect(parseStoredLastThread(JSON.stringify({ environmentId: "env-last" }))).toBeNull();
    expect(parseStoredLastThread(JSON.stringify(["env", "thread"]))).toBeNull();
  });
});
