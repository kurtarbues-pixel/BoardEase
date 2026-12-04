import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, fetchAll } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { Lease } from '../../types';
import { Panel } from '../../components/Common/Panel';
import { Field } from '../../components/Common/Field';
import { LoadingState, EmptyState, ErrorState } from '../../components/Common/States';
import { formatBusinessDateTime, getTodayDateString } from '../../utils/date';
import { formatSpaceIdentifier } from '../../utils/roomTerminology';

interface RentalRoom { id: number; room_number: string; title: string; }
interface Conversation { id: number; lease_id: number; room_id: number; unread_count: number; rental_status: 'current' | 'upcoming' | 'past'; room?: RentalRoom; lease?: { room?: RentalRoom }; tenant?: { id: number; name: string }; landlord?: { id: number; name: string }; }
interface Message { id: number; sender_id: number; body: string; created_at: string; edited_at?: string | null; deleted_at?: string | null; sender?: { name: string }; }
interface Details { conversation: Conversation; messages: Message[]; }
interface Contact { key: string; lease: Lease; otherName: string; roomLabel: string; rentalStatus: 'Current Rental' | 'Past Rental' | 'Upcoming Rental'; }
interface Props { announce: (message: string, kind?: 'success' | 'error' | 'warning' | 'info') => void; initialLeaseId?: number | null; onInitialConversationHandled?: () => void; }
interface MenuPosition { top: number; left: number; }

export const MessagesPage: React.FC<Props> = ({ announce, initialLeaseId, onInitialConversationHandled }) => {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [leases, setLeases] = useState<Lease[]>([]);
  const [selected, setSelected] = useState<Details | null>(null);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingBody, setEditingBody] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [openMessageMenuId, setOpenMessageMenuId] = useState<number | null>(null);
  const [messageMenuPosition, setMessageMenuPosition] = useState<MenuPosition>({ top: 0, left: 0 });
  const sendingRef = useRef(false);
  const initialLeaseStarted = useRef<number | null>(null);
  const messageMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const messageMenuRef = useRef<HTMLDivElement | null>(null);
  const editMenuItemRef = useRef<HTMLButtonElement | null>(null);

  const loadList = useCallback(async () => {
    try {
      const [rows, leaseRows] = await Promise.all([fetchAll<Conversation>('/conversations'), fetchAll<Lease>('/leases')]);
      setConversations(rows); setLeases(leaseRows); setError('');
    } catch (err: any) { setError(err.message || 'Could not load conversations.'); }
    finally { setLoading(false); }
  }, []);
  const openConversation = useCallback(async (id: number) => {
    setOpenMessageMenuId(null);
    try { const data = await api<Details>(`/conversations/${id}`); setSelected(data); await loadList(); }
    catch (err: any) { setError(err.message || 'Could not load messages.'); }
  }, [loadList]);

  useEffect(() => { void loadList(); const timer = window.setInterval(() => { void loadList(); }, 15000); return () => window.clearInterval(timer); }, [loadList]);
  useEffect(() => {
    if (!selected) return;
    const timer = window.setInterval(() => { void api<Details>(`/conversations/${selected.conversation.id}`).then(setSelected).catch(() => undefined); }, 8000);
    return () => window.clearInterval(timer);
  }, [selected?.conversation.id]);

  const start = useCallback(async (lease: Lease) => {
    try { const data = await api<Details>(`/leases/${lease.id}/conversation`, { method: 'POST' }); setSelected(data); await loadList(); }
    catch (err: any) { announce(err.message || 'Could not start conversation.', 'error'); }
  }, [announce, loadList]);

  useEffect(() => {
    if (!initialLeaseId || loading || initialLeaseStarted.current === initialLeaseId) return;
    initialLeaseStarted.current = initialLeaseId;
    const lease = leases.find((item) => item.id === initialLeaseId && ['active', 'ended'].includes(item.status));
    if (!lease) {
      if (!error) announce('No rental conversation is available for that lease.', 'info');
      onInitialConversationHandled?.();
      return;
    }
    void start(lease).finally(() => onInitialConversationHandled?.());
  }, [initialLeaseId, loading, leases, error, start, announce, onInitialConversationHandled]);

  const sendMessage = async () => {
    if (!selected || !body.trim() || sendingRef.current) return;
    sendingRef.current = true; setSending(true);
    try { await api(`/conversations/${selected.conversation.id}/messages`, { method: 'POST', body: { body: body.trim() } }); setBody(''); await openConversation(selected.conversation.id); }
    catch (err: any) { announce(err.message || 'Message could not be sent.', 'error'); }
    finally { sendingRef.current = false; setSending(false); }
  };
  const submitMessage = (event: React.FormEvent<HTMLFormElement>) => { event.preventDefault(); void sendMessage(); };
  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault(); void sendMessage();
  };

  const contacts = useMemo<Contact[]>(() => {
    const eligible = leases.filter((lease) => ['active', 'ended'].includes(lease.status));
    const groups = new Map<string, Lease[]>();
    for (const lease of eligible) {
      const roomId = lease.room?.id ?? lease.room_id;
      const otherId = user?.role === 'tenant' ? lease.landlord?.id : lease.tenant_id;
      const key = `${roomId}:${otherId}`;
      groups.set(key, [...(groups.get(key) || []), lease]);
    }
    return [...groups.entries()].map(([key, group]) => {
      const currentDate = getTodayDateString();
      const current = group.find((lease) => lease.status === 'active' && lease.start_date <= currentDate && (!lease.end_date || lease.end_date >= currentDate));
      const upcoming = group.find((lease) => lease.status === 'active' && lease.start_date > currentDate);
      const representative = current || upcoming || [...group].sort((a, b) => b.id - a.id)[0];
      const room = representative.room;
      const landlordOrTenant = user?.role === 'tenant' ? representative.landlord : representative.tenant;
      const rentalStatus: Contact['rentalStatus'] = current ? 'Current Rental' : upcoming ? 'Upcoming Rental' : 'Past Rental';
      return {
        key, lease: representative, otherName: landlordOrTenant?.name || (user?.role === 'tenant' ? 'Landlord' : 'Tenant'),
        roomLabel: [room?.title, room?.room_number ? formatSpaceIdentifier(room.room_number) : null].filter(Boolean).join(' · ') || 'Rental room',
        rentalStatus,
      };
    }).sort((a, b) => Number(b.rentalStatus === 'Current Rental') - Number(a.rentalStatus === 'Current Rental') || a.otherName.localeCompare(b.otherName));
  }, [leases, user?.id, user?.role]);

  const otherName = (conversation: Conversation) => user?.role === 'tenant' ? conversation.landlord?.name : conversation.tenant?.name;
  const conversationRoom = (conversation: Conversation) => conversation.room || conversation.lease?.room;
  const updateLocalMessage = (message: Message) => setSelected((current) => current ? { ...current, messages: current.messages.map((item) => item.id === message.id ? message : item) } : current);
  const saveEdit = async (message: Message) => {
    if (!editingBody.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const updated = await api<Message>(`/conversations/${selected!.conversation.id}/messages/${message.id}`, { method: 'PATCH', body: { body: editingBody.trim() } });
      updateLocalMessage(updated); setEditingId(null); setEditingBody('');
    } catch (err: any) { announce(err.message || 'Message could not be edited.', 'error'); }
    finally { setSavingEdit(false); }
  };
  const deleteMessage = async (message: Message) => {
    if (!selected || !window.confirm('Delete this message? The conversation will show that it was deleted.')) return;
    try {
      const updated = await api<Message>(`/conversations/${selected.conversation.id}/messages/${message.id}`, { method: 'DELETE' });
      updateLocalMessage(updated); if (editingId === message.id) setEditingId(null);
    } catch (err: any) { announce(err.message || 'Message could not be deleted.', 'error'); }
  };

  const toggleMessageMenu = (event: React.MouseEvent<HTMLButtonElement>, messageId: number) => {
    if (openMessageMenuId === messageId) {
      setOpenMessageMenuId(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 176;
    const menuHeight = 92;
    const top = rect.bottom + menuHeight + 8 > window.innerHeight
      ? Math.max(8, rect.top - menuHeight - 8)
      : rect.bottom + 8;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    messageMenuTriggerRef.current = event.currentTarget;
    setMessageMenuPosition({ top, left });
    setOpenMessageMenuId(messageId);
  };

  useEffect(() => {
    if (openMessageMenuId === null) return;
    editMenuItemRef.current?.focus();
    const closeIfOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!messageMenuRef.current?.contains(target) && !messageMenuTriggerRef.current?.contains(target)) {
        setOpenMessageMenuId(null);
      }
    };
    const handleMenuKeys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpenMessageMenuId(null);
        messageMenuTriggerRef.current?.focus();
      }
    };
    const repositionMenu = () => {
      const rect = messageMenuTriggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuWidth = 176;
      const menuHeight = 92;
      const top = rect.bottom + menuHeight + 8 > window.innerHeight
        ? Math.max(8, rect.top - menuHeight - 8)
        : rect.bottom + 8;
      const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
      setMessageMenuPosition({ top, left });
    };
    document.addEventListener('pointerdown', closeIfOutside);
    document.addEventListener('keydown', handleMenuKeys);
    window.addEventListener('resize', repositionMenu);
    window.addEventListener('scroll', repositionMenu, true);
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside);
      document.removeEventListener('keydown', handleMenuKeys);
      window.removeEventListener('resize', repositionMenu);
      window.removeEventListener('scroll', repositionMenu, true);
    };
  }, [openMessageMenuId]);

  const closeMessageMenu = () => setOpenMessageMenuId(null);

  return <div className="feature-page messages-page">
    <div className="welcome-block"><div><h2>Messages</h2><p className="muted">One conversation per tenant and rental listing. Past rental conversations and message history stay available.</p></div></div>
    {loading ? <LoadingState /> : error ? <ErrorState error={error} retry={() => void loadList()} /> : <div className="messages-layout">
      <div className="messages-sidebar">
        <Panel title="Conversations" description="Unread counts update automatically.">
          <div className="conversation-list">
            {conversations.map((conversation) => {
              const room = conversationRoom(conversation);
              return <button type="button" key={conversation.id} className={`conversation-item ${selected?.conversation.id === conversation.id ? 'selected' : ''}`} onClick={() => void openConversation(conversation.id)}>
                <strong>{otherName(conversation) || 'Rental contact'}</strong>
                <span>{room?.title || 'Rental listing'} · {room?.room_number ? formatSpaceIdentifier(room.room_number) : 'Room'}</span>
                <small>{conversation.rental_status === 'current' ? 'Current Rental' : conversation.rental_status === 'upcoming' ? 'Upcoming Rental' : 'Past Rental'}</small>
                {conversation.unread_count > 0 && <b className="unread-count">{conversation.unread_count} unread</b>}
              </button>;
            })}
            {!conversations.length && <EmptyState message="Your conversations will appear here." />}
          </div>
        </Panel>

        {contacts.length > 0 && <Panel title="Rental contacts" description="Each tenant and listing has one conversation, whether the rental is current or past.">
          <div className="start-conversation">
            {contacts.map((contact) => {
              const contactLandlordId = contact.lease.landlord?.id ?? (user?.role === 'landlord' ? user.id : undefined);
              const existing = conversations.find((conversation) => conversation.room_id === (contact.lease.room?.id ?? contact.lease.room_id)
                && conversation.tenant?.id === contact.lease.tenant_id && conversation.landlord?.id === contactLandlordId);
              return <div className="message-contact" key={contact.key}>
                <div><strong>{contact.otherName}</strong><span>{contact.roomLabel}</span><small>{contact.rentalStatus}</small></div>
                <button type="button" className="button secondary sm" onClick={() => existing ? void openConversation(existing.id) : void start(contact.lease)}>{existing ? 'Open conversation' : 'Message'}</button>
              </div>;
            })}
          </div>
        </Panel>}
      </div>

      <Panel title={selected ? `${otherName(selected.conversation) || 'Rental conversation'} · ${conversationRoom(selected.conversation)?.title || (conversationRoom(selected.conversation)?.room_number ? formatSpaceIdentifier(conversationRoom(selected.conversation)!.room_number) : 'Room')}` : 'Message history'} description={selected ? 'Messages are saved to your rental conversation.' : 'Choose a conversation to view messages.'}>
        {selected ? <><div className="message-history" aria-live="polite">
          {selected.messages.map((message) => {
            const isMine = message.sender_id === user?.id;
            return <div key={message.id} className={`message-row ${isMine ? 'mine' : 'incoming'}`}>
              <div className={`message-bubble ${isMine ? 'mine' : ''}`}>
                <span>{message.sender?.name || 'BoardEase user'}</span>
                {editingId === message.id ? <div className="message-edit-form"><textarea value={editingBody} onChange={(event) => setEditingBody(event.target.value)} maxLength={4000} rows={3} /><div><button type="button" className="button secondary sm" onClick={() => { setEditingId(null); setEditingBody(''); }}>Cancel</button><button type="button" className="button primary sm" disabled={savingEdit || !editingBody.trim()} onClick={() => void saveEdit(message)}>{savingEdit ? 'Saving…' : 'Save'}</button></div></div> : <p>{message.body}</p>}
                <small>{formatBusinessDateTime(message.created_at)}{message.edited_at && !message.deleted_at ? ' · Edited' : ''}</small>
              </div>
              {isMine && !message.deleted_at && editingId !== message.id && <button
                type="button"
                className="message-menu-trigger"
                aria-label={`Actions for your message from ${formatBusinessDateTime(message.created_at)}`}
                aria-haspopup="menu"
                aria-expanded={openMessageMenuId === message.id}
                aria-controls={openMessageMenuId === message.id ? `message-actions-${message.id}` : undefined}
                onClick={(event) => toggleMessageMenu(event, message.id)}
                ref={openMessageMenuId === message.id ? messageMenuTriggerRef : undefined}
              ><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="4" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="10" cy="16" r="1.5"/></svg></button>}
            </div>;
          })}
          {!selected.messages.length && <EmptyState message="No messages yet. Say hello." />}
        </div><form className="message-compose" onSubmit={submitMessage}><Field label="Your message"><textarea value={body} onChange={(event) => setBody(event.target.value)} onKeyDown={handleComposerKeyDown} enterKeyHint="send" maxLength={4000} rows={2} required placeholder="Write a message…" /></Field><button type="submit" className="button primary" disabled={sending || !body.trim()}>{sending ? 'Sending…' : 'Send'}</button></form></> : <EmptyState message="Start or select a conversation to get in touch." />}
      </Panel>
    </div>}
    {openMessageMenuId !== null && selected && (() => {
      const message = selected.messages.find((item) => item.id === openMessageMenuId);
      if (!message || message.sender_id !== user?.id || message.deleted_at) return null;
      return createPortal(<div
        id={`message-actions-${message.id}`}
        className="message-actions-menu"
        role="menu"
        aria-label="Message actions"
        ref={messageMenuRef}
        style={{ top: messageMenuPosition.top, left: messageMenuPosition.left }}
        onKeyDown={(event) => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const items = Array.from(messageMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
          const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
          const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
            : (currentIndex + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
          items[nextIndex]?.focus();
        }}
      >
        <button ref={editMenuItemRef} type="button" role="menuitem" onClick={() => { closeMessageMenu(); setEditingId(message.id); setEditingBody(message.body); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 14.8V17h2.2L15.7 6.5l-2.2-2.2L3 14.8Z"/><path d="m12.7 4.7 2.2 2.2M3 17h14"/></svg><span>Edit message</span>
        </button>
        <button type="button" role="menuitem" className="message-action-delete" onClick={() => { closeMessageMenu(); void deleteMessage(message); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2m2 0-.7 10H6.7L6 6m2.5 2.5v5m3-5v5"/></svg><span>Delete message</span>
        </button>
      </div>, document.body);
    })()}
  </div>;
};
