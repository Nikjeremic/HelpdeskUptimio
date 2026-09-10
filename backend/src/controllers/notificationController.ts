import { Response } from 'express';
import Notification from '../models/Notification';

// Get notifications for current user
export const getNotifications = async (req: any, res: Response) => {
  try {
    const { limit = 50, unreadOnly = false } = req.query;
    
    const filter: any = { recipient: req.user.id };
    if (unreadOnly === 'true') {
      filter.isRead = false;
    }

    const notifications = await Notification.find(filter)
      .populate('relatedTicket', 'ticketNumber title')
      .populate('relatedUser', 'firstName lastName')
      .populate('relatedProject', 'name')
      .populate('relatedTask', 'title')
      .populate('relatedDeal', 'name')
      .populate('relatedInvoice', 'invoiceNumberStr')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit));

    const unreadCount = await Notification.countDocuments({
      recipient: req.user.id,
      isRead: false
    });

    res.status(200).json({
      success: true,
      data: notifications,
      unreadCount
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching notifications', error: error.message });
  }
};

// Mark notification as read
export const markAsRead = async (req: any, res: Response) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    // Proveri da li notifikacija pripada korisniku
    if (String(notification.recipient) !== String(req.user.id)) {
      return res.status(403).json({ message: 'You do not have access to this notification' });
    }

    notification.isRead = true;
    await notification.save();

    res.status(200).json({
      success: true,
      data: notification
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error marking notification', error: error.message });
  }
};

// Mark all notifications as read
export const markAllAsRead = async (req: any, res: Response) => {
  try {
    await Notification.updateMany(
      { recipient: req.user.id, isRead: false },
      { isRead: true }
    );

    res.status(200).json({
      success: true,
      message: 'All notifications marked as read'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error marking notifications', error: error.message });
  }
};

// Delete notification
export const deleteNotification = async (req: any, res: Response) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    // Proveri da li notifikacija pripada korisniku
    if (String(notification.recipient) !== String(req.user.id)) {
      return res.status(403).json({ message: 'You do not have access to this notification' });
    }

    await Notification.findByIdAndDelete(req.params.id);

    res.status(200).json({
      success: true,
      message: 'Notification deleted'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error deleting notification', error: error.message });
  }
};

// Get unread count
export const getUnreadCount = async (req: any, res: Response) => {
  try {
    const count = await Notification.countDocuments({
      recipient: req.user.id,
      isRead: false
    });

    res.status(200).json({
      success: true,
      count
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Error fetching notification count', error: error.message });
  }
};




