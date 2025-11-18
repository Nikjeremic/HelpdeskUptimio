import TicketActivity, { ActivityType } from '../models/TicketActivity';
import mongoose from 'mongoose';

interface LogActivityParams {
  ticketId: any;
  activityType: ActivityType;
  performedBy: any;
  details?: {
    oldStatus?: string;
    newStatus?: string;
    assignedTo?: any;
    message?: string;
    note?: string;
    wasEscalated?: boolean;
  };
}

export const logActivity = async (params: LogActivityParams): Promise<void> => {
  try {
    await TicketActivity.create({
      ticket: params.ticketId,
      activityType: params.activityType,
      performedBy: params.performedBy,
      details: params.details
    });
  } catch (error) {
    console.error('Error logging ticket activity:', error);
    // Ne bacaj grešku - activity log ne sme da pokvari glavni flow
  }
};

export const getTicketActivities = async (ticketId: string) => {
  try {
    const activities = await TicketActivity.find({ ticket: ticketId })
      .populate('performedBy', 'firstName lastName email avatar')
      .populate('details.assignedTo', 'firstName lastName email')
      .sort({ createdAt: 1 }); // Sortiranje od najstarijeg ka najnovijem
    
    return activities;
  } catch (error) {
    console.error('Error fetching ticket activities:', error);
    return [];
  }
};

