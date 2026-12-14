import cron from 'node-cron';
import { 
  notifyTaskDueSoon, 
  notifyTaskOverdue, 
  notifyLowStock,
  notifyLeadFollowUpsDue,
} from './notification-generator.service';
import { checkAndNotifyLowStock } from './stock-monitor.service';
import { markOverdueInvoicesDaily } from './invoice-overdue.service';

export function initScheduledNotifications() {
  console.log('Initializing scheduled notifications...');

  // Check for due tasks every hour
  cron.schedule('0 * * * *', async () => {
    console.log('Running due task notifications...');
    try {
      await notifyTaskDueSoon();
    } catch (error) {
      console.error('Error in due task notifications:', error);
    }
  });

  // Check for overdue tasks and escalations every 2 hours
  cron.schedule('0 */2 * * *', async () => {
    console.log('Running overdue task notifications and escalations...');
    try {
      await notifyTaskOverdue();
      const { escalationEngineService } = await import('./escalation-engine.service');
      await escalationEngineService.checkOverdueTasks();
    } catch (error) {
      console.error('Error in overdue task notifications/escalations:', error);
    }
  });

  // Check for low stock every 6 hours
  cron.schedule('0 */6 * * *', async () => {
    console.log('Running low stock notifications...');
    try {
      await checkAndNotifyLowStock();
    } catch (error) {
      console.error('Error in low stock notifications:', error);
    }
  });

  // Daily summary & follow-up reminders at 9 AM
  cron.schedule('0 9 * * *', async () => {
    console.log('Running daily notification summary & follow-up reminders...');
    try {
      await notifyTaskDueSoon();
      await checkAndNotifyLowStock();
      await notifyLeadFollowUpsDue();
    } catch (error) {
      console.error('Error in daily notification summary:', error);
    }
  });

  // Check lead follow-ups every hour (deduplicated once per day per lead/user)
  cron.schedule('30 * * * *', async () => {
    try {
      await notifyLeadFollowUpsDue();
    } catch (error) {
      console.error('Error in lead follow-up notifications:', error);
    }
  });

  // Mark overdue invoices daily at 00:15
  cron.schedule('15 0 * * *', async () => {
    try {
      const updated = await markOverdueInvoicesDaily();
      if (updated > 0) console.log(`Marked ${updated} invoice(s) as OVERDUE`);
    } catch (error) {
      console.error('Error marking overdue invoices:', error);
    }
  });

  console.log('Scheduled notifications initialized successfully');
}