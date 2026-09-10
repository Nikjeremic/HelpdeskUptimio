import Invoice from '../models/Invoice';

export const PROJECTS_MONTHLY_FEE = 29;
export const PROJECTS_MONTHLY_CODE = 'PROJECTS_MONTHLY';
export const PROJECTS_MONTHLY_DESCRIPTION = 'Uptimio Projects — monthly';

export const companyBillsProjectsModule = (company: any): boolean =>
  Boolean(company && !company.isOwner && company.modules?.projects);

export const projectsMonthlyItem = () => ({
  code: PROJECTS_MONTHLY_CODE,
  description: PROJECTS_MONTHLY_DESCRIPTION,
  quantity: 1,
  unitPrice: PROJECTS_MONTHLY_FEE
});

export const isProjectsMonthlyItem = (item: { code?: string; description?: string } | null | undefined): boolean =>
  Boolean(
    item &&
    (item.code === PROJECTS_MONTHLY_CODE || item.description === PROJECTS_MONTHLY_DESCRIPTION)
  );

const startOfMonth = (date = new Date()) => {
  const start = new Date(date);
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  return start;
};

export const companyHasProjectsFeeThisMonth = async (companyId: string): Promise<boolean> => {
  if (!companyId) return false;
  const start = startOfMonth();
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  const existing = await Invoice.findOne({
    clientCompany: companyId,
    createdAt: { $gte: start, $lt: end },
    $or: [
      { 'items.code': PROJECTS_MONTHLY_CODE },
      { 'items.description': PROJECTS_MONTHLY_DESCRIPTION }
    ]
  }).select('_id');
  return Boolean(existing);
};

export const resolveProjectsMonthlyFee = async (company: any) => {
  if (!companyBillsProjectsModule(company)) {
    return { eligible: false, alreadyBilled: false, item: null as ReturnType<typeof projectsMonthlyItem> | null };
  }
  const alreadyBilled = await companyHasProjectsFeeThisMonth(String(company._id));
  return {
    eligible: true,
    alreadyBilled,
    item: alreadyBilled ? null : projectsMonthlyItem()
  };
};
