import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CompanyUploadKind, ensureCompanyUploadDirs, getUploadsRoot } from './companyUploads';

export const MAX_IMAGE_SIZE_BYTES = 200 * 1024; // 200KB
export const MAX_CHAT_FILE_BYTES = 5 * 1024 * 1024; // 5MB

const ALLOWED_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};

export function parseBase64Image(
  dataUrl: string,
  maxBytes: number = MAX_IMAGE_SIZE_BYTES
): { buffer: Buffer; ext: string; mime: string } {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new Error('Image was not provided');
  }

  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid image format. Allowed formats: JPEG, PNG, WebP, GIF');
  }

  const mime = match[1];
  const base64Data = match[2];
  const buffer = Buffer.from(base64Data, 'base64');

  if (buffer.length > maxBytes) {
    throw new Error(maxBytes > MAX_IMAGE_SIZE_BYTES
      ? 'Attachment must not be larger than 5MB'
      : 'Image must not be larger than 200KB');
  }

  if (buffer.length === 0) {
    throw new Error('Image is empty');
  }

  return {
    buffer,
    ext: ALLOWED_MIME_TYPES[mime],
    mime
  };
}

export function saveCompanyImage(
  slug: string,
  kind: CompanyUploadKind,
  id: string,
  dataUrl: string
): string {
  const { buffer, ext } = parseBase64Image(dataUrl);
  const dir = path.join(ensureCompanyUploadDirs(slug), kind);
  const fileId = kind === 'logo' || kind === 'icon' ? kind : id;

  const existingFiles = fs.readdirSync(dir).filter((file) => file.startsWith(`${fileId}.`));
  existingFiles.forEach((file) => {
    fs.unlinkSync(path.join(dir, file));
  });

  const filename = `${fileId}.${ext}`;
  fs.writeFileSync(path.join(dir, filename), buffer);

  return `/uploads/${slug}/${kind}/${filename}`;
}

export function saveChatAttachment(slug: string, dataUrl: string): string {
  const { buffer, ext } = parseBase64Image(dataUrl, MAX_CHAT_FILE_BYTES);
  const dir = path.join(ensureCompanyUploadDirs(slug), 'files');
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(dir, filename), buffer);
  return `/uploads/${slug}/files/${filename}`;
}

export function deleteStoredImage(storedPath?: string | null): void {
  if (!storedPath || !storedPath.startsWith('/uploads/')) {
    return;
  }

  const relativePath = storedPath.replace(/^\/uploads\//, '');
  const filePath = path.join(getUploadsRoot(), relativePath);

  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}
