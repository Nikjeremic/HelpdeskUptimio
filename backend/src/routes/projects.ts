import express from 'express';
import { protect, authorize } from '../middleware/auth';
import { UserRole } from '../types';
import {
  addProjectColumn,
  addProjectMember,
  archiveProject,
  acknowledgeProjectActivity,
  createProject,
  deleteProject,
  deleteProjectColumn,
  getProject,
  getProjectActivity,
  listProjects,
  listProjectUsers,
  listUnlockedCompanies,
  listEligibleCompanyUsers,
  startProjectsDemo,
  hideProjectsModule,
  removeProjectMember,
  reorderProjectColumns,
  setFinishedColumn,
  updateProject,
  updateProjectDates
} from '../controllers/projectController';
import {
  addCommentAttachment,
  addTaskAttachment,
  addTaskComment,
  bindProjectCompanyForUpload,
  createProjectTask,
  deleteCommentAttachment,
  deleteTaskAttachment,
  deleteTaskComment,
  deleteProjectTask,
  downloadCommentAttachment,
  downloadTaskAttachment,
  getProjectTask,
  handleProjectUpload,
  listProjectTasks,
  markTaskSeenHandler,
  optionalProjectUpload,
  updateProjectTask,
  updateProjectTaskStatus,
  updateTaskComment
} from '../controllers/projectTaskController';

const router = express.Router();
const roles = [UserRole.SUPER_ADMIN, UserRole.CLIENT_ADMIN, UserRole.END_USER, UserRole.AGENT] as const;

router.use(protect);
router.use(authorize(...roles));

router.get('/companies', listUnlockedCompanies);
router.get('/users', listEligibleCompanyUsers);
router.post('/demo', startProjectsDemo);
router.post('/hide', hideProjectsModule);
router.get('/', listProjects);
router.post('/', createProject);
router.get('/:id', getProject);
router.put('/:id', updateProject);
router.patch('/:id/dates', updateProjectDates);
router.get('/:id/users', listProjectUsers);
router.post('/:id/members', addProjectMember);
router.delete('/:id/members/:userId', removeProjectMember);
router.patch('/:id/finished-column', setFinishedColumn);
router.post('/:id/columns', addProjectColumn);
router.patch('/:id/columns/reorder', reorderProjectColumns);
router.delete('/:id/columns/:columnId', deleteProjectColumn);
router.patch('/:id/archive', archiveProject);
router.delete('/:id', deleteProject);
router.get('/:id/activity', getProjectActivity);
router.put('/:id/acknowledge', acknowledgeProjectActivity);

router.get('/:id/tasks', listProjectTasks);
router.post('/:id/tasks', createProjectTask);

router.get('/tasks/:taskId', getProjectTask);
router.put('/tasks/:taskId', updateProjectTask);
router.patch('/tasks/:taskId/status', updateProjectTaskStatus);
router.delete('/tasks/:taskId', deleteProjectTask);
router.put('/tasks/:taskId/seen', markTaskSeenHandler);

router.post(
  '/tasks/:taskId/attachments',
  bindProjectCompanyForUpload,
  handleProjectUpload,
  addTaskAttachment
);
router.get('/tasks/:taskId/attachments/:attachmentId/file', downloadTaskAttachment);
router.delete('/tasks/:taskId/attachments/:attachmentId', deleteTaskAttachment);

router.post(
  '/tasks/:taskId/comments',
  bindProjectCompanyForUpload,
  optionalProjectUpload,
  addTaskComment
);
router.put('/tasks/:taskId/comments/:commentId', updateTaskComment);
router.delete('/tasks/:taskId/comments/:commentId', deleteTaskComment);
router.post(
  '/tasks/:taskId/comments/:commentId/attachments',
  bindProjectCompanyForUpload,
  handleProjectUpload,
  addCommentAttachment
);
router.get(
  '/tasks/:taskId/comments/:commentId/attachments/:attachmentId/file',
  downloadCommentAttachment
);
router.delete(
  '/tasks/:taskId/comments/:commentId/attachments/:attachmentId',
  deleteCommentAttachment
);

export default router;
