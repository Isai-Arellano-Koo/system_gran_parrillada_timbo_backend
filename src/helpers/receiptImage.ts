import { mkdir, writeFile, readFile, unlink } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { v2 as cloudinary } from "cloudinary";
import { AppError } from "../middlewares/errorHandler";
import { env } from "../config/env";

const UPLOAD_DIR = path.join(process.cwd(), "uploads", "receipts");
const MAX_BYTES = 5 * 1024 * 1024;

const MIME_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const cloudinaryReady = () =>
  Boolean(
    env.cloudinary.cloudName &&
      env.cloudinary.apiKey &&
      env.cloudinary.apiSecret
  );

const configureCloudinary = () => {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
};

const parseDataUrl = (dataUrl: string) => {
  const match = dataUrl.trim().match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new AppError("La fotografía debe ser una imagen JPEG, PNG o WebP");
  }
  const mime = match[1].toLowerCase();
  const ext = MIME_EXT[mime];
  if (!ext) {
    throw new AppError("Solo se admiten fotos JPEG, PNG o WebP");
  }
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length) throw new AppError("La fotografía está vacía");
  if (buffer.length > MAX_BYTES) {
    throw new AppError("La fotografía no puede superar 5 MB");
  }
  return { mime, ext, buffer, dataUrl: dataUrl.trim() };
};

const isRemotePath = (imagePath: string) =>
  /^https?:\/\//i.test(imagePath) || imagePath.startsWith("cloudinary:");

/** Extrae public_id de una URL de Cloudinary o de `cloudinary:folder/id`. */
const cloudinaryPublicId = (imagePath: string) => {
  if (imagePath.startsWith("cloudinary:")) {
    return imagePath.slice("cloudinary:".length);
  }
  try {
    const url = new URL(imagePath);
    const marker = "/upload/";
    const idx = url.pathname.indexOf(marker);
    if (idx < 0) return null;
    let rest = url.pathname.slice(idx + marker.length);
    // quita versión /v123456/
    rest = rest.replace(/^v\d+\//, "");
    // quita transformaciones si vinieran (poco habitual en secure_url guardada)
    const parts = rest.split("/");
    while (parts.length && /^[^/]+_[^=]+=/.test(parts[0] || "")) {
      parts.shift();
    }
    const joined = parts.join("/");
    return joined.replace(/\.[a-z0-9]+$/i, "") || null;
  } catch {
    return null;
  }
};

export const saveReceiptImage = async (dataUrl: string) => {
  const parsed = parseDataUrl(dataUrl);

  if (cloudinaryReady()) {
    configureCloudinary();
    const publicId = randomUUID();
    const uploaded = await cloudinary.uploader.upload(parsed.dataUrl, {
      folder: env.cloudinary.folder,
      public_id: publicId,
      resource_type: "image",
      overwrite: false,
      unique_filename: false,
    });
    // Guardamos URL pública + marcador con public_id para borrar limpio
    return uploaded.secure_url || `cloudinary:${env.cloudinary.folder}/${publicId}`;
  }

  await mkdir(UPLOAD_DIR, { recursive: true });
  const filename = `${randomUUID()}${parsed.ext}`;
  await writeFile(path.join(UPLOAD_DIR, filename), parsed.buffer);
  return `receipts/${filename}`;
};

export const readReceiptImage = async (imagePath: string) => {
  if (isRemotePath(imagePath)) {
    const url = imagePath.startsWith("cloudinary:")
      ? (() => {
          configureCloudinary();
          return cloudinary.url(imagePath.slice("cloudinary:".length), {
            secure: true,
            resource_type: "image",
          });
        })()
      : imagePath;
    const response = await fetch(url);
    if (!response.ok) {
      throw new AppError("No se pudo leer la fotografía del comprobante", 502);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  const name = path.basename(imagePath);
  const full = path.join(UPLOAD_DIR, name);
  return readFile(full);
};

export const removeReceiptImage = async (imagePath: string | null | undefined) => {
  if (!imagePath) return;

  if (isRemotePath(imagePath) && cloudinaryReady()) {
    configureCloudinary();
    const publicId = cloudinaryPublicId(imagePath);
    if (publicId) {
      await cloudinary.uploader.destroy(publicId, { resource_type: "image" }).catch(() => undefined);
    }
    return;
  }

  if (isRemotePath(imagePath)) return;

  const name = path.basename(imagePath);
  await unlink(path.join(UPLOAD_DIR, name)).catch(() => undefined);
};

export const imageMime = (imagePath: string) => {
  if (isRemotePath(imagePath)) {
    const lower = imagePath.toLowerCase();
    if (lower.includes(".png")) return "image/png";
    if (lower.includes(".webp")) return "image/webp";
    return "image/jpeg";
  }
  const ext = path.extname(imagePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
};
