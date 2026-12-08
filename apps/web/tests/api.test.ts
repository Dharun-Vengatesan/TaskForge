import { describe, expect, it } from "vitest";
import { getApiBaseUrl } from "../src/lib/api";

describe("web API helper", () => {
  it("strips trailing slashes from API base URL", () => {
    expect(getApiBaseUrl("http://localhost:3001/")).toBe("http://localhost:3001");
    expect(getApiBaseUrl("https://api.taskforge.dev///")).toBe("https://api.taskforge.dev");
  });
});
