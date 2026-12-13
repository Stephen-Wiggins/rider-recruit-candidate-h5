import React, { useState } from 'react';
import type { Booking, Station } from '../types/contract';

function formatSlotFull(slotIso: string): string {
  const m = slotIso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!m) return slotIso;
  return `${m[1]} ${m[2]}`;
}

interface BookingResultViewProps {
  booking: Booking;
  stations: Station[];
  busy: boolean;
  onReschedule: (bookingId: string, slotStart: string, stationId?: string) => void;
  onCancel: (bookingId: string) => void;
  onBackToChat: () => void;
  onOpenPrivacy: () => void;
}

export const BookingResultView: React.FC<BookingResultViewProps> = ({
  booking,
  stations,
  busy,
  onReschedule,
  onCancel,
  onBackToChat,
  onOpenPrivacy,
}) => {
  const [showReschedule, setShowReschedule] = useState(false);
  const [showNavInfo, setShowNavInfo] = useState(false);

  const currentStation = stations.find((s) => s.id === booking.station_id);
  const candidateSlots = currentStation?.slots ?? [];

  return (
    <main className="page-container" data-testid="booking-result-view">
      <section className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
          <h1 className="card__title" style={{ margin: 0 }}>
            {booking.status === 'booked' ? '面试预约已确认' : '预约状态更新'}
          </h1>
          <span
            className={`badge ${booking.status === 'booked' ? 'badge--success' : 'badge--warn'}`}
            data-testid="booking-status-badge"
          >
            {booking.status === 'booked' ? '已预约' : '已取消'}
          </span>
        </div>
        <p className="card__subtitle" style={{ marginTop: '0.35rem' }}>
          预约编号：<span data-testid="booking-id">{booking.id}</span>
        </p>

        <div className="kv-list">
          <div className="kv-row">
            <span className="kv-label">预约站点</span>
            <span className="kv-value" data-testid="booking-station-name">
              {booking.station_name}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">面试时间</span>
            <span className="kv-value" data-testid="booking-slot-start">
              {formatSlotFull(booking.slot_start)}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">站点地址</span>
            <span className="kv-value">{booking.address}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">站长虚拟号</span>
            <span className="kv-value">{booking.virtual_phone}</span>
          </div>
        </div>

        <div className="btn-row" style={{ marginTop: '0.85rem' }}>
          <a
            href={`tel:${booking.virtual_phone}`}
            className="btn btn--primary btn--sm"
            data-testid="booking-call-virtual-btn"
          >
            拨打站长虚拟号
          </a>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid="booking-nav-btn"
            onClick={() => setShowNavInfo((v) => !v)}
          >
            一键导航
          </button>
          {booking.status === 'booked' && (
            <>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                data-testid="booking-reschedule-toggle-btn"
                disabled={busy}
                onClick={() => setShowReschedule((v) => !v)}
              >
                改约时段
              </button>
              <button
                type="button"
                className="btn btn--danger-outline btn--sm"
                data-testid="booking-cancel-btn"
                disabled={busy}
                onClick={() => onCancel(booking.id)}
              >
                取消预约
              </button>
            </>
          )}
        </div>

        {showNavInfo && (
          <div className="consent-item" style={{ marginTop: '0.7rem' }} data-testid="booking-nav-panel">
            <strong>导航信息（合成示范坐标）</strong>
            <div>目的地：{booking.station_name}（{booking.address}）</div>
            <div>
              坐标：{booking.lat.toFixed(4)}, {booking.lng.toFixed(4)}
            </div>
          </div>
        )}

        {showReschedule && booking.status === 'booked' && (
          <div className="consent-item" style={{ marginTop: '0.7rem' }} data-testid="reschedule-panel">
            <strong>选择新的可约时段：</strong>
            <div className="slot-grid" style={{ marginTop: '0.45rem' }}>
              {candidateSlots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  className={`slot-btn ${slot === booking.slot_start ? 'slot-btn--active' : ''}`}
                  data-testid={`reschedule-slot-${slot}`}
                  disabled={busy || slot === booking.slot_start}
                  onClick={() => {
                    onReschedule(booking.id, slot, booking.station_id);
                    setShowReschedule(false);
                  }}
                >
                  {formatSlotFull(slot)}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="card__title">到站须知</h2>
        <ul className="notes-list" data-testid="arrival-notes-list">
          {booking.arrival_notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </section>

      <div className="btn-row">
        <button
          type="button"
          className="btn btn--secondary btn--full"
          data-testid="booking-back-chat-btn"
          onClick={onBackToChat}
        >
          返回对话页继续咨询
        </button>
        <button
          type="button"
          className="btn btn--secondary btn--full"
          data-testid="booking-open-privacy-btn"
          onClick={onOpenPrivacy}
        >
          管理我的个人信息
        </button>
      </div>
    </main>
  );
};
