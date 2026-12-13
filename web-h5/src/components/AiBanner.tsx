import React from 'react';

interface AiBannerProps {
  hasSession: boolean;
  onOpenHandoff: () => void;
  onOpenPrivacy: () => void;
}

export const AiBanner: React.FC<AiBannerProps> = ({
  hasSession,
  onOpenHandoff,
  onOpenPrivacy,
}) => {
  return (
    <header className="ai-banner" data-testid="ai-identity-banner" role="banner">
      <div className="ai-banner__identity">
        <span className="ai-banner__dot" aria-hidden="true" />
        <span>本服务由 AI 提供 · 可随时转人工</span>
      </div>
      <div className="ai-banner__actions">
        {hasSession && (
          <button
            type="button"
            className="banner-btn"
            data-testid="banner-privacy-btn"
            onClick={onOpenPrivacy}
          >
            个人信息自助
          </button>
        )}
        <button
          type="button"
          className="banner-btn"
          data-testid="banner-handoff-btn"
          onClick={onOpenHandoff}
        >
          转人工
        </button>
      </div>
    </header>
  );
};
