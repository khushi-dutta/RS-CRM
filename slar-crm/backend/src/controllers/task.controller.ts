import { Response } from 'express';
import { TaskPriority, TaskStatus } from '@prisma/client';
import { prisma } from '../lib/clients';
import { 
  notifyTaskAssignment, 
  notifyTaskStatusChange 
} from '../services/notification-generator.service';
import { AuthenticatedRequest } from '../middlewares/auth';
import { startOfIndiaDay } from '../utils/india-time';

const isPastDay = (dueDate: any) => Boolean(dueDate) && new Date(dueDate) < startOfIndiaDay();

const ALLOWED_TASK_SORT_FIELDS = new Set(['createdAt', 'updatedAt', 'dueDate', 'priority', 'status', 'title']);

export const getTasks = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { 
      status, 
      priority, 
      assignedTo, 
      createdBy,
      search,
      startDate,
      endDate,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      page = '1',
      pageSize = '50'
    } = req.query;

    const and: any[] = [
      {
        OR: [
          { createdBy: userId },
          { assignedTo: userId }
        ]
      }
    ];

    if (status) {
      and.push({ status });
    }

    if (priority) {
      and.push({ priority });
    }

    if (assignedTo) {
      and.push({ assignedTo });
    }

    if (createdBy) {
      and.push({ createdBy });
    }

    if (search) {
      and.push({
        OR: [
          { title: { contains: String(search), mode: 'insensitive' } },
          { description: { contains: String(search), mode: 'insensitive' } }
        ]
      });
    }

    // Date range filter
    if (startDate || endDate) {
      const createdAt: any = {};
      if (startDate) {
        createdAt.gte = new Date(startDate as string);
      }
      if (endDate) {
        createdAt.lte = new Date(endDate as string);
      }
      and.push({ createdAt });
    }

    const where = { AND: and };
    const safeSortBy = ALLOWED_TASK_SORT_FIELDS.has(String(sortBy)) ? String(sortBy) : 'createdAt';
    const safeSortOrder = sortOrder === 'asc' ? 'asc' : 'desc';
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const take = Math.min(100, Math.max(1, parseInt(String(pageSize), 10) || 50));
    const skip = (pageNum - 1) * take;

    const [tasks, total] = await Promise.all([
      prisma.task.findMany({
        where,
        include: {
          creator: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true
            }
          },
          assignee: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true
            }
          }
        },
        orderBy: {
          [safeSortBy]: safeSortOrder
        },
        skip,
        take
      }),
      prisma.task.count({ where })
    ]);

    res.json({
      tasks,
      pagination: {
        total,
        page: pageNum,
        pageSize: take,
        totalPages: Math.ceil(total / take)
      }
    });
  } catch (error) {
    console.error('Error fetching tasks:', error);
    res.status(500).json({ error: 'Failed to fetch tasks' });
  }
};

export const getTaskById = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user?.id;

    const task = await prisma.task.findUnique({
      where: { id },
      include: {
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        },
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        }
      }
    });

    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Check if user has access to this task
    if (task.createdBy !== userId && task.assignedTo !== userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(task);
  } catch (error) {
    console.error('Error fetching task:', error);
    res.status(500).json({ error: 'Failed to fetch task' });
  }
};

export const createTask = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { title, description, priority, status, dueDate, assignedTo } = req.body;

    if (isPastDay(dueDate)) {
      return res.status(400).json({ error: 'The due date cannot be in the past' });
    }
    if (!title) {
      return res.status(400).json({ error: 'Title is required' });
    }

    if (assignedTo) {
      const targetUser = await prisma.user.findUnique({
        where: { id: assignedTo },
        select: { id: true, isActive: true, dealerId: true },
      });
      if (!targetUser || !targetUser.isActive) {
        return res.status(400).json({ error: 'Assigned user not found or inactive' });
      }
      if (req.user?.dealerId && targetUser.dealerId !== req.user.dealerId) {
        return res.status(403).json({ error: 'Cannot assign task to a user from another dealer' });
      }
    }

    const task = await prisma.task.create({
      data: {
        title,
        description,
        priority: priority || TaskPriority.MEDIUM,
        status: status || TaskStatus.TODO,
        completedAt: status === TaskStatus.COMPLETED ? new Date() : null,
        dueDate: dueDate ? new Date(dueDate) : null,
        createdBy: userId,
        assignedTo: assignedTo || null
      },
      include: {
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        },
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        }
      }
    });

    // Send notification if task is assigned to someone
    if (assignedTo && assignedTo !== userId) {
      await notifyTaskAssignment(task.id, assignedTo, req.user?.name || 'Someone');
    }

    res.status(201).json(task);
  } catch (error) {
    console.error('Error creating task:', error);
    res.status(500).json({ error: 'Failed to create task' });
  }
};

export const updateTask = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user?.id;
    const { title, description, priority, status, dueDate, assignedTo } = req.body;

    const existingTask = await prisma.task.findUnique({
      where: { id }
    });

    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Check if user has permission to update
    if (existingTask.createdBy !== userId && existingTask.assignedTo !== userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // A task that is already late can still be edited, as long as its date stays the same
    if (isPastDay(dueDate) && new Date(dueDate).getTime() !== existingTask.dueDate?.getTime()) {
      return res.status(400).json({ error: 'The due date cannot be in the past' });
    }

    const updateData: any = {};

    if (title !== undefined) updateData.title = title;
    if (description !== undefined) updateData.description = description;
    if (priority !== undefined) updateData.priority = priority;
    if (status !== undefined) {
      updateData.status = status;
      if (status === TaskStatus.COMPLETED && !existingTask.completedAt) {
        updateData.completedAt = new Date();
      } else if (status !== TaskStatus.COMPLETED) {
        updateData.completedAt = null;
      }
    }
    if (dueDate !== undefined) updateData.dueDate = dueDate ? new Date(dueDate) : null;
    if (assignedTo !== undefined) {
      if (assignedTo) {
        const targetUser = await prisma.user.findUnique({
          where: { id: assignedTo },
          select: { id: true, isActive: true, dealerId: true },
        });
        if (!targetUser || !targetUser.isActive) {
          return res.status(400).json({ error: 'Assigned user not found or inactive' });
        }
        if (req.user?.dealerId && targetUser.dealerId !== req.user.dealerId) {
          return res.status(403).json({ error: 'Cannot assign task to a user from another dealer' });
        }
      }
      updateData.assignedTo = assignedTo || null;
    }

    const task = await prisma.task.update({
      where: { id },
      data: updateData,
      include: {
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        },
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        }
      }
    });

    // Send notifications for status changes
    if (status !== undefined && status !== existingTask.status) {
      await notifyTaskStatusChange(id, status, userId);
    }

    // Send notification for new assignment
    if (assignedTo !== undefined && assignedTo !== existingTask.assignedTo && assignedTo) {
      await notifyTaskAssignment(id, assignedTo, req.user?.name || 'Someone');
    }

    res.json(task);
  } catch (error) {
    console.error('Error updating task:', error);
    res.status(500).json({ error: 'Failed to update task' });
  }
};

export const deleteTask = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user?.id;

    const existingTask = await prisma.task.findUnique({
      where: { id }
    });

    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Only creator can delete
    if (existingTask.createdBy !== userId) {
      return res.status(403).json({ error: 'Only task creator can delete' });
    }

    await prisma.task.delete({
      where: { id }
    });

    res.json({ message: 'Task deleted successfully' });
  } catch (error) {
    console.error('Error deleting task:', error);
    res.status(500).json({ error: 'Failed to delete task' });
  }
};

export const getTaskStats = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const where = {
      OR: [
        { createdBy: userId },
        { assignedTo: userId }
      ]
    };

    const [total, todo, inProgress, completed, overdue] = await Promise.all([
      prisma.task.count({ where }),
      prisma.task.count({ where: { ...where, status: TaskStatus.TODO } }),
      prisma.task.count({ where: { ...where, status: TaskStatus.IN_PROGRESS } }),
      prisma.task.count({ where: { ...where, status: TaskStatus.COMPLETED } }),
      prisma.task.count({
        where: {
          ...where,
          status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
          // Due today is not late yet
          dueDate: { lt: startOfIndiaDay() }
        }
      })
    ]);

    res.json({
      total,
      todo,
      inProgress,
      completed,
      overdue
    });
  } catch (error) {
    console.error('Error fetching task stats:', error);
    res.status(500).json({ error: 'Failed to fetch task stats' });
  }
};
