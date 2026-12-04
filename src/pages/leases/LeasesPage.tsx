import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, fetchAll, formatMoney, getTodayDateString, listData, getToken } from '../../api/client';
import { Lease, LeaseFormData, Room, User } from '../../types';
import { Panel } from '../../components/Common/Panel';
import { Field } from '../../components/Common/Field';
import { Modal } from '../../components/Common/Modal';
import { StatusBadge } from '../../components/Common/StatusBadge';
import { LoadingState, EmptyState, ErrorState } from '../../components/Common/States';
import { formatSpaceIdentifier } from '../../utils/roomTerminology';
import { formatBusinessDate } from '../../utils/date';

interface LeasesPageProps {
  announce: (message: string, kind?: 'success' | 'error' | 'warning' | 'info') => void;
  onNavigate?: (pageId: string, options?: { reviewRoomId?: number }) => void;
  onOpenApplications?: () => void;
}

type LeaveRequest = {
  id: number; lease_id: number; tenant_id: number; landlord_id: number;
  request_type: 'early_termination' | 'end_of_lease'; requested_move_out_date: string;
  agreed_move_out_date?: string | null; reason?: string | null; message?: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed'; landlord_response?: string | null;
  created_at?: string; tenant?: { id: number; name: string };
  lease?: { id: number; start_date: string; end_date?: string | null; monthly_rent: number; room?: { title: string; room_number?: string | null } };
};

const upfrontRowsForLease = (lease: Lease) => {
  const upfront = lease.agreement_snapshot?.upfront_payments;
  return [
    { label: "First month's rent", amount: Number(upfront?.first_month_rent || 0) },
    { label: 'Security deposit', amount: Number(upfront?.security_deposit || 0) },
    { label: 'Reservation fee', amount: Number(upfront?.reservation_fee || 0) },
    { label: upfront?.other_description || 'Other agreed upfront charge', amount: Number(upfront?.other_amount || 0) },
  ].filter((item) => item.amount > 0);
};

const previousDate = (value?: string | null) => {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

export const LeasesPage: React.FC<LeasesPageProps> = ({ announce, onNavigate, onOpenApplications }) => {
  const { user } = useAuth();
  const canManage = user?.role !== 'tenant';

  const [leases, setLeases] = useState<Lease[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [leaveRequestError, setLeaveRequestError] = useState('');
  const [selectedLeaveLease, setSelectedLeaveLease] = useState<Lease | null>(null);
  const [leaveType, setLeaveType] = useState<'early_termination' | 'end_of_lease'>('end_of_lease');
  const [leaveDate, setLeaveDate] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveMessage, setLeaveMessage] = useState('');
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [respondingTo, setRespondingTo] = useState<LeaveRequest | null>(null);
  const [responseStatus, setResponseStatus] = useState<'approved' | 'rejected'>('approved');
  const [agreedDate, setAgreedDate] = useState('');
  const [landlordResponse, setLandlordResponse] = useState('');
  const [leaveFilter, setLeaveFilter] = useState('all');
  const [leaveSearch, setLeaveSearch] = useState('');
  const [rooms, setRooms] = useState<Room[]>([]);
  const [tenants, setTenants] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create lease modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [startDate, setStartDate] = useState(getTodayDateString());
  const [endDate, setEndDate] = useState('');
  const [rentOverride, setRentOverride] = useState('');
  const [endingLease, setEndingLease] = useState<Lease | null>(null);
  const [damageAmount, setDamageAmount] = useState('0');
  const [damageDescription, setDamageDescription] = useState('');
  const [isEnding, setIsEnding] = useState(false);
  const [leaseForReview, setLeaseForReview] = useState<Lease | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [leaseRows, roomRows] = await Promise.all([
        fetchAll<Lease>('/leases'),
        fetchAll<Room>('/rooms?per_page=50'),
      ]);
      setLeases(leaseRows);
      setRooms(roomRows);
      if (user?.role === 'tenant' || user?.role === 'landlord') {
        try {
          setLeaveRequests(await fetchAll<LeaveRequest>('/leave-requests'));
          setLeaveRequestError('');
        } catch (requestError: any) {
          setLeaveRequestError(requestError.message || 'Leave requests could not be loaded.');
        }
      }

      if (canManage) {
        const tenantRes = await api<{ data: User[] }>('/tenants');
        setTenants(listData<User>(tenantRes));
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load lease records.');
    } finally {
      setLoading(false);
    }
  }, [canManage, user?.role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setSelectedTenantId('');
    setSelectedRoomId('');
    setStartDate(getTodayDateString());
    setEndDate('');
    setRentOverride('');
    setIsModalOpen(true);
  };

  const handleSaveLease = async (e: React.FormEvent) => {
    e.preventDefault();

    setIsSaving(true);
    try {
      if (!selectedTenantId || !selectedRoomId) {
        announce('Please select both a tenant and a room.', 'warning');
        return;
      }

      const payload: LeaseFormData = {
        tenant_id: Number(selectedTenantId),
        room_id: Number(selectedRoomId),
        start_date: startDate,
        end_date: endDate.trim() ? endDate : null,
        monthly_rent: rentOverride.trim() ? Number(rentOverride) : null,
      };
      await api('/leases', { method: 'POST', body: payload });
      announce('Lease created successfully! The room is now marked as occupied.');
      setIsModalOpen(false);
      await loadData();
    } catch (err: any) {
      announce(err.message || 'Failed to create lease.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleEndLease = (lease: Lease) => {
    setDamageAmount('0');
    setDamageDescription('');
    setEndingLease(lease);
  };

  const saveLeaseEnd = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!endingLease) return;
    setIsEnding(true);
    try {
      await api(`/leases/${endingLease.id}/end`, { method: 'POST', body: {
        damages_amount: Number(damageAmount || 0),
        damage_description: damageDescription.trim() || null,
      } });
      announce('Lease ended and the room availability was updated. Any reported damage was added to billing.');
      setEndingLease(null);
      await loadData();
    } catch (err: any) {
      announce(err.message || 'Could not end the lease.', 'error');
    } finally {
      setIsEnding(false);
    }
  };

  const acceptAgreement = async (lease: Lease) => {
    const upfrontTotal = upfrontRowsForLease(lease).reduce((sum, item) => sum + item.amount, 0);
    const activationMessage = upfrontTotal > 0
      ? `Required upfront payments total ${formatMoney(upfrontTotal)} and will be available in My Payments. The lease activates after they are paid. ${lease.start_date > getTodayDateString() ? 'The room remains reserved until the lease start date.' : 'Payment does not confirm physical move-in.'}`
      : `Accepting activates the lease without another landlord approval. ${lease.start_date > getTodayDateString() ? 'The room will remain reserved until the lease start date.' : 'Payment is not required to activate this lease.'}`;
    if (!window.confirm(`Review the lease for ${lease.room?.room_number ? formatSpaceIdentifier(lease.room.room_number) : 'this rental space'}: ${formatMoney(lease.monthly_rent)}/month, ${lease.start_date} to ${lease.end_date || 'open-ended'}. ${activationMessage}`)) return;
    try {
      await api(`/leases/${lease.id}/agreement/accept`, { method: 'POST', body: { agreement_accepted: true } });
      setLeaseForReview(null);
      announce(lease.status === 'draft' && upfrontTotal > 0 ? 'Lease accepted. Complete the required upfront payments in My Payments to activate the lease.' : lease.status === 'draft' ? lease.start_date > getTodayDateString() ? 'Lease accepted and activated. The room is reserved until its start date.' : 'Lease accepted and activated. No further landlord activation is needed.' : 'Lease agreement accepted.'); await loadData();
    } catch (err: any) { announce(err.message || 'Could not accept the lease agreement.', 'error'); }
  };

  const declineLease = async (lease: Lease) => {
    if (!lease.inquiry_id || !window.confirm('Decline this lease offer? The offer will be closed and the room released for other requests.')) return;
    try {
      await api(`/inquiries/${lease.inquiry_id}/decline`, { method: 'POST' });
      announce('Lease offer declined.');
      await loadData();
    } catch (err: any) { announce(err.message || 'Could not decline the lease offer.', 'error'); }
  };

  const downloadAgreement = async (lease: Lease) => {
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || '/api'}/leases/${lease.id}/agreement.pdf`, { headers: { Authorization: `Bearer ${getToken() || ''}`, Accept: 'application/pdf' } });
      if (!response.ok) throw new Error('Could not download the agreement.');
      const url = URL.createObjectURL(await response.blob()); const link = document.createElement('a');
      link.href = url; link.download = `BoardEase-Lease-Agreement-${lease.id}.pdf`; link.click(); URL.revokeObjectURL(url);
    } catch (err: any) { announce(err.message || 'Could not download the agreement.', 'error'); }
  };

  const requestsForTenantLease = (leaseId: number) => leaveRequests.filter((request) => request.lease_id === leaseId);

  const submitLeaveRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedLeaveLease || !window.confirm('Submit this leave request to your landlord? This request does not end your lease or make the room available.')) return;
    setSubmittingLeave(true);
    try {
      await api(`/leases/${selectedLeaveLease.id}/leave-requests`, { method: 'POST', body: {
        request_type: leaveType, requested_move_out_date: leaveDate,
        reason: leaveReason.trim() || null, message: leaveMessage.trim() || null,
      } });
      announce('Leave request submitted. Your lease remains active.');
      setSelectedLeaveLease(null); setLeaveReason(''); setLeaveMessage(''); await loadData();
    } catch (err: any) { announce(err.message || 'Could not submit the leave request.', 'error'); }
    finally { setSubmittingLeave(false); }
  };

  const cancelLeaveRequest = async (leave: LeaveRequest) => {
    if (!window.confirm('Cancel this pending leave request?')) return;
    try { await api(`/leave-requests/${leave.id}/cancel`, { method: 'PATCH' }); announce('Leave request cancelled.'); await loadData(); }
    catch (err: any) { announce(err.message || 'Could not cancel the request.', 'error'); }
  };

  const submitLandlordResponse = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!respondingTo) return;
    if (!window.confirm(responseStatus === 'approved'
      ? `Approve this request with move-out date ${agreedDate}? This does not end the lease.`
      : 'Reject this request and send your explanation to the tenant?')) return;
    try {
      await api(`/leave-requests/${respondingTo.id}/respond`, { method: 'PATCH', body: {
        status: responseStatus, agreed_move_out_date: responseStatus === 'approved' ? agreedDate : null,
        landlord_response: landlordResponse.trim() || null,
      } });
      announce(`Leave request ${responseStatus}.`); setRespondingTo(null); await loadData();
    } catch (err: any) { announce(err.message || 'Could not update the leave request.', 'error'); }
  };

  const availableRooms = rooms.filter((r) => r.status === 'available');
  const draftLeases = leases.filter((l) => l.status === 'draft');
  const acceptedUpcomingLeases = draftLeases.filter((lease) => lease.agreement_status === 'accepted');
  const activeLeases = leases.filter((l) => l.status === 'active');
  const pastLeases = leases.filter((l) => l.status !== 'active' && l.status !== 'draft');
  const tenantLeasesAwaitingAcceptance = draftLeases.filter((lease) => lease.agreement_status === 'pending');
  const tenantLeasesAwaitingPayment = draftLeases.filter((lease) => lease.agreement_status === 'accepted' && lease.upfront_payment_state === 'awaiting_payment');
  const tenantLeasesScheduled = draftLeases.filter((lease) => lease.agreement_status === 'accepted' && lease.upfront_payment_state === 'scheduled');
  const filteredLeaveRequests = leaveRequests.filter((request) => {
    const matchesStatus = leaveFilter === 'all' || request.status === leaveFilter;
    const text = `${request.tenant?.name || ''} ${request.lease?.room?.title || ''} ${request.lease?.room?.room_number || ''}`.toLowerCase();
    return matchesStatus && text.includes(leaveSearch.toLowerCase());
  });

  return (
    <div className="leases-page">
      <div className="welcome-block">
        <div>
          <h2>{canManage ? 'Tenants & Occupancy' : 'My Rental'}</h2>
          <p className="muted">
            {canManage
              ? 'Track active tenants, room assignments, contract dates, and lease history.'
              : 'Review your current tenancy agreement and contract terms.'}
          </p>
        </div>
        <div className="actions-cluster">
          {canManage && (
            <button type="button" className="button primary" onClick={openCreateModal}>
              + Record New Lease
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading lease agreements…" />
      ) : error ? (
        <ErrorState error={error} retry={loadData} />
      ) : (
        <>
          {!canManage && (
            <section className="tenant-rental-overview" aria-label="Your rental agreements">
              {leaveRequestError && <p className="text-danger" role="alert">{leaveRequestError}</p>}
              {draftLeases.length > 0 && (
                <section className="tenant-rental-section tenant-rental-pending" aria-labelledby="tenant-pending-title">
                  <div className="tenant-rental-section-heading">
                    <div>
                      <p className="tenant-rental-eyebrow">{tenantLeasesAwaitingAcceptance.length > 0 || tenantLeasesAwaitingPayment.length > 0 ? 'Action required' : tenantLeasesScheduled.length > 0 ? 'Scheduled' : 'In preparation'}</p>
                      <h2 id="tenant-pending-title">{tenantLeasesAwaitingAcceptance.length > 0 ? 'Lease Awaiting Your Acceptance' : tenantLeasesAwaitingPayment.length > 0 ? 'Upfront Payment Required' : tenantLeasesScheduled.length > 0 ? 'Paid & Scheduled' : 'Lease in Preparation'}</h2>
                      <p className="muted">{tenantLeasesAwaitingAcceptance.length > 0 ? 'Review the proposed terms and lease document before accepting.' : tenantLeasesAwaitingPayment.length > 0 ? 'Your agreement is accepted. Complete the required payments in My Payments to activate the lease.' : tenantLeasesScheduled.length > 0 ? 'Your agreement is accepted and all required payments are settled. The lease will activate on its agreed start date.' : 'Your landlord is preparing the lease. It will appear here when it is ready for your review.'}</p>
                    </div>
                    {(tenantLeasesAwaitingAcceptance.length > 0 || tenantLeasesAwaitingPayment.length > 0 || tenantLeasesScheduled.length > 0) && <StatusBadge status={tenantLeasesAwaitingAcceptance.length > 0 ? 'Action Required' : tenantLeasesAwaitingPayment.length > 0 ? 'Awaiting Payment' : 'Paid & Scheduled'} size="sm" />}
                  </div>
                  <div className="tenant-rental-card-list">
                    {draftLeases.map((lease) => {
                      const upfrontRows = upfrontRowsForLease(lease);
                      return <article className={`tenant-rental-card ${lease.agreement_status === 'pending' ? 'tenant-rental-card-pending' : ''}`} key={lease.id}>
                        <div className="tenant-rental-card-main">
                          <div className="tenant-rental-title-row">
                            <div>
                              <h3>{lease.room?.title || 'Rental listing'}</h3>
                              <p className="muted">{lease.room?.room_number ? formatSpaceIdentifier(lease.room.room_number) : 'Unit / space not specified'}</p>
                            </div>
                            <StatusBadge status={lease.agreement_status === 'pending' ? 'Action Required' : lease.upfront_payment_state === 'awaiting_payment' ? 'Awaiting Payment' : lease.upfront_payment_state === 'scheduled' ? 'Paid & Scheduled' : lease.agreement_status === 'accepted' ? 'Starting Soon' : 'Waiting for Landlord'} size="sm" />
                          </div>
                          <dl className="tenant-rental-facts">
                            <div><dt>Monthly rent</dt><dd>{formatMoney(lease.monthly_rent)}</dd></div>
                            <div><dt>Proposed start</dt><dd>{formatBusinessDate(lease.start_date)}</dd></div>
                            <div><dt>Proposed end</dt><dd>{lease.end_date ? formatBusinessDate(lease.end_date) : 'Open-ended'}</dd></div>
                            {lease.room?.location && <div className="tenant-rental-fact-location"><dt>Location</dt><dd>{lease.room.location}</dd></div>}
                          </dl>
                          {upfrontRows.length > 0 && <div className="tenant-upfront-breakdown"><strong>Required before activation</strong>{upfrontRows.map((item) => <div key={item.label}><span>{item.label}</span><b>{formatMoney(item.amount)}</b></div>)}<div className="tenant-upfront-total"><span>Total required upfront</span><b>{formatMoney(upfrontRows.reduce((sum, item) => sum + item.amount, 0))}</b></div></div>}
                          <div className="tenant-rental-card-actions">
                            {lease.agreement_status === 'pending' && <>
                              <button type="button" className="button primary" onClick={() => setLeaseForReview(lease)}>Review &amp; Accept Lease</button>
                              <button type="button" className="button secondary" onClick={() => void downloadAgreement(lease)}>View Lease PDF</button>
                              {lease.inquiry_id && <button type="button" className="button secondary" onClick={() => void declineLease(lease)}>Decline Offer</button>}
                            </>}
                            {lease.agreement_status === 'accepted' && <><button type="button" className="button secondary" onClick={() => void downloadAgreement(lease)}>View Lease PDF</button>{lease.upfront_payment_state === 'awaiting_payment' && <button type="button" className="button primary" onClick={() => onNavigate?.('billing')}>Go to My Payments</button>}{lease.upfront_payment_state === 'scheduled' && <span className="muted">Scheduled to activate {formatBusinessDate(lease.start_date)}.</span>}</>}
                            {lease.agreement_status === 'draft' && <span className="muted">Waiting for landlord review</span>}
                          </div>
                        </div>
                      </article>
                    })}
                  </div>
                </section>
              )}

              <section className="tenant-rental-section" aria-labelledby="tenant-current-title">
                <div className="tenant-rental-section-heading">
                  <div>
                    <h2 id="tenant-current-title">Current Rental</h2>
                    <p className="muted">Your active rental details and lease agreement.</p>
                  </div>
                  {activeLeases.length > 0 && <span className="tenant-rental-count">{activeLeases.length} {activeLeases.length === 1 ? 'rental' : 'rentals'}</span>}
                </div>
                {activeLeases.length === 0 ? (
                  <div className="tenant-rental-empty">
                    <div>
                      <strong>You do not have an active rental right now.</strong>
                      <p className="muted">{draftLeases.length === 0 ? 'Browse available listings or check your applications to see what happens next.' : tenantLeasesAwaitingAcceptance.length > 0 ? 'Your lease offer is shown above. Your current rental details will appear here after it is accepted.' : tenantLeasesScheduled.length > 0 ? 'Your accepted lease is paid and scheduled. Current rental details will appear here on the agreed start date.' : tenantLeasesAwaitingPayment.length > 0 ? 'Your agreement is accepted. Complete the upfront payments above to activate it.' : 'Your lease is being prepared. You can continue browsing your applications while you wait.'}</p>
                    </div>
                    {draftLeases.length === 0 && <div className="tenant-rental-card-actions">
                      <button type="button" className="button primary" onClick={() => onNavigate?.('rooms')}>Browse Rooms</button>
                      <button type="button" className="button secondary" onClick={onOpenApplications}>My Applications</button>
                    </div>}
                  </div>
                ) : (
                  <div className="tenant-rental-card-list">
                    {activeLeases.map((lease) => (
                      <article className="tenant-rental-card" key={lease.id}>
                        <div className="tenant-rental-card-main">
                          <div className="tenant-rental-title-row">
                            <div>
                              <h3>{lease.room?.title || 'Rental listing'}</h3>
                              <p className="muted">{lease.room?.room_number ? formatSpaceIdentifier(lease.room.room_number) : 'Unit / space not specified'}</p>
                            </div>
                            <StatusBadge status={lease.start_date > getTodayDateString() ? 'Scheduled' : lease.status} size="sm" />
                          </div>
                          <dl className="tenant-rental-facts">
                            <div><dt>Monthly rent</dt><dd>{formatMoney(lease.monthly_rent)}</dd></div>
                            <div><dt>Lease starts</dt><dd>{formatBusinessDate(lease.start_date)}</dd></div>
                            <div><dt>Lease ends</dt><dd>{lease.end_date ? formatBusinessDate(lease.end_date) : 'Ongoing'}</dd></div>
                            {lease.room?.location && <div className="tenant-rental-fact-location"><dt>Location</dt><dd>{lease.room.location}</dd></div>}
                          </dl>
                          <div className="tenant-rental-card-actions">
                            <button type="button" className="button secondary" onClick={() => void downloadAgreement(lease)}>View Lease Agreement / PDF</button>
                            {lease.agreement_status === 'pending' && <button type="button" className="button primary" onClick={() => setLeaseForReview(lease)}>Review &amp; Accept Lease</button>}
                            {lease.start_date <= getTodayDateString() && requestsForTenantLease(lease.id).every((item) => item.status !== 'pending' && item.status !== 'approved') && <button type="button" className="button secondary" onClick={() => { setSelectedLeaveLease(lease); setLeaveType(lease.end_date ? 'end_of_lease' : 'early_termination'); setLeaveDate(lease.end_date || getTodayDateString()); }}>Submit Leave Request</button>}
                          </div>
                          {requestsForTenantLease(lease.id).length > 0 && <div className="leave-request-history"><strong>Leave request history</strong>{requestsForTenantLease(lease.id).map((item) => <div className="leave-request-history-row" key={item.id}><span><StatusBadge status={item.status} size="sm" /> {item.request_type === 'early_termination' ? 'Early termination' : 'End-of-lease notice'} · {formatBusinessDate(item.requested_move_out_date)}{item.agreed_move_out_date ? ` · agreed ${formatBusinessDate(item.agreed_move_out_date)}` : ''}{item.landlord_response ? ` · ${item.landlord_response}` : ''}</span>{item.status === 'pending' && <button type="button" className="button secondary sm" onClick={() => void cancelLeaveRequest(item)}>Cancel</button>}</div>)}</div>}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </section>
          )}

          {user?.role === 'landlord' && <Panel title={`Leave Requests (${leaveRequests.length})`} description="Review tenant notices. Approval records an agreed date but does not end a lease or release the room.">
            {leaveRequestError && <p className="text-danger" role="alert">{leaveRequestError}</p>}
            <div className="leave-request-toolbar"><input aria-label="Search leave requests" value={leaveSearch} onChange={(event) => setLeaveSearch(event.target.value)} placeholder="Search tenant, listing, or unit" /><select aria-label="Filter leave requests" value={leaveFilter} onChange={(event) => setLeaveFilter(event.target.value)}>{['all', 'pending', 'approved', 'rejected', 'cancelled', 'completed'].map((status) => <option key={status} value={status}>{status === 'all' ? 'All statuses' : status[0].toUpperCase() + status.slice(1)}</option>)}</select></div>
            {filteredLeaveRequests.length === 0 ? <EmptyState message="No leave requests match these filters." /> : <div className="leave-request-list">{filteredLeaveRequests.map((item) => <article className="leave-request-card" key={item.id}>
              <div className="leave-request-card-heading"><div><h3>{item.tenant?.name || 'Tenant'}</h3><p className="muted">{item.lease?.room?.title || 'Rental listing'}{item.lease?.room?.room_number ? ` · ${formatSpaceIdentifier(item.lease.room.room_number)}` : ''}</p></div><StatusBadge status={item.status} size="sm" /></div>
              <dl className="leave-request-facts"><div><dt>Request type</dt><dd>{item.request_type === 'early_termination' ? 'Early Termination' : 'End-of-Lease Notice'}</dd></div><div><dt>Requested move-out</dt><dd>{formatBusinessDate(item.requested_move_out_date)}</dd></div><div><dt>Submitted</dt><dd>{item.created_at ? formatBusinessDate(item.created_at.slice(0, 10)) : '—'}</dd></div>{item.agreed_move_out_date && <div><dt>Agreed date</dt><dd>{formatBusinessDate(item.agreed_move_out_date)}</dd></div>}</dl>
              {item.reason && <p><strong>Reason:</strong> {item.reason}</p>}{item.message && <p><strong>Message:</strong> {item.message}</p>}{item.landlord_response && <p><strong>Response:</strong> {item.landlord_response}</p>}
              {item.status === 'pending' && <button type="button" className="button primary sm" onClick={() => { setRespondingTo(item); setResponseStatus('approved'); setAgreedDate(item.requested_move_out_date); setLandlordResponse(''); }}>Review &amp; Respond</button>}
            </article>)}</div>}
          </Panel>}

          {canManage && <>
          <Panel
            title={`Active Leases (${activeLeases.length})`}
            description="Currently ongoing tenant contracts and occupied room units."
          >
            {activeLeases.length === 0 ? (
              <EmptyState message="No active leases found." />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Tenant</th>
                      <th>Rental space</th>
                      <th>Monthly Rent</th>
                      <th>Start Date</th>
                      <th>End Date</th>
                      <th>Status</th>
                      <th>{canManage ? 'Actions' : 'Agreement'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeLeases.map((lease) => {
                      return <tr key={lease.id}>
                        <td>
                          <strong>{lease.tenant?.name || 'Tenant'}</strong>
                          <small className="cell-sub">{lease.tenant?.email}</small>
                        </td>
                        <td>
                          {lease.room?.room_number ? formatSpaceIdentifier(lease.room.room_number) : 'Room'}
                          <small className="cell-sub">{lease.room?.title}</small>
                        </td>
                        <td>
                          <strong>{formatMoney(lease.monthly_rent)}</strong>
                          <small className="cell-sub">Outstanding: {formatMoney(lease.outstanding_balance || 0)}</small>
                        </td>
                        <td>{lease.start_date}</td>
                        <td>{lease.end_date || <span className="muted">Ongoing</span>}</td>
                        <td>
                          <StatusBadge status={lease.status === 'active' && lease.start_date > getTodayDateString() ? 'Scheduled' : lease.status} />
                        </td>
                        {canManage && (
                          <td>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                              {(lease.agreement_status === 'accepted' || lease.agreement_status === 'legacy') && lease.start_date <= getTodayDateString() && <button type="button" className="button danger-outline sm" onClick={() => handleEndLease(lease)}>End Lease</button>}
                              <button type="button" className="button secondary sm" onClick={() => void downloadAgreement(lease)}>Lease PDF</button>
                            </div>
                          </td>
                        )}
                        {!canManage && <td><div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}><button type="button" className="button secondary sm" onClick={() => void downloadAgreement(lease)}>Download lease PDF</button>{lease.agreement_status === 'pending' && <button type="button" className="button primary sm" onClick={() => void acceptAgreement(lease)}>Review &amp; Accept</button>}</div></td>}
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {acceptedUpcomingLeases.length > 0 && <Panel
            title={`Accepted & Upcoming Rentals (${acceptedUpcomingLeases.length})`}
            description="Agreements accepted by tenants. Payment requirements and start dates determine when each lease becomes active."
            className="spaced-panel"
          >
            <div className="table-scroll">
              <table>
                <thead><tr><th>Tenant</th><th>Rental space</th><th>Monthly rent</th><th>Lease dates</th><th>Progress</th><th>Agreement</th></tr></thead>
                <tbody>{acceptedUpcomingLeases.map((lease) => <tr key={lease.id}>
                  <td><strong>{lease.tenant?.name || 'Tenant'}</strong><small className="cell-sub">{lease.tenant?.email}</small></td>
                  <td>{lease.room?.title || 'Rental listing'}<small className="cell-sub">{lease.room?.room_number ? formatSpaceIdentifier(lease.room.room_number) : 'Unit / space not specified'}</small></td>
                  <td>{formatMoney(lease.monthly_rent)}</td>
                  <td>{formatBusinessDate(lease.start_date)}<small className="cell-sub">to {lease.end_date ? formatBusinessDate(lease.end_date) : 'Open-ended'}</small></td>
                  <td><StatusBadge status={lease.upfront_payment_state === 'awaiting_payment' ? 'Awaiting Upfront Payment' : lease.upfront_payment_state === 'scheduled' ? 'Scheduled' : 'Accepted'} size="sm" /></td>
                  <td><button type="button" className="button secondary sm" onClick={() => void downloadAgreement(lease)}>Lease PDF</button></td>
                </tr>)}</tbody>
              </table>
            </div>
          </Panel>}

          </>}

          {(canManage || pastLeases.length > 0) && <Panel
            title={`Past Leases (${pastLeases.length})`}
            description="Historical records of terminated and completed leases."
            className="spaced-panel"
          >
            {pastLeases.length === 0 ? (
              <EmptyState message="No past leases recorded." />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Tenant</th>
                      <th>Rental space</th>
                      <th>Monthly Rent</th>
                      <th>Start Date</th>
                      <th>End Date</th>
                      <th>Status</th>
                      {!canManage && <th>Review</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {pastLeases.map((lease) => (
                      <tr key={lease.id}>
                        <td>
                          <strong>{lease.tenant?.name || 'Tenant'}</strong>
                          <small className="cell-sub">{lease.tenant?.email}</small>
                        </td>
                        <td>
                          {lease.room?.room_number ? formatSpaceIdentifier(lease.room.room_number) : 'Room'} · {lease.room?.title}
                        </td>
                        <td>{formatMoney(lease.monthly_rent)}</td>
                        <td>{lease.start_date}</td>
                        <td>{lease.end_date || 'Terminated'}</td>
                        <td>
                          <StatusBadge status={lease.status} />
                        </td>
                        {!canManage && <td>{lease.status === 'ended' && <button type="button" className="button secondary sm" onClick={() => onNavigate?.('rooms', { reviewRoomId: lease.room_id })}>Review listing</button>}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>}
        </>
      )}

      {/* Manual walk-in lease creation */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Record New Lease"
        maxWidth="600px"
        dialogClassName="lease-record-dialog"
      >
        <form className="form-grid lease-record-form" onSubmit={handleSaveLease}>
          <Field label="Tenant" required hint="Select an active registered tenant">
            <select value={selectedTenantId} onChange={(event) => setSelectedTenantId(event.target.value)} required>
              <option value="" disabled>-- Select a Tenant --</option>
              {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name} ({tenant.email})</option>)}
            </select>
          </Field>
          <Field label="Available Room" required hint="Only rooms currently marked available are listed">
            <select value={selectedRoomId} onChange={(event) => {
              setSelectedRoomId(event.target.value);
              const selected = availableRooms.find((room) => String(room.id) === event.target.value);
              if (selected && !rentOverride) setRentOverride(String(selected.price));
            }} required>
              <option value="" disabled>-- Select an Available Room --</option>
              {availableRooms.map((room) => <option key={room.id} value={room.id}>{room.room_number ? formatSpaceIdentifier(room.room_number) : 'Room'} · {room.title} ({formatMoney(room.price)}/mo)</option>)}
            </select>
          </Field>          <Field label="Lease Start Date" required>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </Field>

          <Field label="Lease End Date (optional)" hint="Leave blank for open-ended / month-to-month">
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </Field>

          <Field
            label="Monthly Rent (₱)"
            hint="Leave blank to use the standard room price"
          >
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={rentOverride}
              onChange={(e) => setRentOverride(e.target.value)}
              placeholder="e.g. 5000.00"
            />
          </Field>

          <div className="form-actions lease-record-actions">
            <button
              type="submit"
              className="button primary"
              disabled={isSaving || !tenants.length || !availableRooms.length}
            >
              {isSaving ? 'Saving…' : 'Create & Activate Lease'}
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => setIsModalOpen(false)}
            >
              Cancel
            </button>
          </div>

          {!availableRooms.length && (
            <p className="notice notice-warning">
              ⚠️ There are no rooms marked as 'Available'. Please add or adjust room status first.
            </p>
          )}
        </form>
      </Modal>
      <Modal isOpen={Boolean(selectedLeaveLease)} onClose={() => setSelectedLeaveLease(null)} title="Submit Leave Request" maxWidth="680px">
        {selectedLeaveLease && <form className="form-grid" onSubmit={submitLeaveRequest}>
          <p className="muted">{selectedLeaveLease.room?.title || 'Rental listing'}{selectedLeaveLease.room?.room_number ? ` · ${formatSpaceIdentifier(selectedLeaveLease.room.room_number)}` : ''} · {formatMoney(selectedLeaveLease.monthly_rent)}/month · {formatBusinessDate(selectedLeaveLease.start_date)} to {selectedLeaveLease.end_date ? formatBusinessDate(selectedLeaveLease.end_date) : 'open-ended'}. Submitting a notice does not end your lease.</p>
          <Field label="Request type" required><select value={leaveType} onChange={(event) => { const value = event.target.value as typeof leaveType; setLeaveType(value); setLeaveDate(value === 'end_of_lease' ? selectedLeaveLease.end_date || '' : getTodayDateString()); }}><option value="early_termination">Early Termination</option>{selectedLeaveLease.end_date && <option value="end_of_lease">End-of-Lease Notice</option>}</select></Field>
          <Field label="Intended move-out date" required><input type="date" required min={getTodayDateString()} max={leaveType === 'early_termination' ? previousDate(selectedLeaveLease.end_date) : selectedLeaveLease.end_date || undefined} value={leaveDate} readOnly={leaveType === 'end_of_lease'} onChange={(event) => setLeaveDate(event.target.value)} /></Field>
          {leaveType === 'end_of_lease' && <p className="muted">This date is set to the lease end date: {selectedLeaveLease.end_date ? formatBusinessDate(selectedLeaveLease.end_date) : 'No scheduled end date is recorded.'}</p>}
          <Field label="Reason for leaving"><textarea rows={3} maxLength={5000} value={leaveReason} onChange={(event) => setLeaveReason(event.target.value)} /></Field>
          <Field label="Additional message"><textarea rows={3} maxLength={5000} value={leaveMessage} onChange={(event) => setLeaveMessage(event.target.value)} /></Field>
          <div className="form-actions"><button type="submit" className="button primary" disabled={submittingLeave || !leaveDate}>{submittingLeave ? 'Submitting…' : 'Submit Leave Request'}</button><button type="button" className="button secondary" onClick={() => setSelectedLeaveLease(null)}>Cancel</button></div>
        </form>}
      </Modal>

      <Modal isOpen={Boolean(respondingTo)} onClose={() => setRespondingTo(null)} title="Respond to Leave Request" maxWidth="620px">
        {respondingTo && <form className="form-grid" onSubmit={submitLandlordResponse}>
          <p className="muted">{respondingTo.tenant?.name || 'Tenant'} · {respondingTo.lease?.room?.title || 'Rental listing'} · requested {formatBusinessDate(respondingTo.requested_move_out_date)}. Approval does not end the lease.</p>
          <Field label="Decision" required><select value={responseStatus} onChange={(event) => setResponseStatus(event.target.value as typeof responseStatus)}><option value="approved">Approve</option><option value="rejected">Reject</option></select></Field>
          {responseStatus === 'approved' && <Field label="Agreed move-out date" required><input type="date" required min={getTodayDateString()} max={respondingTo.request_type === 'early_termination' ? previousDate(respondingTo.lease?.end_date) : respondingTo.lease?.end_date || undefined} value={agreedDate} readOnly={respondingTo.request_type === 'end_of_lease'} onChange={(event) => setAgreedDate(event.target.value)} /></Field>}
          <Field label={responseStatus === 'rejected' ? 'Explanation' : 'Optional response'} required={responseStatus === 'rejected'}><textarea rows={4} maxLength={5000} required={responseStatus === 'rejected'} value={landlordResponse} onChange={(event) => setLandlordResponse(event.target.value)} /></Field>
          <div className="form-actions"><button type="submit" className="button primary">{responseStatus === 'approved' ? 'Approve Request' : 'Reject Request'}</button><button type="button" className="button secondary" onClick={() => setRespondingTo(null)}>Cancel</button></div>
        </form>}
      </Modal>

      <Modal isOpen={Boolean(leaseForReview)} onClose={() => setLeaseForReview(null)} title="Review Lease Agreement" maxWidth="680px">
        {leaseForReview && <div className="tenant-lease-review">
          <p className="muted">Review the rental terms below and read the complete agreement PDF before accepting.</p>
          <dl className="tenant-rental-facts tenant-lease-review-facts">
            <div><dt>Listing</dt><dd>{leaseForReview.room?.title || leaseForReview.agreement_snapshot?.room_title || 'Rental listing'}</dd></div>
            <div><dt>Unit / space</dt><dd>{leaseForReview.room?.room_number ? formatSpaceIdentifier(leaseForReview.room.room_number) : leaseForReview.agreement_snapshot?.room_number || 'Not specified'}</dd></div>
            <div><dt>Landlord</dt><dd>{leaseForReview.landlord?.name || leaseForReview.agreement_snapshot?.landlord_name || 'Landlord'}</dd></div>
            <div><dt>Monthly rent</dt><dd>{formatMoney(leaseForReview.monthly_rent)}</dd></div>
            <div><dt>Lease starts</dt><dd>{formatBusinessDate(leaseForReview.start_date)}</dd></div>
            <div><dt>Lease ends</dt><dd>{leaseForReview.end_date ? formatBusinessDate(leaseForReview.end_date) : 'Open-ended'}</dd></div>
            {(leaseForReview.room?.location || leaseForReview.agreement_snapshot?.location) && <div className="tenant-rental-fact-location"><dt>Location</dt><dd>{leaseForReview.room?.location || leaseForReview.agreement_snapshot?.location}</dd></div>}
          </dl>
          {upfrontRowsForLease(leaseForReview).length > 0 ? <div className="tenant-upfront-breakdown"><strong>Upfront payments required before activation</strong>{upfrontRowsForLease(leaseForReview).map((item) => <div key={item.label}><span>{item.label}</span><b>{formatMoney(item.amount)}</b></div>)}<div className="tenant-upfront-total"><span>Total required upfront</span><b>{formatMoney(upfrontRowsForLease(leaseForReview).reduce((sum, item) => sum + item.amount, 0))}</b></div></div> : <p className="muted">No upfront payment is required. The lease activates when you accept.</p>}
          <div className="tenant-lease-review-actions">
            <button type="button" className="button secondary" onClick={() => void downloadAgreement(leaseForReview)}>Download full lease PDF</button>
            <div className="form-actions">
              <button type="button" className="button primary" onClick={() => void acceptAgreement(leaseForReview)}>Accept Lease Agreement</button>
              <button type="button" className="button secondary" onClick={() => setLeaseForReview(null)}>Review Later</button>
            </div>
          </div>
        </div>}
      </Modal>
      <Modal isOpen={Boolean(endingLease)} onClose={() => { if (!isEnding) setEndingLease(null); }} title="End Lease" maxWidth="620px">
        {endingLease && <form className="form-grid" onSubmit={saveLeaseEnd}>
          <p className="muted">End the rental for {endingLease.tenant?.name || 'this tenant'} in {endingLease.room?.title || (endingLease.room?.room_number ? formatSpaceIdentifier(endingLease.room.room_number) : 'this room')}? This action releases the room and records today as the end date if the contract has not already ended.</p>
          <Field label="Damage charge (PHP)"><input type="number" min="0" step="0.01" value={damageAmount} onChange={(e) => setDamageAmount(e.target.value)} /></Field>
          <Field label="Damage description"><input value={damageDescription} onChange={(e) => setDamageDescription(e.target.value)} maxLength={180} placeholder="Optional room damage details" /></Field>
          <p className="muted">Any optional damage charge is added to the tenant?s billing record. Maintenance requests remain available separately.</p>
          <div className="form-actions"><button type="submit" className="button danger-outline" disabled={isEnding}>{isEnding ? 'Ending?' : 'Confirm End Lease'}</button><button type="button" className="button secondary" onClick={() => setEndingLease(null)} disabled={isEnding}>Cancel</button></div>
        </form>}
      </Modal>
    </div>
  );
};

