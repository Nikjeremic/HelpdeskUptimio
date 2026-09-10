export const resolveFinishedColumnId = (project: any): string => {
  if (project?.finishedColumnId) return project.finishedColumnId;
  const cols = project?.columns || [];
  const byId = cols.find((column: any) => column.id === 'done');
  if (byId) return byId.id;
  const byTitle = cols.find(
    (column: any) => String(column.title || '').toLowerCase().trim() === 'done'
  );
  return byTitle?.id || 'done';
};

export const percentComplete = (completed: number, total: number): number => {
  if (!total || total <= 0) return 0;
  return Math.round((completed / total) * 100);
};

export const completionStatsByProjectId = (
  projects: any[],
  taskRows: Array<{ project: any; status: string }>
): Record<string, { total: number; completed: number; percent: number }> => {
  const finishedColumnByPid: Record<string, string> = {};
  const counts: Record<string, { total: number; completed: number; percent: number }> = {};

  for (const project of projects) {
    const pid = project._id.toString();
    finishedColumnByPid[pid] = resolveFinishedColumnId(project);
    counts[pid] = { total: 0, completed: 0, percent: 0 };
  }

  for (const task of taskRows) {
    const pid = task.project?.toString?.() || String(task.project);
    if (!counts[pid]) continue;
    counts[pid].total += 1;
    if (task.status === finishedColumnByPid[pid]) {
      counts[pid].completed += 1;
    }
  }

  for (const pid of Object.keys(counts)) {
    counts[pid].percent = percentComplete(counts[pid].completed, counts[pid].total);
  }

  return counts;
};
