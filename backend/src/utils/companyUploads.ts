import fs from 'fs';
import path from 'path';
import Company, { ICompany } from '../models/Company';

export const COMPANY_UPLOAD_SUBFOLDERS = ['logo', 'icon', 'avatars', 'files', 'projects'] as const;

export type CompanyUploadKind = (typeof COMPANY_UPLOAD_SUBFOLDERS)[number];

export const getUploadsRoot = (): string => {
  if (process.env.UPLOADS_ROOT) {
    return path.resolve(process.env.UPLOADS_ROOT);
  }

  return path.join(__dirname, '../../uploads');
};

const slugify = (value: string): string => {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'dj')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'company';
};

export const allocateUniqueSlug = async (name: string, excludeId?: string): Promise<string> => {
  const base = slugify(name);
  let slug = base;
  let suffix = 2;

  while (true) {
    const query: any = { uploadSlug: slug };
    if (excludeId) {
      query._id = { $ne: excludeId };
    }

    const existing = await Company.findOne(query).select('_id');
    if (!existing) {
      return slug;
    }

    slug = `${base}-${suffix}`.slice(0, 50);
    suffix += 1;
  }
};

export const getCompanyUploadDir = (slug: string): string => {
  return path.join(getUploadsRoot(), slug);
};

export const ensureCompanyUploadDirs = (slug: string): string => {
  const companyDir = getCompanyUploadDir(slug);
  fs.mkdirSync(companyDir, { recursive: true });

  COMPANY_UPLOAD_SUBFOLDERS.forEach((folder) => {
    fs.mkdirSync(path.join(companyDir, folder), { recursive: true });
  });

  return companyDir;
};

export const removeCompanyUploadDirs = (slug?: string | null): void => {
  if (!slug) {
    return;
  }

  const companyDir = getCompanyUploadDir(slug);
  if (fs.existsSync(companyDir)) {
    fs.rmSync(companyDir, { recursive: true, force: true });
  }
};

export const ensureCompanyHasUploadSlug = async (company: ICompany): Promise<string> => {
  if (company.uploadSlug) {
    ensureCompanyUploadDirs(company.uploadSlug);
    return company.uploadSlug;
  }

  const slug = await allocateUniqueSlug(company.name, String(company._id));
  company.uploadSlug = slug;
  await company.save();
  ensureCompanyUploadDirs(slug);
  return slug;
};

export const provisionCompanyUploads = async (company: ICompany): Promise<string> => {
  const slug = await ensureCompanyHasUploadSlug(company);
  console.log(`📁 Company upload folder ready: ${getCompanyUploadDir(slug)}`);
  return slug;
};

export const syncCompanyUploadFolders = async (): Promise<void> => {
  const companies = await Company.find().select('name uploadSlug');
  for (const company of companies) {
    try {
      await ensureCompanyHasUploadSlug(company);
    } catch (error: any) {
      console.error(`❌ Could not create upload folder for ${company.name}:`, error.message);
    }
  }

  console.log(`📁 Upload folders synced for ${companies.length} companies in ${getUploadsRoot()}`);
};
