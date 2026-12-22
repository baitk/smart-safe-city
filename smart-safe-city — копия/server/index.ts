// Express + TypeScript Server for Smart Safe City
import express, { Request, Response } from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, '..', 'data', 'database.json');
const SEED_FILE = path.join(__dirname, '..', 'data', 'database.seed.json');

// Keep a pristine copy of the demo data so "reset" really restores it
if (!fs.existsSync(SEED_FILE) && fs.existsSync(DB_FILE)) {
  fs.copyFileSync(DB_FILE, SEED_FILE);
}

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, '..')));

// Helper to read database
function getDb() {
  const data = fs.readFileSync(DB_FILE, 'utf-8');
  return JSON.parse(data);
}

// Helper to save database
function saveDb(db: any) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
}

// GET /api/db
app.get('/api/db', (req: Request, res: Response) => {
  try {
    const db = getDb();
    res.json(db);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/db/reset
app.post('/api/db/reset', (req: Request, res: Response) => {
  try {
    if (fs.existsSync(SEED_FILE)) {
      fs.copyFileSync(SEED_FILE, DB_FILE);
    }
    res.json({ success: true, message: 'База данных успешно возвращена к демо-состоянию' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/db/save — replaces the whole database (used by the browser app on every change)
app.post('/api/db/save', (req: Request, res: Response) => {
  try {
    const db = req.body;
    if (!db || typeof db !== 'object' || !Array.isArray(db.incidents)) {
      return res.status(400).json({ error: 'Invalid database payload' });
    }
    saveDb(db);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/incidents
app.get('/api/incidents', (req: Request, res: Response) => {
  try {
    const db = getDb();
    res.json(db.incidents);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/incidents
app.post('/api/incidents', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const newInc = req.body;
    if (!newInc.id) {
      newInc.id = `INC-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    const now = new Date().toISOString();
    newInc.createdAt = newInc.createdAt || now;
    newInc.updatedAt = now;
    newInc.comments = newInc.comments || [];
    newInc.history = newInc.history || [
      {
        status: newInc.status || 'new',
        statusLabel: newInc.statusLabel || 'Новое',
        changedBy: 'Оператор',
        timestamp: now,
        comment: 'Первичная регистрация инцидента'
      }
    ];

    db.incidents.unshift(newInc);

    // Audit log
    db.auditLogs.unshift({
      id: `log-${Date.now()}`,
      timestamp: now,
      userName: 'Диспетчер',
      role: 'dispatcher',
      action: 'CREATE_INCIDENT',
      target: `Инцидент ${newInc.id}`,
      details: newInc.title
    });

    // Notification for critical
    if (newInc.severity === 'critical' || newInc.severity === 'high') {
      db.notifications.unshift({
        id: `notif-${Date.now()}`,
        title: `КРИТИЧЕСКИЙ ИНЦИДЕНТ: ${newInc.title}`,
        message: `${newInc.address} (${newInc.district})`,
        severity: newInc.severity,
        timestamp: now,
        read: false,
        linkModule: 'incidents',
        linkId: newInc.id
      });
    }

    saveDb(db);
    res.status(201).json(newInc);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/incidents/:id
app.put('/api/incidents/:id', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const index = db.incidents.findIndex((i: any) => i.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Incident not found' });
    }
    db.incidents[index] = {
      ...db.incidents[index],
      ...req.body,
      updatedAt: new Date().toISOString()
    };
    saveDb(db);
    res.json(db.incidents[index]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai/chat
app.post('/api/ai/chat', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const query = (req.body.query || '').toLowerCase();
    let text = 'Я анализирую ситуацию в городе по текущим данным базы. ';
    const citations: string[] = [];

    if (query.includes('критическ') || query.includes('critical')) {
      const crits = db.incidents.filter((i: any) => i.severity === 'critical' && i.status !== 'closed');
      text = `В настоящий момент зафиксировано ${crits.length} активных критических инцидентов: `;
      crits.forEach((c: any) => {
        text += `• [${c.id}] ${c.title} (${c.address}); `;
        citations.push(c.id);
      });
    } else if (query.includes('район') || query.includes('статистик')) {
      const counts: Record<string, number> = {};
      db.incidents.forEach((i: any) => {
        counts[i.district] = (counts[i.district] || 0) + 1;
      });
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      text = `Больше всего инцидентов зарегистрировано в районе «${top[0]}» (${top[1]} событий). Всего по городу: ${db.incidents.length}.`;
      citations.push('Сводка по районам');
    } else if (query.includes('датчик') || query.includes('sensor')) {
      const warns = db.sensors.filter((s: any) => s.status === 'warning' || s.status === 'critical');
      text = `Требуют внимания ${warns.length} датчиков: `;
      warns.forEach((s: any) => {
        text += `• ${s.name} (${s.currentValue} ${s.unit}, статус: ${s.statusLabel}); `;
        citations.push(s.id);
      });
    } else {
      text = `Городская обстановка: ${db.incidents.length} инцидентов, камер онлайн ${db.cameras.filter((c: any) => c.status === 'online').length} из ${db.cameras.length}. Среднее время реакции оперативных служб: 6.8 мин.`;
      citations.push('Общая сводка Ситуационного центра');
    }

    res.json({
      id: `ai-msg-${Date.now()}`,
      role: 'assistant',
      text,
      citations,
      timestamp: new Date().toISOString()
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Ситуационный центр «Безопасный город» запущен: http://localhost:${PORT}`);
});
