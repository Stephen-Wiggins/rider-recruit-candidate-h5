import React from 'react';
import { HOTLINE_NUMBER } from '../api/client';

interface RejectExitViewProps {
  sourceChannel: string;
  onBackToConsent: () => void;
}

export const RejectExitView: React.FC<RejectExitViewProps> = ({
  sourceChannel,
  onBackToConsent,
}) => {
  return (
    <main className="page-container" data-testid="reject-exit-view">
      <section className="card">
        <span className="badge badge--warn">未授权 · 已为你保留人工咨询通道</span>
        <h1 className="card__title" style={{ marginTop: '0.5rem' }}>
          人工电话咨询与报名入口
        </h1>
        <p className="card__subtitle">
          你已选择不同意在线 AI 信息收集，我们未收集或保存你的任何个人信息。你可直接致电人工招聘热线完成咨询或预约到站面试。
        </p>

        <div className="consent-item" style={{ marginBottom: '0.85rem' }}>
          <strong>招聘人工服务热线</strong>
          <div>服务时间：每日 09:00 - 21:00</div>
          <div>来电渠道标识：{sourceChannel}</div>
          <div style={{ fontSize: '1.1rem', fontWeight: 700, marginTop: '0.25rem' }}>
            {HOTLINE_NUMBER}
          </div>
        </div>

        <div className="btn-group">
          <a
            href={`tel:${HOTLINE_NUMBER}`}
            className="btn btn--primary btn--full"
            data-testid="reject-call-hotline-link"
          >
            一键拨打人工招聘热线 {HOTLINE_NUMBER}
          </a>
          <button
            type="button"
            className="btn btn--secondary btn--full"
            data-testid="reject-back-consent-btn"
            onClick={onBackToConsent}
          >
            返回重新查看告知同意书
          </button>
        </div>
      </section>
    </main>
  );
};
