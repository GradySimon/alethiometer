import { randomBytes } from "node:crypto";

// URL-safe base64 encoded UUID v4 bytes (22 chars, no padding).
export function base64UuidV4(): string {
  const bytes = randomBytes(16);

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  return bytes.toString("base64url");
}
