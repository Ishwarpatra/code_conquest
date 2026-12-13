import { beforeEach, describe, expect, it } from "vitest";
import { clearUploadPending, isUploadPending, markUploadPending } from "../src/pendingUpload";

beforeEach(() => sessionStorage.clear());

describe("post-upload polling marker", () => {
  it("keeps awaiting-upload projects pollable for a bounded grace period", () => {
    markUploadPending("p-1", 1_000);
    expect(isUploadPending("p-1", 1_001)).toBe(true);
    expect(isUploadPending("p-1", 120_999)).toBe(true);
    expect(isUploadPending("p-1", 121_000)).toBe(false);
    expect(sessionStorage.getItem("codeconquest:pending-upload:p-1")).toBeNull();
  });

  it("clears the marker when the project changes state", () => {
    markUploadPending("p-2", 1_000);
    clearUploadPending("p-2");
    expect(isUploadPending("p-2", 1_001)).toBe(false);
  });
});
