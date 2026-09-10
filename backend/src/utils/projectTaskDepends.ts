import ProjectTask from '../models/ProjectTask';
import { resolveFinishedColumnId } from './projectTaskCompletion';
import { idOf } from './ticketAccess';

export const dependsOnIds = (existingTaskDoc: any): string[] =>
  (existingTaskDoc.dependsOn || []).map((dep: any) => idOf(dep)).filter(Boolean);

export const assertStatusAllowedByDepends = async (
  existingTaskDoc: any,
  project: any,
  newStatus: any
): Promise<string | null> => {
  const current = existingTaskDoc.status != null ? String(existingTaskDoc.status) : '';
  const next = newStatus !== undefined && newStatus !== null ? String(newStatus) : current;
  if (next === current) return null;

  const ids = dependsOnIds(existingTaskDoc);
  if (ids.length === 0) return null;

  const finishedId = resolveFinishedColumnId(project);
  const deps = await ProjectTask.find({ _id: { $in: ids } }).select('status').lean();
  const byId = new Map(deps.map((task) => [task._id.toString(), task.status]));

  for (const id of ids) {
    const status = byId.get(id);
    if (status == null || String(status) !== String(finishedId)) {
      return 'Complete all dependent tasks before changing the status of this task';
    }
  }

  return null;
};
