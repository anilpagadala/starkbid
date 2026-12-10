import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";
import ErrorHandler from "../middlewares/error.js";

const folders = new Map([
  ["MERN_AUCTION_PLATFORM_USERS", "profiles"],
  ["MERN_AUCTION_PLATFORM_AUCTIONS", "auctions"],
  ["MERN_AUCTION_PAYMENT_PROOFS", "proofs"],
]);
const mime = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const identifier = /^local\/(profiles|auctions|proofs)\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(jpeg|png|webp))$/;
const missing = () => new ErrorHandler("Local image unavailable.", 404);

async function storeFile(path, data) {
  const temporary = path + ".tmp";
  try {
    await writeFile(temporary, data, { flag: "wx", mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    if (error.code !== "EEXIST") await unlink(temporary).catch(() => {});
    throw error;
  }
}

export function localMediaStorage(directory, frontendOrigin) {
  const root = resolve(directory);
  function file(publicId, privateAsset) {
    const match = identifier.exec(publicId);
    if (!match || (match[1] === "proofs") !== privateAsset) return undefined;
    return { path: join(root, match[1], match[2]), type: mime[match[3]] };
  }

  async function read(publicId, privateAsset) {
    const target = file(publicId, privateAsset);
    if (!target) throw missing();
    try {
      return { data: await readFile(target.path), type: target.type };
    } catch (error) {
      if (error.code === "ENOENT") throw missing();
      throw error;
    }
  }

  return {
    async upload(buffer, folder, privateAsset = false) {
      const category = folders.get(folder);
      if (!category || (category === "proofs") !== privateAsset) throw new Error("Invalid local media category.");
      const { format } = await sharp(buffer).metadata();
      if (!Object.hasOwn(mime, format)) throw new Error("Invalid local media format.");
      const name = `${randomUUID()}.${format}`;
      const publicId = `local/${category}/${name}`;
      await mkdir(join(root, category), { recursive: true, mode: 0o700 });
      await storeFile(file(publicId, privateAsset).path, buffer);
      return { public_id: publicId, format,
        ...(privateAsset ? {} : { secure_url: new URL(`/api/v1/dev/media/${category}/${name}`, frontendOrigin).href }),
      };
    },
    async remove(publicId, privateAsset = false) {
      const target = file(publicId, privateAsset);
      if (!target) return;
      try { await unlink(target.path); } catch (error) { if (error.code !== "ENOENT") throw error; }
    },
    readPublic(category, name) { return read(`local/${category}/${name}`, false); },
    readPrivate(publicId) { return read(publicId, true); },
  };
}

export function localMailOutbox(directory) {
  const folder = join(resolve(directory), "mail");
  return {
    async send(message) {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const id = randomUUID();
      await storeFile(join(folder, `${Date.now()}-${id}.json`), JSON.stringify(message, null, 2) + "\n");
      return { messageId: id };
    },
  };
}
