// Запуск: npm test   (Node.js 18+)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = JSON.parse(fs.readFileSync(path.join(root, 'data', 'database.json'), 'utf-8'));

test('база содержит все разделы', () => {
  for (const key of ['users', 'emergencyUnits', 'incidents', 'cameras', 'sensors', 'trafficSegments',
    'trafficEvents', 'streetlights', 'citizenReports', 'notifications', 'integrations', 'auditLogs']) {
    assert.ok(Array.isArray(db[key]) && db[key].length > 0, `пустой раздел: ${key}`);
  }
});

test('координаты инцидентов внутри Бишкека', () => {
  for (const i of db.incidents) {
    assert.ok(i.coords[0] > 42.7 && i.coords[0] < 43.0 && i.coords[1] > 74.4 && i.coords[1] < 74.8, i.id);
  }
});

test('все inline-обработчики onclick определены в app.js', () => {
  const app = fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf-8');
  const used = new Set([...app.matchAll(/onclick="([A-Za-z_]\w*)\(/g)].map(m => m[1]));
  for (const fn of used) {
    if (fn === 'if') continue;
    assert.ok(new RegExp(`window\\.${fn}\\s*=`).test(app) || new RegExp(`function ${fn}\\b`).test(app), `не определена: ${fn}`);
  }
});
