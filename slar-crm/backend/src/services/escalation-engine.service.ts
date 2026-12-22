import { TaskStatus, EscalationStatus } from '@prisma/client';
import { JwtPayload } from '@slar-crm/shared';
import { prisma } from '../lib/clients';
import { startOfIndiaDay } from '../utils/india-time';
import { getIO } from '../lib/socket';
import { sendNotification } from './notification.service';
import { HttpError, escalationScope } from '../utils/access';
import { getSlaSettings } from './settings.service';

export interface EscalationEvent {
  taskId: string;
  assigneeId: string;
  supervisorId: string;
  daysPastDue: number;
  escalationLevel: number;
  reason: string;
}

export interface EscalationRule {
  daysOverdueThreshold: number;
  escalationLevel: number;
  notifyChannels: Array<'IN_APP' | 'EMAIL' | 'WHATSAPP'>;
  deduplicationWindowHours: number;
}

const DEFAULT_RULES: EscalationRule[] = [
  {
    daysOverdueThreshold: 2,
    escalationLevel: 1,
    notifyChannels: ['IN_APP'],
    deduplicationWindowHours: 24,
  },
  {
    // The "4-day" escalation in Settings
    daysOverdueThreshold: 4,
    escalationLevel: 2,
    notifyChannels: ['IN_APP', 'EMAIL'],
    deduplicationWindowHours: 24,
  },
];

const RULES_KEY = 'ESCALATION_RULES';

/** Checks rules before they are used: a broken one would stop or flood every escalation. */
function parseRules(input: unknown): EscalationRule[] {
  const fail = (message: string): never => { throw new HttpError(400, 'VALIDATION_ERROR', message); };
  if (!Array.isArray(input) || !input.length) return fail('Give at least one escalation rule');
  const rules = input.map((r: any): EscalationRule => {
    const { daysOverdueThreshold, escalationLevel, notifyChannels, deduplicationWindowHours } = r ?? {};
    if (!Number.isInteger(daysOverdueThreshold) || daysOverdueThreshold < 1 || daysOverdueThreshold > 365) fail('daysOverdueThreshold must be 1 to 365 days');
    // Level 1 and 2 belong to the two switches in Settings
    if (escalationLevel !== 1 && escalationLevel !== 2) fail('escalationLevel must be 1 or 2');
    if (!Number.isInteger(deduplicationWindowHours) || deduplicationWindowHours < 1 || deduplicationWindowHours > 720) fail('deduplicationWindowHours must be 1 to 720 hours');
    if (!Array.isArray(notifyChannels) || !notifyChannels.length || notifyChannels.some((c) => !['IN_APP', 'EMAIL', 'WHATSAPP'].includes(c))) {
      fail('notifyChannels must be IN_APP, EMAIL or WHATSAPP');
    }
    return { daysOverdueThreshold, escalationLevel, notifyChannels, deduplicationWindowHours };
  });
  if (new Set(rules.map((r) => r.escalationLevel)).size !== rules.length) fail('Give one rule for each level');
  return rules;
}

export class EscalationEngineService {
  /**
   * Main entry point: check all overdue tasks and escalate as needed
   */
  async checkOverdueTasks(actor?: JwtPayload): Promise<EscalationEvent[]> {
    const now = new Date();
    const escalations: EscalationEvent[] = [];

    // The two switches in Settings turn the 2-day (level 1) and 4-day (level 2) escalations off
    const sla = await getSlaSettings();
    const enabledLevels = new Set([
      ...(sla.escalation2DayEnabled ? [1] : []),
      ...(sla.escalation4DayEnabled ? [2] : []),
    ]);
    if (!enabledLevels.size) return escalations;

    const rules = await this.getRules();

    // Find all overdue tasks (past due date, not completed/cancelled), scoped to actor's dealer if applicable
    const overdueTasks = await prisma.task.findMany({
      where: {
        status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
        dueDate: { lt: startOfIndiaDay(now) },
        assignedTo: { not: null },
        ...(actor?.dealerId ? { assignee: { dealerId: actor.dealerId } } : {}),
      },
      include: {
        assignee: {
          select: { id: true, name: true, email: true, phone: true, dealerId: true },
        },
      },
    });

    for (const task of overdueTasks) {
      if (!task.assignedTo || !task.assignee) continue;

      const daysPastDue = Math.floor(
        (now.getTime() - task.dueDate!.getTime()) / (1000 * 60 * 60 * 24)
      );

      // Find applicable rule
      const applicableRule = this.getApplicableRule(rules, daysPastDue, enabledLevels);
      if (!applicableRule) continue;

      // Check deduplication: skip if already escalated within window
      const hasRecentEscalation = await this.hasRecentEscalation(
        task.id,
        task.dueDate!,
        applicableRule
      );
      if (hasRecentEscalation) continue;

      // Get supervisor
      const supervisor = await this.getSupervisor(task.assignedTo);
      if (!supervisor) continue;

      // Create escalation event
      const escalation: EscalationEvent = {
        taskId: task.id,
        assigneeId: task.assignedTo,
        supervisorId: supervisor.id,
        daysPastDue,
        escalationLevel: applicableRule.escalationLevel,
        reason: 'OVERDUE_TASK',
      };

      // Log escalation
      await this.logEscalation(escalation);

      // Send notifications
      await this.sendEscalationNotifications(escalation, task, supervisor, applicableRule);

      // Broadcast via WebSocket
      this.broadcastEscalationEvent(escalation);

      escalations.push(escalation);
    }

    return escalations;
  }

  /**
   * Get the applicable escalation rule for a given days-past-due value
   */
  private getApplicableRule(rules: EscalationRule[], daysPastDue: number, enabledLevels: Set<number>): EscalationRule | null {
    // Find the highest-level rule that applies and is switched on
    const applicable = rules
      .filter(r => daysPastDue >= r.daysOverdueThreshold && enabledLevels.has(r.escalationLevel))
      .sort((a, b) => b.escalationLevel - a.escalationLevel);

    return applicable[0] || null;
  }

  /**
   * Check if a task has been escalated recently (within deduplication window), or if somebody already
   * resolved an escalation of this level. A resolved one comes back only at a higher level, or when
   * the task gets a new due date and misses that one too.
   */
  private async hasRecentEscalation(taskId: string, dueDate: Date, rule: EscalationRule): Promise<boolean> {
    const windowStart = new Date();
    windowStart.setHours(windowStart.getHours() - rule.deduplicationWindowHours);

    const recent = await prisma.escalationLog.findFirst({
      where: {
        taskId,
        OR: [
          { status: { not: EscalationStatus.RESOLVED }, triggeredAt: { gte: windowStart } },
          { status: EscalationStatus.RESOLVED, triggeredAt: { gte: dueDate }, escalationLevel: { gte: rule.escalationLevel } },
        ],
      },
    });

    return !!recent;
  }

  /**
   * Get the direct supervisor for a user
   */
  private async getSupervisor(userId: string): Promise<{ id: string; name: string; email: string; phone: string | null } | null> {
    const [hierarchy, assignee] = await Promise.all([
      prisma.teamHierarchy.findUnique({ where: { userId } }),
      prisma.user.findUnique({ where: { id: userId }, select: { dealerId: true } }),
    ]);

    if (!hierarchy?.supervisorId) {
      const dealerScope = assignee?.dealerId ?? null;
      // Fall back to PROJECT_HEAD in the same dealer (or main company if assignee has no dealer)
      const projectHead = await prisma.user.findFirst({
        where: { role: 'PROJECT_HEAD', isActive: true, dealerId: dealerScope },
        select: { id: true, name: true, email: true, phone: true },
      });
      if (projectHead) return projectHead;

      if (dealerScope) {
        return prisma.user.findFirst({
          where: { role: 'DEALER_ADMIN', isActive: true, dealerId: dealerScope },
          select: { id: true, name: true, email: true, phone: true },
        });
      }
      return null;
    }

    return prisma.user.findUnique({
      where: { id: hierarchy.supervisorId },
      select: { id: true, name: true, email: true, phone: true },
    });
  }

  /**
   * Log escalation event to database
   */
  private async logEscalation(escalation: EscalationEvent): Promise<void> {
    await prisma.escalationLog.create({
      data: {
        taskId: escalation.taskId,
        fromUserId: escalation.assigneeId,
        toUserId: escalation.supervisorId,
        escalationLevel: escalation.escalationLevel,
        reason: escalation.reason,
        triggeredAt: new Date(),
        status: EscalationStatus.PENDING,
      },
    });
  }

  /**
   * Send escalation notifications via configured channels
   */
  private async sendEscalationNotifications(
    escalation: EscalationEvent,
    task: any,
    supervisor: { id: string; name: string; email: string; phone: string | null },
    rule: EscalationRule
  ): Promise<void> {
    const assignee = await prisma.user.findUnique({
      where: { id: escalation.assigneeId },
      select: { name: true },
    });

    const title = `Task Escalation - Level ${escalation.escalationLevel}`;
    const message = `Task "${task.title}" assigned to ${assignee?.name || 'a team member'} is ${escalation.daysPastDue} days overdue.`;

    // Notify supervisor
    await sendNotification({
      userId: escalation.supervisorId,
      type: 'SYSTEM_ALERT' as any,
      title,
      message,
      entityType: 'TASK',
      entityId: escalation.taskId,
      channels: rule.notifyChannels,
      emailData: rule.notifyChannels.includes('EMAIL') ? {
        to: supervisor.email,
        subject: title,
        html: `<p>${message}</p><p>Please review and take action.</p>`,
      } : undefined,
    });

    // Also notify the assignee
    await sendNotification({
      userId: escalation.assigneeId,
      type: 'SYSTEM_ALERT' as any,
      title: 'Your Task Has Been Escalated',
      message: `Task "${task.title}" has been escalated to your supervisor due to being ${escalation.daysPastDue} days overdue.`,
      entityType: 'TASK',
      entityId: escalation.taskId,
      channels: ['IN_APP'],
    });
  }

  /**
   * Broadcast escalation event via WebSocket
   */
  private broadcastEscalationEvent(escalation: EscalationEvent): void {
    try {
      const io = getIO();
      io.to(`user_${escalation.supervisorId}`).emit('escalation_triggered', {
        type: 'ESCALATION_EVENT',
        escalation,
        timestamp: new Date().toISOString(),
      });
    } catch {
      // Socket not initialized — non-fatal
    }
  }

  /**
   * Manually escalate a specific task
   */
  async escalateTask(taskId: string, reason: string = 'MANUAL_ESCALATION', actor?: JwtPayload): Promise<void> {
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: { assignee: { select: { id: true, name: true, email: true, phone: true, dealerId: true } } },
    });

    if (!task || !task.assignedTo) {
      throw new HttpError(404, 'NOT_FOUND', 'Task not found or not assigned');
    }

    if (actor?.dealerId && task.assignee?.dealerId !== actor.dealerId) {
      throw new HttpError(403, 'FORBIDDEN', 'You cannot escalate tasks belonging to another dealer');
    }

    const supervisor = await this.getSupervisor(task.assignedTo);
    if (!supervisor) {
      throw new HttpError(400, 'NO_SUPERVISOR', 'No supervisor found for task assignee');
    }

    const daysPastDue = task.dueDate
      ? Math.max(0, Math.floor((new Date().getTime() - task.dueDate.getTime()) / (1000 * 60 * 60 * 24)))
      : 0;

    const escalation: EscalationEvent = {
      taskId,
      assigneeId: task.assignedTo,
      supervisorId: supervisor.id,
      daysPastDue,
      escalationLevel: 1,
      reason,
    };

    await this.logEscalation(escalation);
    await this.sendEscalationNotifications(escalation, task, supervisor, DEFAULT_RULES[0]);
    this.broadcastEscalationEvent(escalation);
  }

  /**
   * Acknowledge an escalation
   */
  async acknowledgeEscalation(escalationId: string, user: JwtPayload): Promise<void> {
    await this.updateForUser(escalationId, user, { status: EscalationStatus.ACKNOWLEDGED });
  }

  /**
   * Resolve an escalation
   */
  async resolveEscalation(escalationId: string, user: JwtPayload): Promise<void> {
    await this.updateForUser(escalationId, user, {
      status: EscalationStatus.RESOLVED,
      resolvedAt: new Date(),
    });
  }

  /**
   * Change an escalation the user may see. Any other one is "not found", so its id reveals nothing.
   */
  private async updateForUser(id: string, user: JwtPayload, data: { status: EscalationStatus; resolvedAt?: Date }) {
    const { count } = await prisma.escalationLog.updateMany({ where: { id, ...escalationScope(user) }, data });
    if (!count) throw new HttpError(404, 'NOT_FOUND', 'Escalation not found');
  }

  /**
   * Get the escalation logs the user may see, with filters
   */
  async getEscalationLogs(user: JwtPayload, filters: {
    status?: EscalationStatus;
    userId?: string;
    taskId?: string;
    limit?: number;
    offset?: number;
  }) {
    const where: any = escalationScope(user);
    if (filters.status) where.status = filters.status;
    if (filters.taskId) where.taskId = filters.taskId;
    if (filters.userId) {
      where.OR = [
        { fromUserId: filters.userId },
        { toUserId: filters.userId },
      ];
    }

    const [logs, total] = await Promise.all([
      prisma.escalationLog.findMany({
        where,
        include: {
          task: { select: { id: true, title: true, dueDate: true, status: true } },
          assignee: { select: { id: true, name: true, role: true } },
          notifier: { select: { id: true, name: true, role: true } },
        },
        orderBy: { triggeredAt: 'desc' },
        take: filters.limit || 50,
        skip: filters.offset || 0,
      }),
      prisma.escalationLog.count({ where }),
    ]);

    return { logs, total };
  }

  /**
   * Save the escalation rules, so they still apply after a restart
   */
  async updateRules(input: unknown, updatedBy?: string): Promise<EscalationRule[]> {
    const rules = parseRules(input);
    const value = JSON.stringify(rules);
    await prisma.systemSetting.upsert({
      where: { key: RULES_KEY },
      update: { value, updatedBy },
      create: { key: RULES_KEY, value, updatedBy },
    });
    return rules;
  }

  /**
   * Get current escalation rules
   */
  async getRules(): Promise<EscalationRule[]> {
    const saved = await prisma.systemSetting.findUnique({ where: { key: RULES_KEY } });
    if (!saved) return DEFAULT_RULES;
    try {
      return parseRules(JSON.parse(saved.value));
    } catch {
      return DEFAULT_RULES;
    }
  }
}

export const escalationEngineService = new EscalationEngineService();
