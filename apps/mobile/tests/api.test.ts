import { describe, expect, it } from "vitest";
import { getDefaultApiBaseUrl, normalizeApiUrl } from "../src/api";

describe("TaskForge mobile API helpers", () => {
  it("normalizes base URLs cleanly", () => {
    expect(normalizeApiUrl(" http://192.168.1.15:3001/// ")).toBe("http://192.168.1.15:3001");
  });

  it("picks appropriate emulator defaults by mobile platform", () => {
    expect(getDefaultApiBaseUrl("android")).toBe("http://10.0.2.2:3001");
    expect(getDefaultApiBaseUrl("ios")).toBe("http://localhost:3001");
  });
});
