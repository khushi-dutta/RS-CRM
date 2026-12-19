import { Server as SocketIOServer, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import jwt from 'jsonwebtoken';
import { JwtPayload } from '@slar-crm/shared';
import { isAllowedOrigin } from '../utils/cors';
import { getUserSecurityState } from '../services/user-security.service';
import { prisma } from './clients';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET environment variable is not set. Application cannot start.');
}

interface ConnectedSocketUser {
  id: string;
  role: string;
  dealerId: string | null;
}

export interface EntityUpdateTarget {
  dealerId?: string | null;
  assignedSalesperson?: string | null;
  assignedCallingStaff?: string | null;
  assignedDocumentation?: string | null;
  assignedInstallation?: string | null;
  assignedAccountant?: string | null;
}

let io: SocketIOServer;
const connectedUsers = new Map<string, { role: string; dealerId: string | null; count: number }>();

function extractToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.startsWith('Bearer ') ? authToken.slice(7).trim() : authToken.trim();
  }
  const authHeader = socket.handshake.headers?.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export const initSocket = (server: HttpServer) => {
  io = new SocketIOServer(server, {
    cors: {
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      methods: ['GET', 'POST'],
      credentials: true
    }
  });

  io.use(async (socket, next) => {
    try {
      const token = extractToken(socket);
      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = jwt.verify(token, JWT_SECRET) as JwtPayload;
      const security = await getUserSecurityState(decoded.id);
      if (security.isDeactivated || (decoded.tokenVersion ?? 0) !== security.tokenVersion) {
        return next(new Error('Session invalidated'));
      }

      const user = await prisma.user.findUnique({
        where: { id: decoded.id },
        select: { id: true, isActive: true, role: true, dealerId: true },
      });

      if (!user || !user.isActive) {
        return next(new Error('User inactive'));
      }

      socket.data.user = {
        id: user.id,
        role: user.role,
        dealerId: user.dealerId,
      } satisfies ConnectedSocketUser;

      next();
    } catch {
      next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as ConnectedSocketUser;
    // Join people only to their own room
    socket.join(`user_${user.id}`);

    const existing = connectedUsers.get(user.id);
    connectedUsers.set(user.id, {
      role: user.role,
      dealerId: user.dealerId,
      count: (existing?.count ?? 0) + 1,
    });

    // Only allow joining one's own room if an older client emits this event
    socket.on('join_user_room', (requestedUserId: string) => {
      if (requestedUserId === user.id) {
        socket.join(`user_${user.id}`);
      }
    });

    socket.on('disconnect', () => {
      const current = connectedUsers.get(user.id);
      if (!current || current.count <= 1) {
        connectedUsers.delete(user.id);
      } else {
        connectedUsers.set(user.id, { ...current, count: current.count - 1 });
      }
    });
  });

  return io;
};

export const getIO = () => {
  if (!io) throw new Error('Socket.io not initialized!');
  return io;
};

/** Tells each person's open screens that their notifications changed, so the bell reloads. */
export const emitNotificationsChanged = (rows: { userId: string; title: string; message: string }[], toast: boolean) => {
  if (!io) return;
  const byUser = new Map<string, { title: string; message: string }[]>();
  for (const row of rows) {
    if (!row.userId) continue;
    byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), { title: row.title, message: row.message }]);
  }
  for (const [userId, items] of byUser) {
    io.to(`user_${userId}`).emit('notifications_changed', { items: toast ? items : [] });
  }
};

export const broadcastEntityUpdate = (
  entityType: string,
  entityId: string,
  target?: EntityUpdateTarget
) => {
  if (!io || !target) return;

  const recipientIds = new Set<string>();
  const assigned = [
    target.assignedSalesperson,
    target.assignedCallingStaff,
    target.assignedDocumentation,
    target.assignedInstallation,
    target.assignedAccountant,
  ];
  for (const id of assigned) {
    if (id) recipientIds.add(id);
  }

  for (const [uid, info] of connectedUsers.entries()) {
    const isCompanyOversight = !info.dealerId && (info.role === 'ADMIN' || info.role === 'PROJECT_HEAD');
    const isDealerOversight =
      !!target.dealerId &&
      info.dealerId === target.dealerId &&
      (info.role === 'DEALER_ADMIN' || info.role === 'DEALER_STAFF' || info.role === 'PROJECT_HEAD');

    if (isCompanyOversight || isDealerOversight) {
      recipientIds.add(uid);
    }
  }

  for (const uid of recipientIds) {
    io.to(`user_${uid}`).emit('entity_updated', { entityType, entityId });
  }
};
