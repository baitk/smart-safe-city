// Smart City "Безопасный город" Data Models & Type Definitions

export type UserRole = 'admin' | 'dispatcher' | 'operator' | 'analyst' | 'citizen';

export interface User {
  id: string;
  name: string;
  role: UserRole;
  roleLabel: string;
  email: string;
  department: string;
  avatar: string;
}

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type IncidentStatus = 
  | 'new'
  | 'confirmed'
  | 'assigned'
  | 'in_progress'
  | 'checking'
  | 'resolved'
  | 'closed'
  | 'cancelled';

export type IncidentCategory =
  | 'fire'
  | 'traffic'
  | 'flooding'
  | 'lighting'
  | 'infrastructure'
  | 'emergency'
  | 'power'
  | 'ecology'
  | 'citizen'
  | 'other';

export interface IncidentComment {
  id: string;
  author: string;
  text: string;
  timestamp: string;
}

export interface IncidentHistoryItem {
  status: IncidentStatus;
  statusLabel: string;
  changedBy: string;
  timestamp: string;
  comment?: string;
}

export interface Incident {
  id: string;
  title: string;
  description: string;
  category: IncidentCategory;
  categoryLabel: string;
  severity: Severity;
  severityLabel: string;
  status: IncidentStatus;
  statusLabel: string;
  district: string;
  address: string;
  coords: [number, number]; // [lat, lng]
  source: string;
  reporterName?: string;
  reporterPhone?: string;
  assignedUnitId?: string | null;
  assignedUnitName?: string | null;
  responsibleUserId?: string | null;
  responsibleUserName?: string | null;
  createdAt: string;
  updatedAt: string;
  reactionTimeMinutes?: number | null;
  resolvedAt?: string | null;
  comments: IncidentComment[];
  history: IncidentHistoryItem[];
}

export type ServiceType = 'fire' | 'police' | 'ambulance' | 'gas' | 'utilities';
export type UnitStatus = 'ready' | 'en_route' | 'on_scene' | 'busy' | 'maintenance';

export interface EmergencyUnit {
  id: string;
  name: string;
  serviceType: ServiceType;
  serviceLabel: string;
  district: string;
  status: UnitStatus;
  vehicleNumber: string;
  crewLeader: string;
  phone: string;
  coords: [number, number];
  baseCoords: [number, number];
  assignedIncidentId: string | null;
  dispatchedAt: string | null;
}

export interface Camera {
  id: string;
  name: string;
  district: string;
  coords: [number, number];
  status: 'online' | 'offline' | 'maintenance';
  statusLabel: string;
  resolution: string;
  fps: number;
  bitrate: string;
  streamType: string;
  ptz: boolean;
  fov: number;
  angle: number;
  privacyMaskEnabled: boolean;
  lastPing: string;
  firmware: string;
  uptime: string;
}

export type SensorType = 
  | 'air_quality' 
  | 'smoke' 
  | 'flood' 
  | 'power' 
  | 'noise' 
  | 'waste' 
  | 'temperature' 
  | 'leak';

export interface Sensor {
  id: string;
  name: string;
  type: SensorType;
  typeLabel: string;
  district: string;
  coords: [number, number];
  currentValue: number;
  unit: string;
  normalMin: number;
  normalMax: number;
  warningThreshold: number;
  criticalThreshold: number;
  status: 'normal' | 'warning' | 'critical' | 'offline';
  statusLabel: string;
  batteryLevel: string;
  lastUpdated: string;
  history: number[];
}

export interface TrafficSegment {
  id: string;
  name: string;
  district: string;
  congestionScore: number; // 1-10
  speedKmH: number;
  lengthKm: number;
  status: 'normal' | 'moderate' | 'heavy' | 'critical';
  statusLabel: string;
  notes: string;
  coords: [number, number][];
}

export interface TrafficEvent {
  id: string;
  title: string;
  district: string;
  address: string;
  coords: [number, number];
  type: 'roadwork' | 'closure' | 'accident';
  typeLabel: string;
  impact: 'high' | 'medium' | 'low';
  impactLabel: string;
  detourAdvice: string;
  startDate: string;
  expectedEndDate: string;
}

export interface Streetlight {
  id: string;
  street: string;
  district: string;
  coords: [number, number];
  totalLamps: number;
  activeLamps: number;
  faultLamps: number;
  status: 'on' | 'off' | 'fault' | 'dimmed';
  statusLabel: string;
  dimmingLevel: number;
  powerKwh: number;
  energySavedKwh: number;
  lastCheckDate: string;
}

export interface CitizenReport {
  id: string;
  title: string;
  category: IncidentCategory;
  categoryLabel: string;
  district: string;
  address: string;
  coords: [number, number];
  description: string;
  applicantName: string;
  applicantPhone: string;
  submissionDate: string;
  status: 'pending_review' | 'approved' | 'in_progress' | 'resolved' | 'rejected';
  statusLabel: string;
  assignedToService?: string | null;
  resolutionNotes?: string | null;
  linkedIncidentId?: string | null;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  severity: 'critical' | 'warning' | 'info';
  timestamp: string;
  read: boolean;
  linkModule?: string;
  linkId?: string;
}

export interface Integration {
  id: string;
  name: string;
  protocol: string;
  status: 'connected' | 'demo' | 'unconfigured' | 'error';
  statusLabel: string;
  endpoint: string;
  description: string;
  authRequired: boolean;
  pingMs: number;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  userName: string;
  role: string;
  action: string;
  target: string;
  details: string;
}

export interface CitySettings {
  cityName: string;
  cityCenter: [number, number];
  defaultZoom: number;
  timezone: string;
  defaultLanguage: 'ru' | 'ky' | 'en';
  theme: 'dark' | 'light';
  emergencyNumbers: {
    fire: string;
    police: string;
    ambulance: string;
    gas: string;
    unified: string;
  };
  districts: string[];
  isDemoMode: boolean;
  version: string;
}

export interface AIDuplicateSuggestion {
  incidentId1: string;
  incidentId2: string;
  title1: string;
  title2: string;
  similarityScore: number;
  reason: string;
}

export interface AIAnomaly {
  id: string;
  type: string;
  metric: string;
  detectedAt: string;
  deviationPercent: number;
  description: string;
  recommendedAction: string;
  severity: Severity;
}

export interface AIChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: string[];
  timestamp: string;
}

export interface AppDatabase {
  settings: CitySettings;
  users: User[];
  emergencyUnits: EmergencyUnit[];
  incidents: Incident[];
  cameras: Camera[];
  sensors: Sensor[];
  trafficSegments: TrafficSegment[];
  trafficEvents: TrafficEvent[];
  streetlights: Streetlight[];
  citizenReports: CitizenReport[];
  notifications: Notification[];
  integrations: Integration[];
  auditLogs: AuditLog[];
}
