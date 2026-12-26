import "server-only";
import sharp from "sharp";

const MAX_UPLOAD = 400 * 1024;
const MAX_DATA_URI = 32 * 1024;

export async function normalizeProfilePhoto(photo: File): Promise<string | null> {
  if (!(photo instanceof File) || photo.type !== "image/jpeg" || !photo.size || photo.size > MAX_UPLOAD) {
    return null;
  }

  try {
    const bytes = Buffer.from(await photo.arrayBuffer());
    // Reject a mislabeled file before handing it to a general-purpose decoder.
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;

    const input = sharp(bytes, { limitInputPixels: 1_000_000, failOn: "warning" });
    const { format, pages } = await input.metadata();
    if (format !== "jpeg" || (pages ?? 1) !== 1) return null;

    // Apply EXIF orientation before the center crop. Re-encoding with sharp's
    // defaults strips metadata, including location and embedded thumbnails.
    const image = await input.autoOrient().resize(192, 192, { fit: "cover" })
      .webp({ quality: 70 }).toBuffer();
    const uri = `data:image/webp;base64,${image.toString("base64")}`;
    return uri.length <= MAX_DATA_URI ? uri : null;
  } catch {
    return null;
  }
}
