import React, { useRef, useState } from 'react';
import type {
  Booking,
  ChatMessageRecord,
  ProgressInfo,
  Station,
} from '../types/contract';

const ALL_SEVEN_FIELDS = [
  '姓名',
  '手机号',
  '出生年月',
  '意向区域',
  '工作类型',
  '电动车',
  '到岗时间',
];

function formatSlot(slotIso: string): string {
  const m = slotIso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!m) return slotIso;
  return `${m[1].slice(5)} ${m[2]}`;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

interface ChatViewProps {
  messages: ChatMessageRecord[];
  progress: ProgressInfo;
  draft: string;
  sending: boolean;
  bookingLoading: boolean;
  isOffline: boolean;
  reconnectNotice: string | null;
  activeBooking: Booking | null;
  onDraftChange: (val: string) => void;
  onSendText: (text: string) => void;
  onBookSlot: (station: Station, slotStart: string) => void;
  onOpenBookingResult: () => void;
  onOpenHandoff: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  progress,
  draft,
  sending,
  bookingLoading,
  isOffline,
  reconnectNotice,
  activeBooking,
  onDraftChange,
  onSendText,
  onBookSlot,
  onOpenBookingResult,
  onOpenHandoff,
}) => {
  const [selectedSlots, setSelectedSlots] = useState<Record<string, string>>({});
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const quickReplies = lastAssistant?.quick_replies ?? [];
  const pct = Math.min(100, Math.round((progress.done / Math.max(1, progress.total)) * 100));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || sending || isOffline) return;
    onSendText(cleaned);
  };

  const handleVoiceClick = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceNotice('当前环境不支持语音转文字，已自动回退为文字输入。');
      inputRef.current?.focus();
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.lang = 'zh-CN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setVoiceListening(true);
      setVoiceNotice('正在聆听你的语音，请直接说话...');
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
        if (transcript) {
          onDraftChange(draft ? `${draft} ${transcript}` : transcript);
          setVoiceNotice(`已识别语音：「${transcript}」，确认后点击发送。`);
        } else {
          setVoiceNotice('未识别到清晰语音，已回退为文字输入。');
          inputRef.current?.focus();
        }
      };
      rec.onerror = () => {
        setVoiceListening(false);
        setVoiceNotice('语音识别失败或麦克风不可用，已自动回退为文字输入。');
        inputRef.current?.focus();
      };
      rec.onend = () => {
        setVoiceListening(false);
      };
      rec.start();
    } catch {
      setVoiceListening(false);
      setVoiceNotice('语音输入初始化失败，已自动回退为文字输入。');
      inputRef.current?.focus();
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }} data-testid="chat-view">
      <div className="chat-shell">
        {/* Progress tracker */}
        <section className="progress-bar-card" data-testid="progress-card" aria-label="报名进度">
          <div className="progress-header">
            <span data-testid="progress-text">
              报名进度：{progress.done}/{progress.total}
            </span>
            {activeBooking && activeBooking.status === 'booked' && (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                data-testid="view-booking-result-btn"
                onClick={onOpenBookingResult}
              >
                查看预约单
              </button>
            )}
          </div>
          <div className="progress-track" role="progressbar" aria-valuenow={progress.done} aria-valuemin={0} aria-valuemax={progress.total}>
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <div className="field-chips" data-testid="progress-chips">
            {ALL_SEVEN_FIELDS.map((field) => {
              const done = progress.fields.includes(field);
              return (
                <span key={field} className={`chip ${done ? 'chip--done' : ''}`}>
                  {done ? `✓ ${field}` : field}
                </span>
              );
            })}
          </div>
        </section>

        {/* Network offline / reconnect status */}
        {isOffline && (
          <div className="status-banner status-banner--offline" data-testid="offline-banner" role="alert">
            网络已断开，当前会话与进度已本地保护，联网后将自动恢复同步。
          </div>
        )}
        {!isOffline && reconnectNotice && (
          <div className="status-banner status-banner--online" data-testid="reconnect-banner" role="status">
            {reconnectNotice}
          </div>
        )}

        {/* Messages stream */}
        <main className="chat-messages" data-testid="chat-messages">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`msg-row ${msg.role === 'user' ? 'msg-row--user' : 'msg-row--assistant'}`}
            >
              <div
                className={`bubble ${msg.role === 'user' ? 'bubble--user' : 'bubble--assistant'}`}
                data-testid={msg.role === 'user' ? 'user-bubble' : 'assistant-bubble'}
              >
                {msg.text}
              </div>

              {/* Policy answer card */}
              {msg.policy_card && (
                <article className="policy-card" data-testid="policy-card">
                  <div className="policy-card__header">
                    <span className="policy-card__title">{msg.policy_card.title}</span>
                    <span className="policy-card__citation" data-testid="policy-citation">
                      出处：{msg.policy_card.citation}
                    </span>
                  </div>
                  <p className="policy-card__body">{msg.policy_card.answer}</p>
                  <p className="policy-card__disclaimer" data-testid="policy-disclaimer">
                    {msg.policy_card.disclaimer}
                  </p>
                </article>
              )}

              {/* Station recommendation cards */}
              {msg.stations && msg.stations.length > 0 && (
                <div className="station-list" data-testid="station-list">
                  {msg.stations.map((st) => {
                    const chosen = selectedSlots[st.id] || st.slots[0];
                    return (
                      <article key={st.id} className="station-card" data-testid={`station-card-${st.id}`}>
                        <div className="station-card__top">
                          <span className="station-card__name">{st.name}</span>
                          <span className="badge badge--success">在招 {st.open_quota} 人</span>
                        </div>
                        <div className="station-card__meta">
                          <span>距你 {st.distance_km} km</span>
                          <span>·</span>
                          <span>{st.address}</span>
                        </div>
                        <div className="slot-grid" role="group" aria-label={`${st.name} 可约时段`}>
                          {st.slots.map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              className={`slot-btn ${chosen === slot ? 'slot-btn--active' : ''}`}
                              data-testid={`slot-${st.id}-${slot}`}
                              onClick={() =>
                                setSelectedSlots((prev) => ({ ...prev, [st.id]: slot }))
                              }
                            >
                              {formatSlot(slot)}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm btn--full"
                          data-testid={`book-station-${st.id}`}
                          disabled={bookingLoading || isOffline}
                          onClick={() => onBookSlot(st, chosen)}
                        >
                          {bookingLoading ? '正在预约...' : `预约面试（${formatSlot(chosen)}）`}
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </main>
      </div>

      {/* Composer */}
      <footer className="composer">
        {voiceNotice && (
          <div className="status-banner status-banner--info" data-testid="voice-fallback-notice" role="status">
            {voiceNotice}
          </div>
        )}

        {quickReplies.length > 0 && (
          <div className="quick-replies" data-testid="quick-replies">
            {quickReplies.map((qr) => (
              <button
                key={qr}
                type="button"
                className="quick-btn"
                disabled={sending || isOffline}
                onClick={() => onSendText(qr)}
              >
                {qr}
              </button>
            ))}
          </div>
        )}

        <form className="composer-row" onSubmit={handleSubmit}>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid="voice-input-btn"
            disabled={isOffline}
            onClick={handleVoiceClick}
          >
            {voiceListening ? '聆听中...' : '语音'}
          </button>
          <input
            ref={inputRef}
            type="text"
            className="composer-input"
            data-testid="chat-input"
            placeholder={isOffline ? '离线状态，内容已暂存本地...' : '输入回答、咨询政策或点击上方快捷选项'}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            aria-label="聊天输入框"
          />
          <button
            type="submit"
            className="btn btn--primary btn--sm"
            data-testid="chat-send-btn"
            disabled={!draft.trim() || sending || isOffline}
          >
            {sending ? '发送中' : '发送'}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid="chat-handoff-btn"
            onClick={onOpenHandoff}
          >
            转人工
          </button>
        </form>
      </footer>
    </div>
  );
};
