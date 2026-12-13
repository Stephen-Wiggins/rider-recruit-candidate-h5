import React, { useState } from 'react';
import { CONSENT_VERSION } from '../api/client';

interface ConsentViewProps {
  sourceChannel: string;
  loading: boolean;
  notice?: string | null;
  error?: string | null;
  onAccept: (consentVersion: string, consentAt: string) => void;
  onReject: () => void;
}

export const ConsentView: React.FC<ConsentViewProps> = ({
  sourceChannel,
  loading,
  notice,
  error,
  onAccept,
  onReject,
}) => {
  const [checked, setChecked] = useState(false);

  const handleStart = () => {
    if (!checked || loading) return;
    onAccept(CONSENT_VERSION, new Date().toISOString());
  };

  return (
    <main className="page-container" data-testid="consent-view">
      {notice && (
        <div className="status-banner status-banner--info" data-testid="consent-notice" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="status-banner status-banner--error" role="alert">
          {error}
        </div>
      )}

      <section className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.5rem' }}>
          <span className="badge badge--primary" data-testid="source-channel-badge">
            渠道来源：{sourceChannel}
          </span>
          <span className="badge badge--success" data-testid="consent-version-badge">
            告知版本：{CONSENT_VERSION}
          </span>
        </div>

        <h1 className="card__title">骑手招聘个人信息收集与使用告知</h1>
        <p className="card__subtitle">
          开始 AI 报名对话前，请花 20 秒阅读以下最小必要收集说明：
        </p>

        <div className="consent-list">
          <div className="consent-item">
            <strong>1. 我们收集什么（仅 7 项必要信息）</strong>
            姓名、联系手机号、出生年月（核验满 18 周岁）、意向跑单区域（到街道级）、工作类型（全职/兼职）、是否自带电动车、最快到岗时间。
          </div>
          <div className="consent-item">
            <strong>2. 我们不收集什么</strong>
            不收集银行卡号、详细门牌家庭住址、身份证正反面照片、生物识别等与初筛无关的敏感信息。
          </div>
          <div className="consent-item">
            <strong>3. 使用用途与保护方式</strong>
            仅用于骑手岗位初筛、政策问答与就近站点面试预约；姓名与手机号加密存入独立保险箱，送入 AI 模型前自动脱敏；录用与淘汰始终由人工招聘专员确认。
          </div>
          <div className="consent-item">
            <strong>4. 保存期限</strong>
            自勾选同意之日起保存 180 天，期满自动脱敏归档或删除。
          </div>
          <div className="consent-item">
            <strong>5. 你的权利</strong>
            你随时可以在「个人信息自助」中查看、更正信息、下载信息副本、撤回授权并彻底删除数据，或随时点击顶部「转人工」改由人工服务。
          </div>
        </div>

        <label className="consent-checkbox" htmlFor="consent-agree-checkbox">
          <input
            id="consent-agree-checkbox"
            data-testid="consent-checkbox"
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
          />
          <span>
            我已阅读并同意《骑手招聘个人信息收集与使用告知》（版本 {CONSENT_VERSION}），同意按上述最小必要范围处理我的报名信息。
          </span>
        </label>

        <div className="btn-group">
          <button
            type="button"
            className="btn btn--primary btn--full"
            data-testid="consent-start-btn"
            disabled={!checked || loading}
            onClick={handleStart}
          >
            {loading ? '正在创建安全会话...' : '同意并开始 AI 报名'}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--full"
            data-testid="consent-reject-btn"
            disabled={loading}
            onClick={onReject}
          >
            不同意，改用人工电话咨询
          </button>
        </div>
      </section>
    </main>
  );
};
