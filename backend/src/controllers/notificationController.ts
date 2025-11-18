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
    res.status(500).json({ message: 'Greška pri preuzimanju notifikacija', error: error.message });
  }
};

// Mark notification as read
export const markAsRead = async (req: any, res: Response) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({ message: 'Notifikacija nije pronađena' });
    }

    // Proveri da li notifikacija pripada korisniku
    if (String(notification.recipient) !== String(req.user.id)) {
      return res.status(403).json({ message: 'Nemate pristup ovoj notifikaciji' });
    }

    notification.isRead = true;
    await notification.save();

    res.status(200).json({
      success: true,
      data: notification
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri označavanju notifikacije', error: error.message });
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
      message: 'Sve notifikacije su označene kao pročitane'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri označavanju notifikacija', error: error.message });
  }
};

// Delete notification
export const deleteNotification = async (req: any, res: Response) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({ message: 'Notifikacija nije pronađena' });
    }

    // Proveri da li notifikacija pripada korisniku
    if (String(notification.recipient) !== String(req.user.id)) {
      return res.status(403).json({ message: 'Nemate pristup ovoj notifikaciji' });
    }

    await Notification.findByIdAndDelete(req.params.id);

    res.status(200).json({
      success: true,
      message: 'Notifikacija je obrisana'
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Greška pri brisanju notifikacije', error: error.message });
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
    res.status(500).json({ message: 'Greška pri preuzimanju broja notifikacija', error: error.message });
  }
};




