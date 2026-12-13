import type {
  Booking,
  CreateSessionResponse,
  HandoffResponse,
  JobType,
  HealthCertStatus,
  PrivacyMeResponse,
  PrivacyWithdrawResponse,
  SendMessageResponse,
  SessionStateResponse,
  Station,
} from '../types/contract';

export const CONSENT_VERSION = 'v2026.1';
export const HOTLINE_NUMBER = '400-000-8899';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1';

export class ApiClientError extends Error {
  code: string;
  status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  sessionToken?: string | null,
  timeoutMs = 10_000,
  expectedStatus?: number
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (sessionToken) {
    headers['X-Session-Token'] = sessionToken;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  let resp: Response;
  let text: string;
  try {
    resp = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });
    text = await resp.text();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiClientError(408, 'REQUEST_TIMEOUT', '请求超时，请检查网络后重试');
    }
    throw new ApiClientError(0, 'NETWORK_ERROR', '网络连接异常，请稍后重试');
  } finally {
    window.clearTimeout(timer);
  }
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!resp.ok || (expectedStatus !== undefined && resp.status !== expectedStatus)) {
    const errObj = (data && typeof data === 'object' ? data : {}) as {
      code?: string;
      message?: string;
    };
    throw new ApiClientError(
      resp.status,
      errObj.code || `HTTP_${resp.status}`,
      errObj.message || `服务端返回非预期状态码（HTTP ${resp.status}），请稍后重试`
    );
  }
  return data as T;
}

export function createSession(params: {
  source_channel: string;
  consent_accepted: boolean;
  consent_version: string;
  consent_at: string;
}): Promise<CreateSessionResponse> {
  return request<CreateSessionResponse>('/agent/sessions', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function fetchSessionState(
  sessionId: string,
  sessionToken: string
): Promise<SessionStateResponse> {
  return request<SessionStateResponse>(`/agent/sessions/${encodeURIComponent(sessionId)}`, {}, sessionToken);
}

export function sendMessage(
  sessionId: string,
  text: string,
  sessionToken: string
): Promise<SendMessageResponse> {
  return request<SendMessageResponse>(
    `/agent/sessions/${encodeURIComponent(sessionId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ text }),
    },
    sessionToken
  );
}

export function requestHandoff(
  sessionId: string,
  reason: string,
  sessionToken: string
): Promise<HandoffResponse> {
  return request<HandoffResponse>(
    `/agent/sessions/${encodeURIComponent(sessionId)}/handoff`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    sessionToken
  );
}

export function fetchStations(sessionToken: string, areaText?: string | null): Promise<Station[]> {
  const qs = areaText ? `?area_text=${encodeURIComponent(areaText)}` : '';
  return request<Station[]>(`/stations${qs}`, {}, sessionToken);
}

export function createBooking(
  stationId: string,
  slotStart: string,
  sessionToken: string
): Promise<Booking> {
  return request<Booking>(
    '/bookings',
    {
      method: 'POST',
      body: JSON.stringify({ station_id: stationId, slot_start: slotStart }),
    },
    sessionToken
  );
}

export function rescheduleBooking(
  bookingId: string,
  slotStart: string,
  stationId: string | undefined,
  sessionToken: string
): Promise<Booking> {
  return request<Booking>(
    `/bookings/${encodeURIComponent(bookingId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ slot_start: slotStart, station_id: stationId }),
    },
    sessionToken
  );
}

export function cancelBooking(bookingId: string, sessionToken: string): Promise<Booking> {
  return request<Booking>(
    `/bookings/${encodeURIComponent(bookingId)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
    sessionToken
  );
}

export function fetchPrivacyMe(sessionToken: string): Promise<PrivacyMeResponse> {
  return request<PrivacyMeResponse>('/privacy/me', {}, sessionToken);
}

export function updatePrivacyMe(
  payload: {
    name?: string;
    phone?: string;
    birth_ym?: string;
    area_text?: string;
    job_type?: JobType;
    has_ebike?: boolean;
    start_text?: string;
    experience_text?: string;
    health_cert?: HealthCertStatus;
  },
  sessionToken: string
): Promise<PrivacyMeResponse> {
  return request<PrivacyMeResponse>(
    '/privacy/me',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    sessionToken
  );
}

export function exportPrivacyCopy(sessionToken: string): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>('/privacy/export', {}, sessionToken);
}

export async function withdrawConsent(sessionToken: string): Promise<PrivacyWithdrawResponse> {
  const data = await request<unknown>(
    '/privacy/withdraw',
    {
      method: 'POST',
      body: JSON.stringify({ confirm: true, reason: 'candidate_self_withdraw' }),
    },
    sessionToken,
    10_000,
    200
  );
  if (!data || typeof data !== 'object' || (data as { deleted?: unknown }).deleted !== true) {
    throw new ApiClientError(200, 'INVALID_WITHDRAW_RESPONSE', '服务端未返回合法的删除确认（deleted !== true）');
  }
  return data as PrivacyWithdrawResponse;
}
