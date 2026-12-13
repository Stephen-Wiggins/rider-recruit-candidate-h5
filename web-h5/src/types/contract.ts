export type JobType = 'fulltime' | 'parttime' | 'undecided';
export type HealthCertStatus = 'none' | 'holding' | 'processing' | 'unknown';
export type CandidateStatus =
  | 'new'
  | 'collecting'
  | 'complete'
  | 'booked'
  | 'interviewed'
  | 'hired'
  | 'rejected'
  | 'handoff';
export type BookingStatus = 'booked' | 'cancelled' | 'done' | 'no_show';
export type AgentAction = 'show_stations' | 'booking_confirmed' | 'handoff' | 'end_minor';

export interface Candidate {
  id: string;
  name_token: string | null;
  phone_token: string | null;
  name_masked: string | null;
  phone_masked: string | null;
  birth_ym: string | null;
  area_text: string | null;
  job_type: JobType | null;
  has_ebike: boolean | null;
  start_text: string | null;
  experience_text: string | null;
  health_cert: HealthCertStatus;
  source_channel: string;
  station_id: string | null;
  status: CandidateStatus;
  consent_version: string;
  consent_at: string;
  retention_until: string;
  created_at: string;
  updated_at: string;
}

export interface ProgressInfo {
  done: number;
  total: number;
  fields: string[];
}

export interface PolicyCard {
  title: string;
  answer: string;
  citation: string;
  effective_date: string;
  disclaimer: string;
}

export interface Station {
  id: string;
  name: string;
  lat: number;
  lng: number;
  open_quota: number;
  distance_km: number;
  address: string;
  virtual_phone: string;
  arrival_notes: string[];
  slots: string[];
}

export interface Booking {
  id: string;
  candidate_id: string;
  station_id: string;
  station_name: string;
  slot_start: string;
  status: BookingStatus;
  address: string;
  lat: number;
  lng: number;
  virtual_phone: string;
  arrival_notes: string[];
  created_at: string;
  updated_at: string;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  created_at: string;
  quick_replies: string[];
  actions: AgentAction[];
  policy_card?: PolicyCard | null;
  stations?: Station[] | null;
  booking?: Booking | null;
}

export interface CreateSessionResponse {
  session_id: string;
  session_token: string;
  candidate: Candidate;
  progress: ProgressInfo;
  welcome_message: ChatMessageRecord;
}

export interface SessionStateResponse {
  session_id: string;
  candidate: Candidate;
  progress: ProgressInfo;
  messages: ChatMessageRecord[];
  booking: Booking | null;
}

export interface SendMessageResponse {
  reply: string;
  quick_replies: string[];
  progress: ProgressInfo;
  actions: AgentAction[];
  policy_card?: PolicyCard | null;
  stations?: Station[] | null;
  booking?: Booking | null;
  candidate: Candidate;
}

export interface HandoffResponse {
  status: 'handoff';
  ticket_id: string;
  hotline: string;
  estimated_wait_minutes: number;
  message: string;
}

export interface PrivacyMeResponse {
  candidate: Candidate;
  progress: ProgressInfo;
  booking: Booking | null;
  hotline: string;
}

export interface PrivacyWithdrawResponse {
  deleted: boolean;
  candidate_id: string;
  purged_tokens: number;
  withdrawn_at: string;
}

export interface PersistedSessionSnapshot {
  session_id: string;
  session_token: string;
  source_channel: string;
  candidate: Candidate;
  progress: ProgressInfo;
  messages: ChatMessageRecord[];
  booking: Booking | null;
  draft: string;
  updated_at: string;
}
