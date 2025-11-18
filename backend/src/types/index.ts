export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  AGENT = 'AGENT',
  CLIENT_ADMIN = 'CLIENT_ADMIN',
  END_USER = 'END_USER'
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED'
}

export enum TicketStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL', // Čeka odobrenje CLIENT_ADMIN-a
  REJECTED = 'REJECTED', // Odbijen od strane CLIENT_ADMIN-a
  NEW = 'NEW', // Odobren, čeka dodelu
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  PENDING = 'PENDING',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
  CANCELLED = 'CANCELLED'
}

// TicketPriority enum removed - priority is not used anymore

export enum TicketCategory {
  TECHNICAL_SUPPORT = 'TECHNICAL_SUPPORT',
  BILLING = 'BILLING',
  FEATURE_REQUEST = 'FEATURE_REQUEST',
  BUG_REPORT = 'BUG_REPORT',
  GENERAL_INQUIRY = 'GENERAL_INQUIRY',
  INSTALLATION = 'INSTALLATION',
  CONFIGURATION = 'CONFIGURATION',
  OTHER = 'OTHER'
}

export enum SLAPriority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL'
} 