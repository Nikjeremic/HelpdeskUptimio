import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { ensureCompanyHasUploadSlug, getCompanyUploadDir } from './companyUploads';
import { ICompany } from '../models/Company';

const MAX_FILE_MB = Number(process.env.PROJECT_UPLOAD_MAX_MB || 8);

export const getProjectUploadDir = (slug: string): string =>
  path.join(getCompanyUploadDir(slug), 'projects');

export const ensureProjectUploadDir = async (company: ICompany): Promise<string> => {
  const slug = await ensureCompanyHasUploadSlug(company);
  const dir = getProjectUploadDir(slug);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

export const projectAttachmentPath = (slug: string, storedFilename: string): string =>
  path.join(getProjectUploadDir(slug), path.basename(storedFilename));

export const safeRemoveProjectFile = (slug?: string | null, storedFilename?: string | null): void => {
  if (!slug || !storedFilename) return;
  const filePath = projectAttachmentPath(slug, storedFilename);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
};

export const uploadProjectFile = multer({
  storage: multer.diskStorage({
    destination: (req: any, _file, cb) => {
      const company = req.projectCompany;
      if (!company) {
        cb(new Error('Company is required for project uploads'), '');
        return;
      }
      ensureProjectUploadDir(company)
        .then((dir) => cb(null, dir))
        .catch((error) => cb(error, ''));
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').slice(0, 12);
      cb(null, `${crypto.randomUUID()}${ext}`);
    }
  }),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024 }
});
