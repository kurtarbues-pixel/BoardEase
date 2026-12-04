import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api, fetchAll, formatMoney, getTodayDateString } from '../../api/client';
import { Inquiry, Lease } from '../../types';
import { StatusBadge } from '../../components/Common/StatusBadge';
import { LoadingState, EmptyState, ErrorState } from '../../components/Common/States';
import { Field } from '../../components/Common/Field';
import { Modal } from '../../components/Common/Modal';
import { formatBusinessDate, formatBusinessDateTime } from '../../utils/date';
import { formatSpaceIdentifier } from '../../utils/roomTerminology';

const renterTypeLabels: Record<string, string> = { student: 'Student', working_professional: 'Working Professional', self_employed: 'Self-employed', other: 'Other' };
const occupantArrangementLabels: Record<string, string> = { alone: 'Alone', family: 'Family', friends: 'Friends', other: 'Other' };
const renterTypeLabel = (value?: string | null) => value ? (renterTypeLabels[value] || value) : 'Not provided';
const occupantArrangementLabel = (value?: string | null) => value ? (occupantArrangementLabels[value] || value) : 'Not provided';

interface InquiriesPageProps {
  announce: (message: string, kind?: 'success' | 'error' | 'warning' | 'info') => void;
  onOpenLease?: () => void;
}

type UpfrontPaymentDraft = {
  firstMonthRequired: boolean; firstMonthAmount: string;
  securityDepositRequired: boolean; securityDepositAmount: string;
  reservationFeeRequired: boolean; reservationFeeAmount: string;
  otherRequired: boolean; otherAmount: string; otherDescription: string;
};

const emptyUpfrontPaymentDraft = (): UpfrontPaymentDraft => ({
  firstMonthRequired: false, firstMonthAmount: '',
  securityDepositRequired: false, securityDepositAmount: '',
  reservationFeeRequired: false, reservationFeeAmount: '',
  otherRequired: false, otherAmount: '', otherDescription: '',
});

export const InquiriesPage: React.FC<InquiriesPageProps> = ({ announce, onOpenLease }) => {
  const { user } = useAuth();
  const canManage = user?.role === 'landlord' || user?.role === 'staff';
  const isAdmin = user?.role === 'admin';

  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [leases, setLeases] = useState<Lease[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [processingId, setProcessingId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [roomFilter, setRoomFilter] = useState('all');
  const [statusCategory, setStatusCategory] = useState('all');
  const [approvalInquiry, setApprovalInquiry] = useState<Inquiry | null>(null);
  const [leaseToRevise, setLeaseToRevise] = useState<Lease | null>(null);
  const [approvalRent, setApprovalRent] = useState('');
  const [approvalStartDate, setApprovalStartDate] = useState(getTodayDateString());
  const [approvalEndDate, setApprovalEndDate] = useState('');
  const [upfrontPayments, setUpfrontPayments] = useState<UpfrontPaymentDraft>(emptyUpfrontPaymentDraft);
  const [savingApproval, setSavingApproval] = useState(false);

  const loadInquiries = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [data, leaseData] = await Promise.all([
        fetchAll<Inquiry>('/inquiries'),
        user?.role === 'landlord' ? fetchAll<Lease>('/leases') : Promise.resolve([] as Lease[]),
      ]);
      setInquiries(data);
      setLeases(leaseData);
    } catch (err: any) {
      setError(err.message || 'Failed to load room requests.');
    } finally {
      setLoading(false);
    }
  }, [canManage, user?.role]);

  useEffect(() => {
    loadInquiries();
  }, [loadInquiries]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: inquiries.length };
    inquiries.forEach((inquiry) => {
      const status = inquiry.status.toLowerCase();
      counts[status] = (counts[status] || 0) + 1;
    });
    return counts;
  }, [inquiries]);

  const roomOptions = useMemo(() => {
    const uniqueRooms = new Map<number, Inquiry['room']>();
    inquiries.forEach((inquiry) => {
      if (inquiry.room) uniqueRooms.set(inquiry.room_id, inquiry.room);
    });
    return [...uniqueRooms.entries()].sort(([, first], [, second]) =>
      (first?.title || first?.room_number || '').localeCompare(second?.title || second?.room_number || '')
    );
  }, [inquiries]);

  const filteredInquiries = useMemo(() => {
    const query = searchTerm.trim().toLocaleLowerCase();
    return inquiries.filter((inquiry) => {
      const status = inquiry.status.toLowerCase();
      const roomName = inquiry.room?.title || '';
      const roomNumber = inquiry.room?.room_number || '';
      const searchable = [
        inquiry.tenant?.name,
        inquiry.tenant?.email,
        inquiry.tenant?.phone,
        roomName,
        roomNumber,
        inquiry.room?.location,
        inquiry.message,
        inquiry.decision_reason,
      ].filter(Boolean).join(' ').toLocaleLowerCase();

      return (!query || searchable.includes(query))
        && (statusFilter === 'all' || status === statusFilter)
        && (roomFilter === 'all' || String(inquiry.room_id) === roomFilter)
        && (statusCategory === 'all' || status === statusCategory);
    });
  }, [inquiries, roomFilter, searchTerm, statusCategory, statusFilter]);

  const openApproval = (inquiry: Inquiry) => {
    setLeaseToRevise(null);
    setApprovalInquiry(inquiry);
    setApprovalRent(String(inquiry.room?.price ?? ''));
    setApprovalStartDate(inquiry.desired_start_date || getTodayDateString());
    setApprovalEndDate(inquiry.desired_end_date || '');
    setUpfrontPayments(emptyUpfrontPaymentDraft());
  };

  const openLeaseRevision = (inquiry: Inquiry) => {
    const lease = leases.find((item) => item.id === inquiry.lease_id);
    if (!lease || lease.status !== 'draft' || lease.agreement_status === 'accepted') {
      announce('This lease can no longer be changed. Accepted lease terms are locked.', 'error');
      return;
    }
    setLeaseToRevise(lease);
    setApprovalInquiry(inquiry);
    setApprovalRent(String(lease.monthly_rent));
    setApprovalStartDate(lease.start_date);
    setApprovalEndDate(lease.end_date || '');
    setUpfrontPayments(emptyUpfrontPaymentDraft());
  };

  const handleDecision = async (inquiry: Inquiry, action: 'approve' | 'reject') => {
    if (action === 'approve') {
      openApproval(inquiry);
      return;
    }
    if (!window.confirm(`Decline request from ${inquiry.tenant?.name || 'tenant'}?`)) return;
    setProcessingId(inquiry.id);
    try {
      await api(`/inquiries/${inquiry.id}/reject`, { method: 'POST' });
      announce('Request has been declined.');
      await loadInquiries();
    } catch (err: any) {
      announce(err.message || 'Action could not be completed.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const submitApproval = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!approvalInquiry) return;
    if (approvalEndDate && approvalEndDate <= approvalStartDate) {
      announce('The lease end date must be later than its start date.', 'error');
      return;
    }

    const selectedAmounts: [boolean, string, string][] = [
      [upfrontPayments.firstMonthRequired, upfrontPayments.firstMonthAmount, "First month's rent"],
      [upfrontPayments.securityDepositRequired, upfrontPayments.securityDepositAmount, 'Security deposit'],
      [upfrontPayments.reservationFeeRequired, upfrontPayments.reservationFeeAmount, 'Reservation fee'],
      [upfrontPayments.otherRequired, upfrontPayments.otherAmount, 'Other agreed upfront charge'],
    ];
    for (const [selected, amount, label] of selectedAmounts) {
      if (!selected) continue;
      if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number(amount) > 99999999.99) {
        announce(`${label} must have a valid amount greater than zero (up to two decimal places).`, 'error');
        return;
      }
    }
    if (upfrontPayments.otherRequired && !upfrontPayments.otherDescription.trim()) {
      announce('Enter a description for the other upfront charge.', 'error');
      return;
    }

    const upfrontPaymentsPayload: Record<string, number | string> = {};
    if (upfrontPayments.firstMonthRequired) upfrontPaymentsPayload.first_month_rent = Number(upfrontPayments.firstMonthAmount);
    if (upfrontPayments.securityDepositRequired) upfrontPaymentsPayload.security_deposit = Number(upfrontPayments.securityDepositAmount);
    if (upfrontPayments.reservationFeeRequired) upfrontPaymentsPayload.reservation_fee = Number(upfrontPayments.reservationFeeAmount);
    if (upfrontPayments.otherRequired) {
      upfrontPaymentsPayload.other_amount = Number(upfrontPayments.otherAmount);
      upfrontPaymentsPayload.other_description = upfrontPayments.otherDescription.trim();
    }

    setSavingApproval(true);
    setProcessingId(approvalInquiry.id);
    try {
      if (leaseToRevise) {
        await api(`/leases/${leaseToRevise.id}`, { method: 'PATCH', body: {
          monthly_rent: Number(approvalRent), start_date: approvalStartDate, end_date: approvalEndDate || null,
        } });
        announce('Unaccepted lease terms updated. The tenant can review the updated agreement in My Rental.');
      } else {
        await api(`/inquiries/${approvalInquiry.id}/approve`, { method: 'POST', body: {
          monthly_rent: Number(approvalRent),
          start_date: approvalStartDate,
          end_date: approvalEndDate || null,
          upfront_payments: upfrontPaymentsPayload,
        } });
        announce('Lease prepared and sent to the tenant for review.');
      }
      setApprovalInquiry(null);
      setLeaseToRevise(null);
      await loadInquiries();
    } catch (err: any) {
      announce(err.message || 'Could not prepare the lease.', 'error');
    } finally {
      setSavingApproval(false);
      setProcessingId(null);
    }
  };

  const selectedUpfrontTotal = (
    (upfrontPayments.firstMonthRequired ? Number(upfrontPayments.firstMonthAmount) || 0 : 0)
    + (upfrontPayments.securityDepositRequired ? Number(upfrontPayments.securityDepositAmount) || 0 : 0)
    + (upfrontPayments.reservationFeeRequired ? Number(upfrontPayments.reservationFeeAmount) || 0 : 0)
    + (upfrontPayments.otherRequired ? Number(upfrontPayments.otherAmount) || 0 : 0)
  );

  return (
    <div className="inquiries-page">
      <div className="welcome-block">
        <div>
          <h2>{canManage ? 'Applications for My Rooms' : isAdmin ? 'Application Oversight' : 'My Rental Requests'}</h2>
          <p className="muted">
            {canManage
              ? 'Review each request, confirm the rent and lease dates, then send the lease for tenant acceptance.'
              : isAdmin ? 'Review application status across the platform.' : 'Track your requests and review lease terms when your landlord prepares them.'}
          </p>
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading requests…" />
      ) : error ? (
        <ErrorState error={error} retry={loadInquiries} />
      ) : inquiries.length === 0 ? (
        <EmptyState
          title="No room requests"
          message={
            canManage
              ? 'There are currently no incoming rental requests from tenants.'
              : "You haven't submitted any room requests yet. Check the Rooms page to find an available room!"
          }
        />
      ) : (
        <>
          <div className="request-controls" aria-label="Filter room requests">
            <label className="request-search-field">
              <span>Search requests</span>
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Tenant, room, number, or request details"
                aria-label="Search by tenant, room, or request details"
              />
            </label>
            <label>
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Awaiting tenant acceptance</option>
                <option value="rejected">Rejected</option>
                <option value="converted">Completed</option>
              </select>
            </label>
            <label>
              <span>Room</span>
              <select value={roomFilter} onChange={(event) => setRoomFilter(event.target.value)}>
                <option value="all">All rooms</option>
                {roomOptions.map(([roomId, room]) => (
                  <option key={roomId} value={roomId}>
                    {room?.title || 'Room'}{room?.room_number ? ` · ${room.room_number}` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="request-status-tabs" role="tablist" aria-label="Request status categories">
            {[
              ['all', 'All'],
              ['pending', 'Pending'],
              ['approved', 'Awaiting acceptance'],
              ['rejected', 'Rejected'],
              ['converted', 'Completed'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={statusCategory === value}
                className={statusCategory === value ? 'active' : ''}
                onClick={() => setStatusCategory(value)}
              >
                {label}<span>{statusCounts[value] || 0}</span>
              </button>
            ))}
          </div>

          {filteredInquiries.length === 0 ? (
            <div className="request-empty-filtered" role="status">
              <strong>No requests match these filters.</strong>
              <span>Try another status, room, or search term.</span>
              <button type="button" className="button secondary sm" onClick={() => {
                setSearchTerm(''); setStatusFilter('all'); setRoomFilter('all'); setStatusCategory('all');
              }}>Clear filters</button>
            </div>
          ) : <div className="request-list">
          {filteredInquiries.map((inquiry) => {
            const isPending = inquiry.status.toLowerCase() === 'pending';
            const leaseReady = inquiry.status.toLowerCase() === 'approved' && Boolean(inquiry.lease_id);
            const offerPending = inquiry.status.toLowerCase() === 'approved' && !leaseReady && Boolean(inquiry.offer_expires_at && new Date(inquiry.offer_expires_at) > new Date());
            const isProcessing = processingId === inquiry.id;
            const roomLabel = inquiry.room?.title || (inquiry.room?.room_number ? formatSpaceIdentifier(inquiry.room.room_number) : 'Requested rental space');
            const statusLabel = leaseReady ? 'Awaiting Tenant Acceptance' : offerPending ? 'Offer Sent' : inquiry.status;
            const renterDetailsRecorded = Boolean(inquiry.renter_type || inquiry.occupant_arrangement || inquiry.desired_start_date);

            return (
              <article key={inquiry.id} className="request-card">
                <div className="request-card-info">
                  <div className="row-heading">
                    <h3>
                      {roomLabel}
                    </h3>
                    <StatusBadge status={statusLabel} />
                  </div>

                  <p className="muted">
                    {inquiry.room?.room_number ? `${formatSpaceIdentifier(inquiry.room.room_number)} · ` : ''}{inquiry.room?.location || 'Location not listed'} ·{' '}
                    <strong>{formatMoney(inquiry.room?.price)}</strong> / month
                  </p>

                  {renterDetailsRecorded && <section className="inquiry-renter-details" aria-label="Renter information">
                    <strong>Renter Information</strong>
                    <div className="inquiry-renter-grid">
                      <span><small>Renter type</small>{renterTypeLabel(inquiry.renter_type)}</span>
                      {inquiry.room?.rental_arrangement === 'individual_space' ? <>
                        <span><small>People in group</small>{inquiry.occupant_count ?? 'Not provided'}</span>
                        <span><small>Spaces requested</small>{inquiry.requested_spaces ?? 'Not provided'}</span>
                      </> : <span><small>Occupants</small>{inquiry.requested_spaces ?? 'Not provided'}</span>}
                      <span><small>Occupant arrangement</small>{occupantArrangementLabel(inquiry.occupant_arrangement)}</span>
                      <span><small>Expected move-in</small>{inquiry.desired_start_date ? formatBusinessDate(inquiry.desired_start_date) : 'Not provided'}</span>
                    </div>
                  </section>}

                  {inquiry.message && (
                    <div className="inquiry-message">
                      <p>"{inquiry.message}"</p>
                    </div>
                  )}

                  <div className="inquiry-meta">
                    {user?.role !== 'tenant' && <small>
                      <strong>Tenant:</strong> {inquiry.tenant?.name} ({inquiry.tenant?.email}
                      {inquiry.tenant?.phone ? ` · ${inquiry.tenant.phone}` : ''})
                    </small>}
                    {inquiry.created_at && (
                      <small className="date-sub">
                        Application date: {formatBusinessDate(inquiry.created_at)}
                      </small>
                    )}
                    {offerPending && <small className="date-sub">Offer expires: {formatBusinessDateTime(inquiry.offer_expires_at)}</small>}
                    {inquiry.decision_reason && <small className="date-sub">Decision note: {inquiry.decision_reason}</small>}
                  </div>
                </div>

                {canManage && isPending && (
                  <div className="inline-actions">
                    <button
                      type="button"
                      className="button primary"
                      disabled={isProcessing}
                      onClick={() => handleDecision(inquiry, 'approve')}
                    >
                        {isProcessing ? 'Processing…' : 'Approve & Prepare Lease'}
                    </button>
                    <button
                      type="button"
                      className="button danger-outline"
                      disabled={isProcessing}
                      onClick={() => handleDecision(inquiry, 'reject')}
                    >
                      Reject Request
                    </button>
                  </div>
                )}
                {user?.role === 'tenant' && leaseReady && (
                  <div className="inline-actions">
                    <p className="muted">Your lease is ready. Review the rent and dates in My Rental before accepting. The review period ends {formatBusinessDateTime(inquiry.offer_expires_at)}.</p>
                    {onOpenLease && <button type="button" className="button primary" onClick={onOpenLease}>Review Lease in My Rental</button>}
                  </div>
                )}
                {user?.role === 'landlord' && leaseReady && leases.some((lease) => lease.id === inquiry.lease_id && lease.status === 'draft' && lease.agreement_status !== 'accepted') && (
                  <div className="inline-actions">
                    <span className="muted">The tenant has not accepted these terms yet.</span>
                    <button type="button" className="button secondary" onClick={() => openLeaseRevision(inquiry)}>Revise Lease Terms</button>
                  </div>
                )}
                {user?.role === 'tenant' && offerPending && (
                  <div className="inline-actions">
                    <p className="muted">Your request has been approved. The lease terms will appear in My Rental when they are ready for your review.</p>
                    <button type="button" className="button secondary" disabled={isProcessing} onClick={async () => {
                      if (!window.confirm('Decline this room offer? The room will become available to other applicants.')) return;
                      setProcessingId(inquiry.id);
                      try { await api(`/inquiries/${inquiry.id}/decline`, { method: 'POST' }); announce('Offer declined.'); await loadInquiries(); }
                      catch (err: any) { announce(err.message || 'Could not decline offer.', 'error'); }
                      finally { setProcessingId(null); }
                    }}>Decline Offer</button>
                  </div>
                )}
              </article>
            );
          })}
        </div>}
        </>
      )}
      <Modal isOpen={Boolean(approvalInquiry)} onClose={() => { if (!savingApproval) { setApprovalInquiry(null); setLeaseToRevise(null); } }} title={leaseToRevise ? 'Revise Unaccepted Lease Terms' : 'Approve request & prepare lease'} maxWidth="620px">
        {approvalInquiry && <form className="form-grid" onSubmit={submitApproval}>
          <p className="muted">{leaseToRevise ? `Update the rent or dates for ${approvalInquiry.tenant?.name || 'this tenant'} before they accept. Existing upfront payment requirements are preserved.` : `Confirm the rental terms for ${approvalInquiry.tenant?.name || 'this tenant'} in ${approvalInquiry.room?.title || 'this room'}. The room will be held while the tenant reviews the lease.`}</p>
          <Field label="Monthly rent (PHP)" required><input type="number" min="0.01" step="0.01" value={approvalRent} onChange={(event) => setApprovalRent(event.target.value)} required /></Field>
          <Field label="Lease start date" required hint={approvalInquiry.desired_start_date ? `Tenant requested ${approvalInquiry.desired_start_date}. You may confirm another date.` : undefined}><input type="date" value={approvalStartDate} onChange={(event) => setApprovalStartDate(event.target.value)} required /></Field>
          <Field label="Lease end date" hint="Leave blank for an open-ended lease."><input type="date" min={approvalStartDate} value={approvalEndDate} onChange={(event) => setApprovalEndDate(event.target.value)} /></Field>
          {!leaseToRevise && <fieldset className="upfront-payment-config span-2">
            <legend>Optional upfront payment requirements</legend>
            <p className="muted">All charges are optional and unchecked by default. Select any combination; only selected charges will be sent to the tenant and invoiced.</p>
            <div className="upfront-payment-options">
              <div className="upfront-payment-option"><label><input type="checkbox" checked={upfrontPayments.firstMonthRequired} onChange={(event) => setUpfrontPayments((current) => ({ ...current, firstMonthRequired: event.target.checked, firstMonthAmount: event.target.checked ? (current.firstMonthAmount || String(approvalRent)) : current.firstMonthAmount }))} /> First month's rent</label>{upfrontPayments.firstMonthRequired && <Field label="Amount (PHP)" required><input type="number" min="0.01" max="99999999.99" step="0.01" value={upfrontPayments.firstMonthAmount} onChange={(event) => setUpfrontPayments((current) => ({ ...current, firstMonthAmount: event.target.value }))} required /></Field>}</div>
              <div className="upfront-payment-option"><label><input type="checkbox" checked={upfrontPayments.securityDepositRequired} onChange={(event) => setUpfrontPayments((current) => ({ ...current, securityDepositRequired: event.target.checked }))} /> Security deposit</label>{upfrontPayments.securityDepositRequired && <Field label="Amount (PHP)" required><input type="number" min="0.01" max="99999999.99" step="0.01" value={upfrontPayments.securityDepositAmount} onChange={(event) => setUpfrontPayments((current) => ({ ...current, securityDepositAmount: event.target.value }))} required /></Field>}</div>
              <div className="upfront-payment-option"><label><input type="checkbox" checked={upfrontPayments.reservationFeeRequired} onChange={(event) => setUpfrontPayments((current) => ({ ...current, reservationFeeRequired: event.target.checked }))} /> Reservation fee</label>{upfrontPayments.reservationFeeRequired && <Field label="Amount (PHP)" required><input type="number" min="0.01" max="99999999.99" step="0.01" value={upfrontPayments.reservationFeeAmount} onChange={(event) => setUpfrontPayments((current) => ({ ...current, reservationFeeAmount: event.target.value }))} required /> </Field>}</div>
              <div className="upfront-payment-option"><label><input type="checkbox" checked={upfrontPayments.otherRequired} onChange={(event) => setUpfrontPayments((current) => ({ ...current, otherRequired: event.target.checked }))} /> Other agreed upfront charge</label>{upfrontPayments.otherRequired && <><Field label="Description" required><input maxLength={255} value={upfrontPayments.otherDescription} onChange={(event) => setUpfrontPayments((current) => ({ ...current, otherDescription: event.target.value }))} required /></Field><Field label="Amount (PHP)" required><input type="number" min="0.01" max="99999999.99" step="0.01" value={upfrontPayments.otherAmount} onChange={(event) => setUpfrontPayments((current) => ({ ...current, otherAmount: event.target.value }))} required /></Field></>}</div>
            </div>
            <div className="upfront-payment-total" aria-live="polite"><span>Selected upfront total</span><strong>{formatMoney(selectedUpfrontTotal)}</strong></div>
          </fieldset>}
          {!leaseToRevise && <div className="notice notice-info span-2">The tenant will review the complete lease and upfront payment breakdown before accepting. {upfrontPayments.firstMonthRequired || upfrontPayments.securityDepositRequired || upfrontPayments.reservationFeeRequired || upfrontPayments.otherRequired ? 'The lease activates after all required upfront invoices are paid; a future start date remains reserved until then.' : 'With no upfront payment requirement, acceptance activates the lease immediately. A future start date remains reserved until it begins.'}</div>}
          <div className="form-actions"><button type="submit" className="button primary" disabled={savingApproval || !approvalRent || !approvalStartDate}>{savingApproval ? (leaseToRevise ? 'Saving changes…' : 'Preparing lease…') : leaseToRevise ? 'Save Lease Terms' : 'Approve & Send Lease'}</button><button type="button" className="button secondary" disabled={savingApproval} onClick={() => { setApprovalInquiry(null); setLeaseToRevise(null); }}>Cancel</button></div>
        </form>}
      </Modal>
    </div>
  );
};

