import React, { useState } from 'react';
import { HOTLINE_NUMBER } from '../api/client';
import type { Candidate, HealthCertStatus, JobType } from '../types/contract';

interface PrivacyCenterViewProps {
  candidate: Candidate;
  busy: boolean;
  withdrawError: string | null;
  onUpdate: (payload: {
    name?: string;
    phone?: string;
    birth_ym?: string;
    area_text?: string;
    job_type?: JobType;
    has_ebike?: boolean;
    start_text?: string;
    health_cert?: HealthCertStatus;
  }) => Promise<void>;
  onDownloadCopy: () => Promise<Record<string, unknown> | null>;
  onWithdrawAndDelete: () => Promise<void>;
  onLocalClearOnly: () => void;
  onOpenHandoff: () => void;
  onBack: () => void;
}

const JOB_LABELS: Record<JobType, string> = {
  fulltime: '全职',
  parttime: '兼职',
  undecided: '暂未确定',
};

const HEALTH_LABELS: Record<HealthCertStatus, string> = {
  none: '暂无',
  holding: '已持有',
  processing: '办理中',
  unknown: '未填写',
};

export const PrivacyCenterView: React.FC<PrivacyCenterViewProps> = ({
  candidate,
  busy,
  withdrawError,
  onUpdate,
  onDownloadCopy,
  onWithdrawAndDelete,
  onLocalClearOnly,
  onOpenHandoff,
  onBack,
}) => {
  const [editing, setEditing] = useState(false);
  const [areaText, setAreaText] = useState(candidate.area_text || '');
  const [startText, setStartText] = useState(candidate.start_text || '');
  const [jobType, setJobType] = useState<JobType>(candidate.job_type || 'fulltime');
  const [hasEbike, setHasEbike] = useState<string>(
    candidate.has_ebike === null ? '' : candidate.has_ebike ? 'yes' : 'no'
  );
  const [healthCert, setHealthCert] = useState<HealthCertStatus>(candidate.health_cert || 'unknown');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [exportedPreview, setExportedPreview] = useState<string | null>(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdate({
      area_text: areaText.trim() || undefined,
      start_text: startText.trim() || undefined,
      job_type: jobType,
      has_ebike: hasEbike === '' ? undefined : hasEbike === 'yes',
      health_cert: healthCert,
    });
    setEditing(false);
    setFeedback('已更新你的个人信息，变更已同步到服务端。');
  };

  const handleExport = async () => {
    const data = await onDownloadCopy();
    if (!data) return;
    const jsonText = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rider-info-copy-${candidate.id.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setExportedPreview(jsonText);
    setFeedback('已生成并触发下载你的个人信息副本（JSON）。');
    window.scrollTo({ top: 0 });
  };

  return (
    <main className="page-container" data-testid="privacy-center-view">
      {feedback && (
        <div className="status-banner status-banner--online" data-testid="privacy-feedback" role="status">
          {feedback}
        </div>
      )}

      {/* 1. View masked info */}
      <section className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
          <h1 className="card__title" style={{ margin: 0 }}>
            个人信息自助中心
          </h1>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            data-testid="privacy-back-btn"
            onClick={onBack}
          >
            返回
          </button>
        </div>
        <p className="card__subtitle" style={{ marginTop: '0.35rem' }}>
          姓名与手机号仅显示脱敏掩码，原始值隔离存放在安全保险箱中。
        </p>

        <div className="kv-list" data-testid="privacy-info-list">
          <div className="kv-row">
            <span className="kv-label">姓名（掩码）</span>
            <span className="kv-value" data-testid="privacy-name">
              {candidate.name_masked || '未填写'}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">手机号（掩码）</span>
            <span className="kv-value" data-testid="privacy-phone">
              {candidate.phone_masked || '未填写'}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">出生年月</span>
            <span className="kv-value">{candidate.birth_ym || '未填写'}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">意向区域</span>
            <span className="kv-value" data-testid="privacy-area">
              {candidate.area_text || '未填写'}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">工作类型</span>
            <span className="kv-value">
              {candidate.job_type ? JOB_LABELS[candidate.job_type] : '未填写'}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">自带电动车</span>
            <span className="kv-value">
              {candidate.has_ebike === null ? '未填写' : candidate.has_ebike ? '是' : '否（可咨询租车）'}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">到岗时间</span>
            <span className="kv-value" data-testid="privacy-start">
              {candidate.start_text || '未填写'}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">健康证状态</span>
            <span className="kv-value">{HEALTH_LABELS[candidate.health_cert]}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">渠道来源</span>
            <span className="kv-value">{candidate.source_channel}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">同意版本 / 时间</span>
            <span className="kv-value">
              {candidate.consent_version} · {candidate.consent_at.slice(0, 19).replace('T', ' ')}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-label">保存到期时间</span>
            <span className="kv-value">{candidate.retention_until.slice(0, 10)}</span>
          </div>
        </div>
      </section>

      {/* 2. Correct my info */}
      <section className="card">
        <h2 className="card__title">更正我的信息</h2>
        {!editing ? (
          <button
            type="button"
            className="btn btn--secondary btn--full"
            data-testid="privacy-edit-btn"
            onClick={() => setEditing(true)}
          >
            修改区域 / 到岗时间 / 工作类型
          </button>
        ) : (
          <form className="form-grid" onSubmit={handleSave} data-testid="privacy-edit-form">
            <div className="form-field">
              <label htmlFor="edit-area">意向区域（到街道级）</label>
              <input
                id="edit-area"
                data-testid="privacy-edit-area-input"
                value={areaText}
                onChange={(e) => setAreaText(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="edit-start">最快到岗时间</label>
              <input
                id="edit-start"
                data-testid="privacy-edit-start-input"
                value={startText}
                onChange={(e) => setStartText(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="edit-job">工作类型</label>
              <select
                id="edit-job"
                value={jobType}
                onChange={(e) => setJobType(e.target.value as JobType)}
              >
                <option value="fulltime">全职</option>
                <option value="parttime">兼职</option>
                <option value="undecided">暂未确定</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="edit-ebike">是否自带电动车</label>
              <select
                id="edit-ebike"
                value={hasEbike}
                onChange={(e) => setHasEbike(e.target.value)}
              >
                <option value="">未填写</option>
                <option value="yes">自带电动车</option>
                <option value="no">暂未购车（了解租车）</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="edit-health">健康证状态</label>
              <select
                id="edit-health"
                value={healthCert}
                onChange={(e) => setHealthCert(e.target.value as HealthCertStatus)}
              >
                <option value="unknown">未填写</option>
                <option value="holding">已持有</option>
                <option value="processing">办理中</option>
                <option value="none">暂无</option>
              </select>
            </div>
            <div className="btn-row">
              <button
                type="submit"
                className="btn btn--primary btn--sm"
                data-testid="privacy-save-btn"
                disabled={busy}
              >
                保存更正
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setEditing(false)}
              >
                取消
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 3. Download data copy & 4. Withdraw + Delete & 5. Contact human */}
      <section className="card">
        <h2 className="card__title">数据副本、撤回授权与人工联系</h2>
        <div className="btn-group">
          <button
            type="button"
            className="btn btn--secondary btn--full"
            data-testid="privacy-download-btn"
            disabled={busy}
            onClick={handleExport}
          >
            下载我的信息副本（JSON）
          </button>

          {exportedPreview && (
            <pre
              data-testid="privacy-export-preview"
              style={{
                margin: 0,
                padding: '0.65rem 0.75rem',
                background: '#f0f4fa',
                border: '1px solid #d8e1ec',
                borderRadius: '0.5rem',
                fontSize: '0.75rem',
                lineHeight: 1.5,
                maxHeight: '12rem',
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {exportedPreview}
            </pre>
          )}

          {withdrawError && (
            <div className="status-banner status-banner--error" data-testid="privacy-withdraw-error" role="alert">
              <div>{withdrawError}</div>
              <div className="btn-row" style={{ marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn--danger btn--sm"
                  data-testid="privacy-withdraw-retry-btn"
                  disabled={busy}
                  onClick={onWithdrawAndDelete}
                >
                  重试服务端撤回并删除
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  data-testid="privacy-local-clear-only-btn"
                  disabled={busy}
                  onClick={onLocalClearOnly}
                >
                  仅清空本机缓存（不代表服务端已删）
                </button>
              </div>
            </div>
          )}

          {!confirmWithdraw ? (
            <button
              type="button"
              className="btn btn--danger-outline btn--full"
              data-testid="privacy-withdraw-btn"
              disabled={busy}
              onClick={() => setConfirmWithdraw(true)}
            >
              撤回授权并删除我的全部信息
            </button>
          ) : (
            <div className="consent-item" data-testid="privacy-withdraw-confirm-box">
              <strong>确认撤回授权并彻底删除？</strong>
              <div>
                删除后服务端将注销会话并清除保险箱令牌，同时立即清空本机缓存与本地聊天记录，无法恢复。
              </div>
              <div className="btn-row" style={{ marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn--danger btn--sm"
                  data-testid="privacy-withdraw-confirm-btn"
                  disabled={busy}
                  onClick={onWithdrawAndDelete}
                >
                  确认删除并清空本地数据
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => setConfirmWithdraw(false)}
                >
                  再想想
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            className="btn btn--secondary btn--full"
            data-testid="privacy-contact-human-btn"
            onClick={onOpenHandoff}
          >
            联系人工招聘专员（{HOTLINE_NUMBER}）
          </button>
        </div>
      </section>
    </main>
  );
};
