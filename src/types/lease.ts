import { Room } from './room';
import { User } from './auth';
import { Charge } from './billing';

export type LeaseStatus = 'draft' | 'active' | 'ended' | 'terminated';

export interface UpfrontPaymentTerms {
  first_month_rent?: string | number | null;
  security_deposit?: string | number | null;
  reservation_fee?: string | number | null;
  other_amount?: string | number | null;
  other_description?: string | null;
}

export interface LeaseAgreementSnapshot {
  landlord_name?: string | null;
  tenant_name?: string | null;
  room_number?: string | null;
  room_title?: string | null;
  location?: string | null;
  monthly_rent?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  upfront_payments?: UpfrontPaymentTerms;
}

export interface Lease {
  id: number;
  inquiry_id?: number | null;
  room_id: number;
  tenant_id: number;
  monthly_rent: number | string;
  outstanding_balance?: number | string;
  start_date: string;
  end_date?: string | null;
  status: LeaseStatus;
  agreement_status?: 'legacy' | 'draft' | 'pending' | 'accepted';
  agreement_accepted_at?: string | null;
  agreement_snapshot?: LeaseAgreementSnapshot;
  upfront_payment_state?: 'awaiting_payment' | 'scheduled' | 'ready' | null;
  upfront_payment_balance?: number | string;
  created_at?: string;
  updated_at?: string;
  tenant?: User;
  landlord?: User;
  room?: Room;
  charges?: Charge[];
}


export interface LeaseFormData {
  room_id: number;
  tenant_id: number;
  start_date: string;
  end_date?: string | null;
  monthly_rent?: number | null;
}

export interface UpdateLeaseFormData {
  start_date?: string;
  end_date?: string | null;
  monthly_rent?: number | null;
}

