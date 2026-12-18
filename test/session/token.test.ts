import { expect, test } from "bun:test";
import {
  deviceName,
  isClientRefreshToken,
  redact,
  tokenExpiry,
} from "../../src/steam/session/token.ts";
import { fakeToken } from "../helpers/fakes.ts";

test("reads the expiry from a JWT", () => {
  const exp = new Date("2027-07-01T00:00:00Z");
  expect(tokenExpiry(fakeToken(exp))).toEqual(exp);
});

test("returns null for something that is not a JWT", () => {
  expect(tokenExpiry("nope")).toBeNull();
  expect(tokenExpiry("a.!!!.c")).toBeNull();
});

test("names the device after the host", () => {
  expect(deviceName("desk")).toBe("Idle Master on desk");
});

test("redacts tokens and cookie values", () => {
  const text = `failed with ${fakeToken(new Date())} and steamLoginSecure=abc%7C%7Cdef; sessionid=123`;
  const clean = redact(text);
  expect(clean).not.toContain("abc");
  expect(clean).not.toContain("=123");
  expect(clean).toContain("[token]");
  expect(clean).toContain("steamLoginSecure=[redacted]");
});

test("recognizes Steam client refresh tokens", () => {
  expect(isClientRefreshToken(fakeToken(new Date()))).toBe(true);
  expect(isClientRefreshToken(fakeToken(new Date(), { aud: ["web"] }))).toBe(false);
  expect(isClientRefreshToken(fakeToken(new Date(), { iss: "other" }))).toBe(false);
  expect(isClientRefreshToken("nope")).toBe(false);
});
