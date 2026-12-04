import { AppNotification } from '../types/notification';

export function notificationDestination(notification: AppNotification): string {
  const data = notification.data || {};
  // Tenant invoice-generation notices include lease_id for context, but open
  // the invoice in My Payments rather than the rental details page.
  if (notification.title?.toLowerCase().startsWith('new billing statement')
    && (notification.type === 'invoice.new' || data.invoice_id !== undefined)) return 'billing';
  if (notification.type?.startsWith('lease.') || data.lease_id) return 'leases';
  if (notification.type?.startsWith('system.payment') || notification.type?.startsWith('system.invoice') || notification.type?.startsWith('invoice.') || notification.type?.startsWith('payment.') || notification.type?.startsWith('charge.') || data.invoice_id) return 'billing';
  if (notification.type === 'message' || data.conversation_id) return 'messages';
  if (notification.type === 'maintenance' || data.maintenance_request_id) return 'maintenance';
  if (notification.type?.startsWith('inquiry.') || data.inquiry_id) return 'inquiries';
  return 'notifications';
}

export function notificationInvoiceId(notification: AppNotification): number | null {
  if (notificationDestination(notification) !== 'billing') return null;
  const value = Number(notification.data?.invoice_id);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
