import Notification from '../models/Notification';

const TITLE_BY_TYPE: Record<string, string> = {
  APPROVAL_NEEDED: '🔔 New ticket pending approval',
  TICKET_CREATED: '🎫 New ticket created',
  TICKET_APPROVED: '✅ Ticket approved',
  TICKET_REJECTED: '❌ Ticket rejected',
  TICKET_ASSIGNED: '📌 Ticket assigned to you',
  TICKET_UPDATED: '🔄 Ticket updated',
  TICKET_RESOLVED: '✅ Ticket resolved',
  USER_CREATED: '👤 New user',
  USER_UPDATED: '👤 User updated',
  MESSAGE_RECEIVED: '💬 New message'
};

const MESSAGE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/je kreirao tiket:/g, 'created ticket:'],
  [/Vaš tiket "/g, 'Your ticket "'],
  [/je odobren i prosleđen tehničkoj podršci/g, 'was approved and sent to technical support'],
  [/CLIENT_ADMIN je odobrio tiket:/g, 'CLIENT_ADMIN approved ticket:'],
  [/je odbijen\. Razlog:/g, 'was rejected. Reason:'],
  [/vam je dodeljen/g, 'has been assigned to you'],
  [/je označen kao rešen/g, 'has been marked as resolved'],
  [/Vaš nalog je kreiran\. Možete se prijaviti sa svojim email-om\./g, 'Your account has been created. You can sign in with your email.'],
  [/Korisnik (.+) je dodat u kompaniju/g, 'User $1 was added to the company'],
  [/Novi tiket čeka odobrenje/g, 'New ticket pending approval'],
  [/Novi tiket kreiran/g, 'New ticket created'],
  [/Tiket odobren za rad/g, 'Ticket approved for work'],
  [/Tiket odobren/g, 'Ticket approved'],
  [/Tiket odbijen/g, 'Ticket rejected'],
  [/Tiket vam je dodeljen/g, 'Ticket assigned to you'],
  [/Tiket rešen/g, 'Ticket resolved'],
  [/Nova poruka/g, 'New message'],
  [/Dobrodošli!/g, 'Welcome!'],
  [/Novi korisnik/g, 'New user']
];

export const localizeNotificationText = (title: string, message: string, type?: string): { title: string; message: string } => {
  let nextTitle = TITLE_BY_TYPE[type || ''] || title;
  let nextMessage = message || '';

  MESSAGE_REPLACEMENTS.forEach(([pattern, replacement]) => {
    nextTitle = nextTitle.replace(pattern, replacement);
    nextMessage = nextMessage.replace(pattern, replacement);
  });

  if (type === 'USER_CREATED' && /account has been created|nalog je kreiran/i.test(nextMessage)) {
    nextTitle = '👋 Welcome!';
  }

  return { title: nextTitle, message: nextMessage };
};

export const migrateNotificationLanguage = async (): Promise<void> => {
  const notifications = await Notification.find({
    $or: [
      { title: /tiket|korisnik|Dobrodošli|Notifikac|odobren|odbijen|rešen|nalog/i },
      { message: /tiket|korisnik|odobren|odbijen|rešen|nalog|kreirao|dodeljen/i }
    ]
  });

  for (const notification of notifications) {
    const localized = localizeNotificationText(notification.title, notification.message, notification.type);
    if (localized.title !== notification.title || localized.message !== notification.message) {
      notification.title = localized.title;
      notification.message = localized.message;
      await notification.save();
    }
  }

  if (notifications.length > 0) {
    console.log(`🔔 Localized ${notifications.length} stored notifications`);
  }
};
