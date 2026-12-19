import { TaskStatus } from '@prisma/client';
import { prisma } from '../lib/clients';
import { getIO } from '../lib/socket';
import { indiaDayRange, indiaDate, startOfIndiaDay } from '../utils/india-time';

interface NotificationPayload {
  userId: string;
  type: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
}

export async function createNotification(payload: NotificationPayload) {
  const notification = await prisma.notification.create({
    data: payload
  });

  // Send real-time notification via socket
  try {
    const io = getIO();
    io.to(`user_${payload.userId}`).emit('notification', {
      id: notification.id,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      isRead: false,
      entityType: payload.entityType,
      entityId: payload.entityId,
      createdAt: notification.createdAt,
    });
  } catch (error) {
    console.error('Error sending socket notification:', error);
  }

  return notification;
}

/** Sends a reminder for a follow-up once: on its day, or on the first run after it if that was missed. */
async function notifyOncePerFollowUp(payload: NotificationPayload, dueAt: Date) {
  const existing = await prisma.notification.findFirst({
    where: {
      userId: payload.userId,
      type: payload.type,
      entityType: payload.entityType ?? null,
      entityId: payload.entityId ?? null,
      createdAt: { gte: startOfIndiaDay(dueAt) },
    },
    select: { id: true },
  });
  if (existing) return null;
  return createNotification(payload);
}

/** Sends a reminder at most once per calendar day per user + type + entity. */
export async function notifyOncePerDay(payload: NotificationPayload) {
  const startOfToday = startOfIndiaDay();

  if (prisma.notification.findFirst) {
    const existing = await prisma.notification.findFirst({
      where: {
        userId: payload.userId,
        type: payload.type,
        entityType: payload.entityType ?? null,
        entityId: payload.entityId ?? null,
        createdAt: { gte: startOfToday },
      },
      select: { id: true },
    });
    if (existing) return null;
  }

  return createNotification(payload);
}

async function getDealerHeads(dealerId: string | null) {
  const heads = await prisma.user.findMany({
    where: {
      role: 'PROJECT_HEAD',
      isActive: true,
      dealerId,
    },
    select: { id: true },
  });
  if (heads.length > 0 || !dealerId) return heads;

  return prisma.user.findMany({
    where: {
      role: 'DEALER_ADMIN',
      isActive: true,
      dealerId,
    },
    select: { id: true },
  });
}

export async function notifyTaskDueSoon() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(23, 59, 59, 999);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Tasks due today or tomorrow
  const dueTasks = await prisma.task.findMany({
    where: {
      status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
      dueDate: {
        gte: today,
        lte: tomorrow
      }
    },
    include: {
      assignee: true,
      creator: true
    }
  });

  for (const task of dueTasks) {
    if (!task.assignedTo) continue;

    const dueDate = new Date(task.dueDate!);
    const isToday = dueDate.toDateString() === today.toDateString();

    const message = isToday
      ? `Task "${task.title}" is due today!`
      : `Task "${task.title}" is due tomorrow.`;

    await notifyOncePerDay({
      userId: task.assignedTo,
      type: 'TASK_DUE_SOON',
      title: 'Task Due Soon',
      message,
      entityType: 'TASK',
      entityId: task.id
    });
  }
}

export async function notifyTaskOverdue() {
  const now = new Date();

  const overdueTasks = await prisma.task.findMany({
    where: {
      status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
      dueDate: { lt: startOfIndiaDay(now) }
    },
    include: {
      assignee: { select: { id: true, name: true, dealerId: true } },
      creator: { select: { id: true, dealerId: true } }
    }
  });

  for (const task of overdueTasks) {
    // Notify assignee once per day
    if (task.assignedTo) {
      await notifyOncePerDay({
        userId: task.assignedTo,
        type: 'TASK_OVERDUE',
        title: 'Task Overdue',
        message: `Task "${task.title}" is overdue!`,
        entityType: 'TASK',
        entityId: task.id
      });
    }

    // Notify project heads of the task's own dealer only once per day
    const targetDealerId = task.assignee?.dealerId ?? task.creator?.dealerId ?? null;
    const projectHeads = await getDealerHeads(targetDealerId);

    for (const head of projectHeads) {
      await notifyOncePerDay({
        userId: head.id,
        type: 'TASK_OVERDUE_ALERT',
        title: 'Team Task Overdue',
        message: `${task.assignee?.name || 'A team member'} has an overdue task: "${task.title}"`,
        entityType: 'TASK',
        entityId: task.id
      });
    }
  }
}

export async function notifyLeadFollowUpsDue() {
  const endOfToday = indiaDayRange(indiaDate()).end;

  // 1. Raw leads due for follow-up
  const dueRawLeads = await prisma.rawLead.findMany({
    where: {
      status: { notIn: ['CONVERTED', 'NOT_INTERESTED', 'WRONG_NUMBER'] },
      followUpAt: { lte: endOfToday },
    },
    select: { id: true, name: true, phone: true, assignedTo: true, followUpAt: true },
  });

  for (const rl of dueRawLeads) {
    // Nobody assigned: the person who booked the follow-up on the last call
    const owner = rl.assignedTo ?? (await prisma.callLog.findFirst({
      where: { entityType: 'RAW_LEAD', entityId: rl.id, followUpAt: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { calledBy: true },
    }))?.calledBy;
    if (!owner || !rl.followUpAt) continue;
    await notifyOncePerFollowUp({
      userId: owner,
      type: 'FOLLOW_UP_REMINDER',
      title: 'Follow-Up Due',
      message: `Follow-up due for raw lead ${rl.name} (${rl.phone}).`,
      entityType: 'RAW_LEAD',
      entityId: rl.id,
    }, rl.followUpAt);
  }

  // 2. Qualified leads with scheduled follow-up dates
  const followUpEvents = await prisma.timelineEvent.findMany({
    where: {
      eventType: 'FOLLOW_UP_SCHEDULED',
      leadId: { not: null },
      lead: { status: { notIn: ['WON', 'LOST'] } },
    },
    orderBy: { createdAt: 'desc' },
    distinct: ['leadId'],
    select: {
      leadId: true,
      metadata: true,
      lead: { select: { id: true, name: true, phone: true, assignedSalesperson: true } },
    },
  });

  for (const evt of followUpEvents) {
    const rawAt = (evt.metadata as any)?.followUpAt;
    if (!rawAt || !evt.lead?.assignedSalesperson) continue;
    const dueAt = new Date(rawAt);
    if (Number.isNaN(dueAt.getTime()) || dueAt > endOfToday) continue;

    await notifyOncePerFollowUp({
      userId: evt.lead.assignedSalesperson,
      type: 'FOLLOW_UP_REMINDER',
      title: 'Lead Follow-Up Due',
      message: `Follow-up due for lead ${evt.lead.name} (${evt.lead.phone}).`,
      entityType: 'LEAD',
      entityId: evt.lead.id,
    }, dueAt);
  }
}

export async function notifyLowStock() {
  const lowStockItems = await prisma.stockItem.findMany({
    where: {
      quantity: {
        lte: prisma.stockItem.fields.lowStockThreshold
      }
    }
  });

  if (lowStockItems.length === 0) return;

  const byDealer = new Map<string, typeof lowStockItems>();
  for (const item of lowStockItems) {
    const key = item.dealerId ?? '__COMPANY__';
    const list = byDealer.get(key) || [];
    list.push(item);
    byDealer.set(key, list);
  }

  for (const [key, items] of byDealer.entries()) {
    const dealerId = key === '__COMPANY__' ? null : key;

    const warehouseStaff = await prisma.user.findMany({
      where: { role: 'WAREHOUSE', isActive: true, dealerId },
      select: { id: true },
    });

    for (const staff of warehouseStaff) {
      for (const item of items) {
        await notifyOncePerDay({
          userId: staff.id,
          type: 'LOW_STOCK',
          title: 'Low Stock Alert',
          message: `Stock item "${item.name}" (SKU: ${item.sku}) is running low. Current quantity: ${item.quantity} ${item.unit}`,
          entityType: 'STOCK_ITEM',
          entityId: item.id
        });
      }
    }

    const admins = await prisma.user.findMany({
      where: {
        role: dealerId ? { in: ['ADMIN', 'DEALER_ADMIN'] } : 'ADMIN',
        isActive: true,
        dealerId,
      },
      select: { id: true },
    });

    for (const admin of admins) {
      await notifyOncePerDay({
        userId: admin.id,
        type: 'LOW_STOCK_SUMMARY',
        title: 'Low Stock Summary',
        message: `${items.length} item(s) are running low on stock.`,
        entityType: 'STOCK',
        entityId: dealerId ?? 'summary'
      });
    }
  }
}

export async function notifyTaskAssignment(taskId: string, assigneeId: string, assignerName: string) {
  const task = await prisma.task.findUnique({
    where: { id: taskId }
  });

  if (!task) return;

  await createNotification({
    userId: assigneeId,
    type: 'TASK_ASSIGNED',
    title: 'New Task Assigned',
    message: `${assignerName} assigned you a task: "${task.title}"`,
    entityType: 'TASK',
    entityId: taskId
  });
}

export async function notifyTaskStatusChange(taskId: string, newStatus: TaskStatus, changedBy: string) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
      creator: { select: { id: true, dealerId: true } },
      assignee: { select: { id: true, name: true, dealerId: true } }
    }
  });

  if (!task) return;

  // Notify creator if they're not the one who changed it
  if (task.createdBy !== changedBy) {
    await createNotification({
      userId: task.createdBy,
      type: 'TASK_STATUS_CHANGED',
      title: 'Task Status Updated',
      message: `Task "${task.title}" status changed to ${newStatus}`,
      entityType: 'TASK',
      entityId: taskId
    });
  }

  // If completed, notify project heads of the task's own dealer only
  if (newStatus === TaskStatus.COMPLETED) {
    const targetDealerId = task.assignee?.dealerId ?? task.creator?.dealerId ?? null;
    const projectHeads = await getDealerHeads(targetDealerId);

    for (const head of projectHeads) {
      await createNotification({
        userId: head.id,
        type: 'TASK_COMPLETED',
        title: 'Task Completed',
        message: `${task.assignee?.name || 'A team member'} completed task: "${task.title}"`,
        entityType: 'TASK',
        entityId: taskId
      });
    }
  }
}
