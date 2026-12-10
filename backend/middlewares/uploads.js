import multer from "multer";
import sharp from "sharp";
import ErrorHandler from "./error.js";

const mime = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

export function upload(field, { bytes, pixels }, { optional = false } = {}) {
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: bytes, files: 1, fields: 16, parts: 18, fieldSize: 16 * 1024 },
  }).single(field);
  return [
    parser,
    async (req, res, next) => {
      if (!req.file) return optional ? next() : next(new ErrorHandler("One image is required.", 422, "IMAGE_REQUIRED"));
      try {
        const image = sharp(req.file.buffer, { limitInputPixels: pixels, failOn: "warning" });
        const details = await image.metadata();
        if (!Object.hasOwn(mime, details.format) || req.file.mimetype !== mime[details.format]
          || !details.width || !details.height || details.width * details.height > pixels
          || (details.pages ?? 1) !== 1) {
          return next(new ErrorHandler("Upload a valid PNG, JPEG or WebP image.", 422, "INVALID_IMAGE"));
        }
        // Re-encoding verifies the full image and drops unneeded metadata.
        req.imageBuffer = await image.autoOrient().toFormat(details.format).toBuffer();
        delete req.file;
        next();
      } catch {
        next(new ErrorHandler("Upload a valid PNG, JPEG or WebP image.", 422, "INVALID_IMAGE"));
      }
    },
  ];
}
