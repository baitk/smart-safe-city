-- Smart City: "Безопасный город" SQLite Database Schema
-- File: data/schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin', 'dispatcher', 'operator', 'analyst', 'citizen')),
  role_label TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  department TEXT,
  avatar TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS emergency_units (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  service_type TEXT NOT NULL,
  service_label TEXT NOT NULL,
  district TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('ready', 'en_route', 'on_scene', 'busy', 'maintenance')),
  vehicle_number TEXT,
  crew_leader TEXT,
  phone TEXT,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  base_lat REAL,
  base_lng REAL,
  assigned_incident_id TEXT,
  dispatched_at DATETIME
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  category_label TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('critical', 'high', 'medium', 'low')),
  severity_label TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('new', 'confirmed', 'assigned', 'in_progress', 'checking', 'resolved', 'closed', 'cancelled')),
  status_label TEXT NOT NULL,
  district TEXT NOT NULL,
  address TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  source TEXT NOT NULL,
  reporter_name TEXT,
  reporter_phone TEXT,
  assigned_unit_id TEXT REFERENCES emergency_units(id),
  responsible_user_id TEXT REFERENCES users(id),
  reaction_time_minutes INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME
);

CREATE TABLE IF NOT EXISTS incident_comments (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  author TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS incident_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  status_label TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  comment TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cameras (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  district TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('online', 'offline', 'maintenance')),
  status_label TEXT NOT NULL,
  resolution TEXT,
  fps INTEGER,
  bitrate TEXT,
  stream_type TEXT,
  ptz BOOLEAN DEFAULT 0,
  fov INTEGER DEFAULT 90,
  angle INTEGER DEFAULT 0,
  privacy_mask_enabled BOOLEAN DEFAULT 0,
  last_ping DATETIME,
  firmware TEXT,
  uptime TEXT
);

CREATE TABLE IF NOT EXISTS sensors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  type_label TEXT NOT NULL,
  district TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  current_value REAL NOT NULL,
  unit TEXT NOT NULL,
  normal_min REAL,
  normal_max REAL,
  warning_threshold REAL,
  critical_threshold REAL,
  status TEXT NOT NULL CHECK(status IN ('normal', 'warning', 'critical', 'offline')),
  status_label TEXT NOT NULL,
  battery_level TEXT,
  last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sensor_telemetry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sensor_id TEXT NOT NULL REFERENCES sensors(id) ON DELETE CASCADE,
  value REAL NOT NULL,
  recorded_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS traffic_segments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  district TEXT NOT NULL,
  congestion_score INTEGER NOT NULL CHECK(congestion_score BETWEEN 1 AND 10),
  speed_km_h INTEGER NOT NULL,
  length_km REAL,
  status TEXT NOT NULL,
  status_label TEXT NOT NULL,
  notes TEXT,
  polyline_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS traffic_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  district TEXT NOT NULL,
  address TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  type TEXT NOT NULL,
  type_label TEXT NOT NULL,
  impact TEXT NOT NULL,
  impact_label TEXT NOT NULL,
  detour_advice TEXT,
  start_date DATE,
  expected_end_date DATE
);

CREATE TABLE IF NOT EXISTS streetlights (
  id TEXT PRIMARY KEY,
  street TEXT NOT NULL,
  district TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  total_lamps INTEGER NOT NULL,
  active_lamps INTEGER NOT NULL,
  fault_lamps INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('on', 'off', 'fault', 'dimmed')),
  status_label TEXT NOT NULL,
  dimming_level INTEGER DEFAULT 100,
  power_kwh REAL,
  energy_saved_kwh REAL DEFAULT 0,
  last_check_date DATETIME
);

CREATE TABLE IF NOT EXISTS citizen_reports (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  category_label TEXT NOT NULL,
  district TEXT NOT NULL,
  address TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  description TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  applicant_phone TEXT,
  submission_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL CHECK(status IN ('pending_review', 'approved', 'in_progress', 'resolved', 'rejected')),
  status_label TEXT NOT NULL,
  assigned_to_service TEXT,
  resolution_notes TEXT,
  linked_incident_id TEXT REFERENCES incidents(id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('critical', 'warning', 'info')),
  timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
  is_read BOOLEAN DEFAULT 0,
  link_module TEXT,
  link_id TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
  user_name TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  details TEXT
);
