import React, { useCallback, useEffect, useState } from 'react';
import {
  HOTLINE_NUMBER,
  cancelBooking,
  createBooking,
  createSession,
  exportPrivacyCopy,
  fetchPrivacyMe,
  fetchSessionState,
  fetchStations,
  requestHandoff,
  rescheduleBooking,
  sendMessage,
  updatePrivacyMe,
  withdrawConsent,
} from './api/client';
import { AiBanner } from './components/AiBanner';
import { BookingResultView } from './components/BookingResultView';
import { ChatView } from './components/ChatView';
import { ConsentView } from './components/ConsentView';
import { PrivacyCenterView } from './components/PrivacyCenterView';
import { RejectExitView } from './components/RejectExitView';
import type {
  Booking,
  Candidate,
  ChatMessageRecord,
  HandoffResponse,
  HealthCertStatus,
  JobType,
  ProgressInfo,
  Station,
} from './types/contract';
import {
  clearAllClientData,
  loadChannel,
  loadSnapshot,
  saveChannel,
  saveSnapshot,
} from './utils/storage';

type ViewMode = 'consent' | 'reject_exit' | 'chat' | 'booking_result' | 'privacy';

function readInitialChannel(): string {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('source_channel')?.trim();
  if (fromUrl) {
    saveChannel(fromUrl);
    return fromUrl;
  }
  return loadChannel() || 'direct';
}

export const App: React.FC = () => {
  const [sourceChannel, setSourceChannel] = useState<string>(() => readInitialChannel());
  const [view, setView] = useState<ViewMode>('consent');
  const [previousView, setPreviousView] = useState<ViewMode>('chat');

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [progress, setProgress] = useState<ProgressInfo>({ done: 0, total: 7, fields: [] });
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [stations, setStations] = useState<Station[]>([]);
  const [draft, setDraft] = useState<string>('');

  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);
  const [reconnectNotice, setReconnectNotice] = useState<string | null>(null);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [handoffModal, setHandoffModal] = useState<HandoffResponse | null>(null);

  // Hydrate persisted session on mount (supports refresh & offline recovery)
  useEffect(() => {
    const snap = loadSnapshot();
    if (!snap) return;
    setSessionId(snap.session_id);
    setSessionToken(snap.session_token);
    setSourceChannel(snap.source_channel || readInitialChannel());
    setCandidate(snap.candidate);
    setProgress(snap.progress);
    setMessages(snap.messages);
    setBooking(snap.booking);
    setDraft(snap.draft || '');
    setView(snap.booking && snap.booking.status === 'booked' ? 'booking_result' : 'chat');

    if (navigator.onLine) {
      fetchSessionState(snap.session_id, snap.session_token)
        .then((remote) => {
          setCandidate(remote.candidate);
          setProgress(remote.progress);
          setMessages(remote.messages);
          setBooking(remote.booking);
        })
        .catch(() => {
          // Keep local snapshot if offline or transient error
        });
    }
  }, []);

  // Persist session snapshot whenever state updates
  useEffect(() => {
    if (!sessionId || !sessionToken || !candidate) return;
    saveSnapshot({
      session_id: sessionId,
      session_token: sessionToken,
      source_channel: sourceChannel,
      candidate,
      progress,
      messages,
      booking,
      draft,
      updated_at: new Date().toISOString(),
    });
  }, [sessionId, sessionToken, sourceChannel, candidate, progress, messages, booking, draft]);

  // Listen to browser online / offline events (AC6: 10s disconnect recovery)
  const syncAfterReconnect = useCallback(async () => {
    if (!sessionId || !sessionToken) return;
    try {
      const remote = await fetchSessionState(sessionId, sessionToken);
      setCandidate(remote.candidate);
      setProgress(remote.progress);
      setMessages(remote.messages);
      setBooking(remote.booking);
      setReconnectNotice('网络已恢复，会话记录与报名进度已自动同步，未丢失任何信息。');
    } catch {
      setReconnectNotice('网络已恢复，本地会话记录保持完整。');
    }
  }, [sessionId, sessionToken]);

  useEffect(() => {
    const onOffline = () => {
      setIsOffline(true);
      setReconnectNotice(null);
    };
    const onOnline = () => {
      setIsOffline(false);
      void syncAfterReconnect();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [syncAfterReconnect]);

  const handleAcceptConsent = async (consentVersion: string, consentAt: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await createSession({
        source_channel: sourceChannel,
        consent_accepted: true,
        consent_version: consentVersion,
        consent_at: consentAt,
      });
      setSessionId(res.session_id);
      setSessionToken(res.session_token);
      setCandidate(res.candidate);
      setProgress(res.progress);
      setMessages([res.welcome_message]);
      setBooking(null);
      setView('chat');
    } catch (e) {
      setError(e instanceof Error ? e.message : '会话创建失败，请检查网络连接');
    } finally {
      setBusy(false);
    }
  };

  const handleSendText = async (text: string) => {
    if (!sessionId || !sessionToken) return;
    setSending(true);
    setError(null);
    const optimisticUser: ChatMessageRecord = {
      id: `local_${Date.now()}`,
      role: 'user',
      text,
      created_at: new Date().toISOString(),
      quick_replies: [],
      actions: [],
    };
    setMessages((prev) => [...prev, optimisticUser]);
    setDraft('');
    try {
      const res = await sendMessage(sessionId, text, sessionToken);
      const aiRecord: ChatMessageRecord = {
        id: `ai_${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        created_at: new Date().toISOString(),
        quick_replies: res.quick_replies,
        actions: res.actions,
        policy_card: res.policy_card,
        stations: res.stations,
        booking: res.booking,
      };
      setMessages((prev) => [...prev, aiRecord]);
      setProgress(res.progress);
      setCandidate(res.candidate);
      if (res.stations && res.stations.length > 0) {
        setStations(res.stations);
      }
    } catch {
      // Revert optimistic message and restore draft so user loses nothing if offline
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      setDraft(text);
      if (!navigator.onLine) {
        setIsOffline(true);
      } else {
        setError('消息发送失败，请重试');
      }
    } finally {
      setSending(false);
    }
  };

  const handleBookSlot = async (station: Station, slotStart: string) => {
    if (!sessionToken) return;
    setBookingLoading(true);
    try {
      const bk = await createBooking(station.id, slotStart, sessionToken);
      setBooking(bk);
      if (stations.length === 0) {
        const list = await fetchStations(sessionToken, candidate?.area_text);
        setStations(list);
      }
      setCandidate((prev) => (prev ? { ...prev, status: 'booked', station_id: station.id } : prev));
      setView('booking_result');
    } catch (e) {
      setError(e instanceof Error ? e.message : '预约失败，请重试');
    } finally {
      setBookingLoading(false);
    }
  };

  const handleReschedule = async (bookingId: string, slotStart: string, stationId?: string) => {
    if (!sessionToken) return;
    setBusy(true);
    try {
      const updated = await rescheduleBooking(bookingId, slotStart, stationId, sessionToken);
      setBooking(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : '改约失败');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    if (!sessionToken) return;
    setBusy(true);
    try {
      const cancelled = await cancelBooking(bookingId, sessionToken);
      setBooking(cancelled);
    } catch (e) {
      setError(e instanceof Error ? e.message : '取消失败');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenHandoff = async () => {
    if (sessionId && sessionToken && !isOffline) {
      try {
        const res = await requestHandoff(sessionId, 'banner_or_button_click', sessionToken);
        setHandoffModal(res);
        return;
      } catch {
        // Fallback to static hotline modal if network is unavailable
      }
    }
    setHandoffModal({
      status: 'handoff',
      ticket_id: 'HOTLINE-DIRECT',
      hotline: HOTLINE_NUMBER,
      estimated_wait_minutes: 2,
      message: '已为你保留人工招聘服务通道，可直接拨打热线与招聘专员沟通。',
    });
  };

  const handleOpenPrivacy = async () => {
    if (!sessionToken) return;
    if (view !== 'privacy') {
      setPreviousView(view);
    }
    setView('privacy');
    if (!isOffline) {
      try {
        const me = await fetchPrivacyMe(sessionToken);
        setCandidate(me.candidate);
        setProgress(me.progress);
        setBooking(me.booking);
      } catch {
        // Show locally cached candidate if offline
      }
    }
  };

  const handleUpdatePrivacy = async (payload: {
    name?: string;
    phone?: string;
    birth_ym?: string;
    area_text?: string;
    job_type?: JobType;
    has_ebike?: boolean;
    start_text?: string;
    health_cert?: HealthCertStatus;
  }) => {
    if (!sessionToken) return;
    setBusy(true);
    try {
      const res = await updatePrivacyMe(payload, sessionToken);
      setCandidate(res.candidate);
      setProgress(res.progress);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCopy = async (): Promise<Record<string, unknown> | null> => {
    if (!sessionToken) return null;
    setBusy(true);
    try {
      return await exportPrivacyCopy(sessionToken);
    } finally {
      setBusy(false);
    }
  };

  const resetLocalSessionState = useCallback((bannerText: string) => {
    clearAllClientData();
    setSessionId(null);
    setSessionToken(null);
    setCandidate(null);
    setProgress({ done: 0, total: 7, fields: [] });
    setMessages([]);
    setBooking(null);
    setStations([]);
    setDraft('');
    setReconnectNotice(null);
    setWithdrawError(null);
    setNotice(bannerText);
    setView('consent');
  }, []);

  const handleWithdrawAndDelete = async () => {
    setWithdrawError(null);
    if (isOffline || !navigator.onLine) {
      setWithdrawError(
        '当前处于离线状态，无法向服务端确认撤回与删除。你的会话仍保留，请在联网后点击重试；或选择仅清空本机缓存。'
      );
      return;
    }
    if (!sessionToken) {
      setWithdrawError('当前会话令牌缺失，无法确认服务端删除，请刷新后重试或仅清空本机缓存。');
      return;
    }
    setBusy(true);
    try {
      const res = await withdrawConsent(sessionToken);
      if (res?.deleted !== true) {
        setWithdrawError('服务端未返回删除确认（deleted !== true），你的会话仍保留，请稍后重试。');
        return;
      }
      // AC4: Only wipe local state & confirm server deletion AFTER server returns deleted=true
      resetLocalSessionState(
        '服务端已确认撤回授权并删除全部档案与保险箱令牌，同时已清空本机全部缓存与会话记录。'
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : '网络或服务端异常';
      setWithdrawError(
        `服务端撤回删除失败（${msg}），服务端数据可能尚未删除，本机会话暂未清空，请重试。`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLocalClearOnly = () => {
    resetLocalSessionState(
      '仅已清空本机浏览器缓存与本地会话；由于服务端尚未确认删除，请在联网后重新核对或联系人工处理。'
    );
  };

  return (
    <div className="app-shell">
      {/* AC3: AI identity banner visible on EVERY screen */}
      <AiBanner
        hasSession={Boolean(sessionId && candidate)}
        onOpenHandoff={() => void handleOpenHandoff()}
        onOpenPrivacy={() => void handleOpenPrivacy()}
      />

      {view === 'consent' && (
        <ConsentView
          sourceChannel={sourceChannel}
          loading={busy}
          notice={notice}
          error={error}
          onAccept={(v, t) => void handleAcceptConsent(v, t)}
          onReject={() => setView('reject_exit')}
        />
      )}

      {view === 'reject_exit' && (
        <RejectExitView
          sourceChannel={sourceChannel}
          onBackToConsent={() => setView('consent')}
        />
      )}

      {view === 'chat' && (
        <ChatView
          messages={messages}
          progress={progress}
          draft={draft}
          sending={sending}
          bookingLoading={bookingLoading}
          isOffline={isOffline}
          reconnectNotice={reconnectNotice}
          activeBooking={booking}
          onDraftChange={setDraft}
          onSendText={(t) => void handleSendText(t)}
          onBookSlot={(st, slot) => void handleBookSlot(st, slot)}
          onOpenBookingResult={() => setView('booking_result')}
          onOpenHandoff={() => void handleOpenHandoff()}
        />
      )}

      {view === 'booking_result' && booking && (
        <BookingResultView
          booking={booking}
          stations={stations}
          busy={busy}
          onReschedule={(id, slot, stId) => void handleReschedule(id, slot, stId)}
          onCancel={(id) => void handleCancelBooking(id)}
          onBackToChat={() => setView('chat')}
          onOpenPrivacy={() => void handleOpenPrivacy()}
        />
      )}

      {view === 'privacy' && candidate && (
        <PrivacyCenterView
          candidate={candidate}
          busy={busy}
          withdrawError={withdrawError}
          onUpdate={handleUpdatePrivacy}
          onDownloadCopy={handleDownloadCopy}
          onWithdrawAndDelete={handleWithdrawAndDelete}
          onLocalClearOnly={handleLocalClearOnly}
          onOpenHandoff={() => void handleOpenHandoff()}
          onBack={() => {
            setWithdrawError(null);
            setView(previousView === 'booking_result' && booking ? 'booking_result' : 'chat');
          }}
        />
      )}

      {/* Handoff modal */}
      {handoffModal && (
        <div className="modal-backdrop" data-testid="handoff-modal" role="dialog" aria-modal="true">
          <div className="modal-card">
            <span className="badge badge--primary">人工招聘专员服务</span>
            <h2 className="card__title" style={{ marginTop: '0.5rem' }}>
              已发起转人工申请
            </h2>
            <p className="card__subtitle">{handoffModal.message}</p>
            <div className="kv-list" style={{ marginBottom: '0.8rem' }}>
              <div className="kv-row">
                <span className="kv-label">人工工单号</span>
                <span className="kv-value">{handoffModal.ticket_id}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">预计等待</span>
                <span className="kv-value">约 {handoffModal.estimated_wait_minutes} 分钟</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">直拨热线</span>
                <span className="kv-value">{handoffModal.hotline}</span>
              </div>
            </div>
            <div className="btn-group">
              <a
                href={`tel:${handoffModal.hotline}`}
                className="btn btn--primary btn--full"
                data-testid="handoff-call-link"
              >
                立即拨打 {handoffModal.hotline}
              </a>
              <button
                type="button"
                className="btn btn--secondary btn--full"
                data-testid="handoff-close-btn"
                onClick={() => setHandoffModal(null)}
              >
                关闭并返回
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
