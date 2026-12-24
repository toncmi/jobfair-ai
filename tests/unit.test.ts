import { describe, expect, it } from "vitest";
import { deleteLast } from "@/components/kiosk/ThaiKeyboard";
import { ACTIVITIES, isActivityCode } from "@/lib/activities";
import { createKioskToken, verifyKioskToken } from "@/lib/kiosk-auth";
import { canTransition } from "@/lib/session-machine";
import { resolveStoragePath } from "@/lib/storage";

describe("on-screen keyboard", () => {
  it("deletes a tone mark without removing the letter under it", () => {
    expect(deleteLast("บ้")).toBe("บ");
    expect(deleteLast("บ")).toBe("");
    expect(deleteLast("")).toBe("");
  });
});

describe("session stages", () => {
  it("allows the real flow, including retry and retake", () => {
    expect(canTransition("CONSENT", "ACTIVITY")).toBe(true);
    expect(canTransition("ACTIVITY", "PROCESSING")).toBe(true);
    expect(canTransition("PROCESSING", "RESULT")).toBe(true);
    expect(canTransition("PROCESSING", "ACTIVITY")).toBe(true);
    expect(canTransition("RESULT", "QR_CODE")).toBe(true);
    expect(canTransition("RESULT", "ACTIVITY")).toBe(true);
  });

  it("refuses skipping consent or moving past the end", () => {
    expect(canTransition("CONSENT", "RESULT")).toBe(false);
    expect(canTransition("CONSENT", "PROCESSING")).toBe(false);
    expect(canTransition("QR_CODE", "ACTIVITY")).toBe(false);
  });
});

describe("kiosk token", () => {
  const id = "4f7a2c1e-0000-4000-8000-000000000001";

  const keyHash = "a".repeat(64);

  it("accepts its own token", () => {
    expect(verifyKioskToken(createKioskToken(id, keyHash))).toEqual({ kioskId: id, tag: "a".repeat(16) });
  });

  it("rejects a tampered id, key tag, signature or shape", () => {
    const [, tag, expiry, signature] = createKioskToken(id, keyHash).split(".");
    expect(verifyKioskToken(`other-id.${tag}.${expiry}.${signature}`)).toBeNull();
    expect(verifyKioskToken(`${id}.${"b".repeat(16)}.${expiry}.${signature}`)).toBeNull();
    expect(verifyKioskToken(`${id}.${tag}.${expiry}.AAAA`)).toBeNull();
    expect(verifyKioskToken("nonsense")).toBeNull();
    expect(verifyKioskToken(`${id}.${tag}.${expiry}.${signature}.extra`)).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = createKioskToken(id, keyHash, Date.now() - 1000 * 60 * 60 * 24 * 31);
    expect(verifyKioskToken(token)).toBeNull();
  });
});

describe("storage paths", () => {
  it("stays inside the private folder", () => {
    expect(resolveStoragePath("a/b.jpg")).toContain("b.jpg");
    expect(() => resolveStoragePath("../secret")).toThrow();
    expect(() => resolveStoragePath("a/../../secret")).toThrow();
    expect(() => resolveStoragePath(".")).toThrow();
  });
});

describe("activity definitions", () => {
  it("rejects inherited object keys as activity codes", () => {
    expect(isActivityCode("photo")).toBe(true);
    expect(isActivityCode("constructor")).toBe(false);
    expect(isActivityCode("admin")).toBe(false);
  });

  it("states the configured retention period in every consent text", () => {
    for (const activity of Object.values(ACTIVITIES)) {
      expect(activity.consentItems(48).join(" ")).toContain("48");
    }
  });
});
