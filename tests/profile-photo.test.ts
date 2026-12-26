import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { normalizeProfilePhoto } from "@/lib/friends/profile-photo";

function photo(bytes: Buffer, type = "image/jpeg") {
  return new File([new Uint8Array(bytes)], "avatar.jpg", { type });
}

function solid(width: number, height: number, background = "#357099") {
  return sharp({ create: { width, height, channels: 3, background } });
}

async function normalized(bytes: Buffer) {
  const result = await normalizeProfilePhoto(photo(bytes));
  assert.ok(result);
  assert.match(result, /^data:image\/webp;base64,/);
  assert.ok(result.length <= 32 * 1024);
  const output = Buffer.from(result.split(",")[1], "base64");
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 192);
  assert.equal(metadata.height, 192);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.icc, undefined);
  assert.equal(metadata.orientation, undefined);
  return output;
}

test("converts a browser-sized JPEG to a compact WebP", async () => {
  const pixels = Buffer.alloc(320 * 320 * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i ^ (i >> 5)) & 255;
  const input = await sharp(pixels, { raw: { width: 320, height: 320, channels: 3 } })
    .jpeg({ quality: 90 }).toBuffer();
  await normalized(input);
});

test("honors orientation, center crops, and discards the original metadata", async () => {
  // Only the middle red and blue stripes should remain after the square crop.
  const red = await solid(100, 200, "red").png().toBuffer();
  const blue = await solid(100, 200, "blue").png().toBuffer();
  const input = await solid(400, 200, "green")
    .composite([{ input: red, left: 100, top: 0 }, { input: blue, left: 200, top: 0 }])
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  assert.equal((await sharp(input).metadata()).orientation, 6);
  const output = await normalized(input);
  const { data, info } = await sharp(output).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => (y * info.width + x) * info.channels;
  assert.ok(data[pixel(96, 12)] > 230, "the cropped top is red");
  assert.ok(data[pixel(96, 180) + 2] > 230, "the cropped bottom is blue");
});

test("enforces the compressed byte and decoded pixel limits independently", async () => {
  const input = await solid(1000, 1000).jpeg().toBuffer();
  const max = 400 * 1024;
  const padded = Buffer.concat([input, Buffer.alloc(max + 1 - input.length)]);
  await normalized(padded.subarray(0, max));
  assert.equal(await normalizeProfilePhoto(photo(padded)), null);
  const oversized = await solid(1001, 1000).jpeg().toBuffer();
  assert.ok(oversized.length < max);
  assert.equal(await normalizeProfilePhoto(photo(oversized)), null);
});

test("rejects wrong MIME types, empty, damaged, mislabeled and animated files", async () => {
  const jpeg = await solid(320, 320).jpeg().toBuffer();
  const gif = await sharp(Buffer.from([255, 0, 0, 0, 0, 255]), {
    raw: { width: 1, height: 2, channels: 3, pageHeight: 1 },
  }).gif().toBuffer();
  assert.equal((await sharp(gif).metadata()).pages, 2);
  for (const file of [
    photo(jpeg, "image/png"),
    photo(Buffer.alloc(0)),
    photo(jpeg.subarray(0, -50)),
    photo(Buffer.from([0xff, 0xd8, 0xff, 0x00])),
    photo(await solid(320, 320).png().toBuffer()),
    photo(gif),
  ]) {
    assert.equal(await normalizeProfilePhoto(file), null);
  }
});
