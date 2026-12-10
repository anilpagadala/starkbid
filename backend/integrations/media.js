import { v2 as cloudinary } from "cloudinary";

export function cloudMedia(credentials) {
  const options = { ...credentials, secure: true };
  return {
    upload(buffer, folder, privateAsset = false) {
      return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          ...options,
          resource_type: "image",
          type: privateAsset ? "authenticated" : "upload",
          folder,
        }, (error, result) => {
          if (error || !result?.public_id || !result?.secure_url) reject(new Error("Media upload failed."));
          else resolve(result);
        });
        stream.on("error", reject);
        stream.end(buffer);
      });
    },
    async remove(publicId, privateAsset = false) {
      await cloudinary.uploader.destroy(publicId, {
        ...options,
        resource_type: "image",
        type: privateAsset ? "authenticated" : "upload",
      });
    },
    proofLink(publicId, format) {
      return cloudinary.utils.private_download_url(publicId, format, {
        ...options,
        type: "authenticated",
        expires_at: Math.floor(Date.now() / 1000) + 60,
      });
    },
  };
}

export async function saveWithMedia(req, folder, persist, privateAsset = false, isReferenced) {
  const media = req.app.locals.media;
  const image = await media.upload(req.imageBuffer, folder, privateAsset);
  try {
    return await persist(image);
  } catch (error) {
    try {
      const uncertain = error.hasErrorLabel?.("UnknownTransactionCommitResult") || error.name === "MongoNetworkError";
      if (uncertain || isReferenced && await isReferenced(image.public_id)) {
        req.app.locals.logger.warn({ requestId: req.id, event: "media_cleanup_deferred" });
      } else {
        await media.remove(image.public_id, privateAsset);
      }
    } catch {
      req.app.locals.logger.warn({ requestId: req.id, event: "media_cleanup_failed" });
    }
    throw error;
  }
}
