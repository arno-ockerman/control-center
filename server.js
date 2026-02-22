import express from 'express';
import cors from 'cors';
import { readFileSync, writeFileSync, existsSync, mkdirSync, promises as fsp } from 'fs';
import { join, dirname, resolve, extname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

// Config
const PORT = process.env.PORT || 3333;
const HOST = process.env.HOST || '0.0.0.0';
const TASKS_FILE = join(__dirname, 'tasks.json');
const PKB_URL = process.env.PKB_URL || 'http://localhost:3335';
const CONTENT_DIR = process.env.CONTENT_DIR || join(__dirname, '..', 'content');

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

// Ensure public directory exists
if (!existsSync(join(__dirname, 'public'))) {
  mkdirSync(join(__dirname, 'public'));
}

function safeResolveWithin(rootDir, relPath) {
  const absPath = resolve(rootDir, relPath);
  const rootWithSep = rootDir.endsWith('/') ? rootDir : `${rootDir}/`;
  if (!absPath.startsWith(rootWithSep)) return null;
  return absPath;
}

function isSafeMdFilename(filename) {
  if (!filename) return false;
  if (filename.includes('/') || filename.includes('\\')) return false;
  if (filename.includes('\0')) return false;
  if (filename.includes('..')) return false;
  if (!filename.toLowerCase().endsWith('.md')) return false;
  // Allow spaces + common punctuation in filenames, but avoid exotic/path-like chars.
  return /^[a-zA-Z0-9._ -]+\.md$/i.test(filename);
}

async function readFileLimitedUtf8(filePath, maxBytes = 64 * 1024) {
  const fileHandle = await fsp.open(filePath, 'r');
  try {
    const { size } = await fileHandle.stat();
    const bytesToRead = Math.min(size, maxBytes);
    const buffer = Buffer.alloc(bytesToRead);
    const { bytesRead } = await fileHandle.read(buffer, 0, bytesToRead, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await fileHandle.close();
  }
}

function stripFrontMatter(md) {
  const trimmed = md.startsWith('---') ? md : md.replace(/^\uFEFF/, '');
  if (!trimmed.startsWith('---')) return md;
  const end = trimmed.indexOf('\n---', 3);
  if (end === -1) return md;
  const after = trimmed.indexOf('\n', end + 4);
  return after === -1 ? '' : trimmed.slice(after + 1);
}

function detectStatus(md) {
  const text = md.toLowerCase();
  // Quick frontmatter status: status: draft|ready|posted|published
  const fm = md.startsWith('---') ? md.slice(0, md.indexOf('\n---', 3) + 4) : '';
  const fmMatch = fm.match(/^\s*status\s*:\s*(draft|ready|posted|published)\s*$/im);
  if (fmMatch) {
    const v = fmMatch[1].toLowerCase();
    if (v === 'published') return 'posted';
    return v;
  }

  const statusLine = text.match(/^\s*\*\*status:\*\*\s*(.+)\s*$/im) || text.match(/^\s*status\s*:\s*(.+)\s*$/im);
  const statusValue = statusLine?.[1] || '';

  if (statusValue.includes('posted') || statusValue.includes('published') || statusValue.includes('gepost')) return 'posted';
  if (statusValue.includes('ready') || statusValue.includes('klaar') || statusValue.includes('execute')) return 'ready';
  if (statusValue.includes('draft') || statusValue.includes('wip') || statusValue.includes('concept')) return 'draft';

  // Heuristic fallback
  if (text.includes('✅ ready') || text.includes('ready to execute')) return 'ready';
  return 'draft';
}

function buildPreview(md, maxLines = 6) {
  const body = stripFrontMatter(md);
  const lines = body
    .split('\n')
    .map(l => l.trimEnd())
    .filter(l => l.trim().length > 0)
    .slice(0, maxLines);
  return lines.join('\n');
}

// Load tasks
function loadTasks() {
  const data = readFileSync(TASKS_FILE, 'utf-8');
  return JSON.parse(data);
}

// Save tasks
function saveTasks(tasks) {
  tasks.lastUpdated = new Date().toISOString();
  writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2));
}

// Notify Jarvis via file (will be picked up by heartbeat)
function notifyJarvis(message) {
  try {
    const notifFile = '/home/node/.openclaw/workspace/agency/notifications.txt';
    const timestamp = new Date().toISOString();
    const notification = `[${timestamp}] ${message}\n\n`;
    
    // Append to notifications file
    const existingContent = existsSync(notifFile) ? readFileSync(notifFile, 'utf-8') : '';
    writeFileSync(notifFile, notification + existingContent);
    
    console.log('📬 Notification queued for Jarvis:', message.split('\n')[0]);
  } catch (error) {
    console.error('Failed to notify Jarvis:', error.message);
  }
}

// Time ago helper
function timeAgo(date) {
  const seconds = Math.floor((new Date() - new Date(date)) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// Google OAuth Callback
app.get('/auth/google/callback', async (req, res) => {
  const code = req.query.code;
  
  if (!code) {
    return res.status(400).send('No authorization code received');
  }
  
  try {
    // Load env
    const envPath = '/home/node/.openclaw/workspace/.env.google';
    const envContent = readFileSync(envPath, 'utf-8');
    const env = {};
    envContent.split('\n').forEach(line => {
      const match = line.match(/^([^=]+)=(.*)$/);
      if (match) env[match[1]] = match[2];
    });
    
    // Exchange code for tokens
    const { google } = await import('googleapis');
    const oauth2Client = new google.auth.OAuth2(
      env.GOOGLE_CLIENT_ID,
      env.GOOGLE_CLIENT_SECRET,
      env.GOOGLE_REDIRECT_URI
    );
    
    const { tokens } = await oauth2Client.getToken(code);
    
    // Save tokens
    const tokenDir = '/home/node/.openclaw/workspace/tokens/google';
    if (!existsSync(tokenDir)) {
      mkdirSync(tokenDir, { recursive: true });
    }
    writeFileSync(join(tokenDir, 'token.json'), JSON.stringify(tokens, null, 2));
    
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Google Authentication Successful</title>
        <style>
          body { font-family: 'Inter', sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: #0a0a0a; color: #fff; }
          .container { text-align: center; }
          .success { color: #78BE20; font-size: 80px; margin-bottom: 20px; }
          h1 { color: #78BE20; font-family: 'Bebas Neue', sans-serif; font-size: 48px; letter-spacing: 2px; }
          p { color: #888; font-size: 18px; }
          .back-btn { margin-top: 30px; padding: 15px 30px; background: #78BE20; color: #000; text-decoration: none; border-radius: 10px; font-weight: bold; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="success">✓</div>
          <h1>GOOGLE CONNECTED!</h1>
          <p>Je Google account is succesvol gekoppeld.</p>
          <p>Drive, Gmail en Calendar zijn nu beschikbaar.</p>
          <a href="/" class="back-btn">Terug naar Dashboard</a>
        </div>
      </body>
      </html>
    `);
    
    console.log('✅ Google OAuth successful - tokens saved');
    
  } catch (error) {
    console.error('OAuth error:', error);
    res.status(500).send(`
      <h1>Authentication Failed</h1>
      <p>Error: ${error.message}</p>
      <p>Please try again.</p>
    `);
  }
});

// Generate Google Auth URL
app.get('/auth/google', async (req, res) => {
  try {
    const envPath = '/home/node/.openclaw/workspace/.env.google';
    const envContent = readFileSync(envPath, 'utf-8');
    const env = {};
    envContent.split('\n').forEach(line => {
      const match = line.match(/^([^=]+)=(.*)$/);
      if (match) env[match[1]] = match[2];
    });
    
    const { google } = await import('googleapis');
    const oauth2Client = new google.auth.OAuth2(
      env.GOOGLE_CLIENT_ID,
      env.GOOGLE_CLIENT_SECRET,
      env.GOOGLE_REDIRECT_URI
    );
    
    const authUrl = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: env.GOOGLE_SCOPES?.split(',') || [
        'https://www.googleapis.com/auth/drive.readonly',
        'https://www.googleapis.com/auth/gmail.modify',
        'https://www.googleapis.com/auth/calendar'
      ],
      prompt: 'consent',
      redirect_uri: env.GOOGLE_REDIRECT_URI  // Explicit redirect_uri fix
    });
    
    res.redirect(authUrl);
  } catch (error) {
    res.status(500).send('Error generating auth URL: ' + error.message);
  }
});

// Check Google Auth Status
app.get('/api/google/status', (req, res) => {
  const tokenPath = '/home/node/.openclaw/workspace/tokens/google/token.json';
  const authenticated = existsSync(tokenPath);
  
  res.json({
    authenticated,
    message: authenticated ? 'Google Workspace connected' : 'Not connected - visit /auth/google to connect'
  });
});

// API Routes

// Get all tasks
app.get('/api/tasks', (req, res) => {
  try {
    const tasks = loadTasks();
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get specific task
app.get('/api/tasks/:id', (req, res) => {
  try {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === req.params.id);
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }
    res.json(task);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Move task to different column
app.post('/api/tasks/:id/move', (req, res) => {
  try {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === req.params.id);
    
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const { column } = req.body;
    const validColumns = tasks.columns.map(c => c.id);
    
    if (!validColumns.includes(column)) {
      return res.status(400).json({ error: `Invalid column. Valid: ${validColumns.join(', ')}` });
    }

    task.column = column;
    task.updated = new Date().toISOString();
    
    saveTasks(tasks);
    
    res.json({ success: true, task });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update task progress
app.post('/api/tasks/:id/progress', (req, res) => {
  try {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === req.params.id);
    
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const { progress } = req.body;
    task.progress = Math.min(100, Math.max(0, progress));
    task.updated = new Date().toISOString();
    
    saveTasks(tasks);
    
    res.json({ success: true, task });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Request approval
app.post('/api/tasks/:id/request-approval', (req, res) => {
  try {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === req.params.id);
    
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const { notes } = req.body;
    
    task.column = 'approval-requested';
    task.approval = {
      status: 'pending',
      requestedAt: new Date().toISOString(),
      requestedBy: 'jarvis',
      notes: notes || 'Ready for approval'
    };
    task.updated = new Date().toISOString();
    
    // Add to approvals list
    const approvalId = `approval-${Date.now()}`;
    tasks.approvals.push({
      id: approvalId,
      taskId: task.id,
      title: task.title,
      type: 'deploy',
      status: 'pending',
      requestedBy: 'jarvis',
      requestedAt: new Date().toISOString(),
      priority: task.priority,
      details: notes || task.description
    });
    
    saveTasks(tasks);
    
    res.json({ success: true, task, approvalId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Approve task
app.post('/api/approvals/:id/approve', (req, res) => {
  try {
    const tasks = loadTasks();
    const approval = tasks.approvals.find(a => a.id === req.params.id);
    
    if (!approval) {
      return res.status(404).json({ error: 'Approval not found' });
    }

    approval.status = 'approved';
    approval.approvedAt = new Date().toISOString();
    approval.approvedBy = 'arno';
    
    if (approval.taskId) {
      const task = tasks.tasks.find(t => t.id === approval.taskId);
      if (task) {
        task.column = 'done';
        task.approval.status = 'approved';
        task.updated = new Date().toISOString();
      }
    }
    
    saveTasks(tasks);
    
    res.json({ success: true, approval });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Reject/Request changes
app.post('/api/approvals/:id/reject', (req, res) => {
  try {
    const tasks = loadTasks();
    const approval = tasks.approvals.find(a => a.id === req.params.id);
    
    if (!approval) {
      return res.status(404).json({ error: 'Approval not found' });
    }

    const { reason } = req.body;
    
    approval.status = 'rejected';
    approval.rejectedAt = new Date().toISOString();
    approval.rejectedBy = 'arno';
    approval.rejectionReason = reason;
    
    if (approval.taskId) {
      const task = tasks.tasks.find(t => t.id === approval.taskId);
      if (task) {
        task.column = 'in-progress';
        task.approval.status = 'rejected';
        task.notes = `${task.notes || ''}\nChanges requested: ${reason}`.trim();
        task.updated = new Date().toISOString();
      }
    }
    
    saveTasks(tasks);
    
    res.json({ success: true, approval });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get approvals
app.get('/api/approvals', (req, res) => {
  try {
    const tasks = loadTasks();
    const { status } = req.query;
    
    let approvals = tasks.approvals;
    if (status) {
      approvals = approvals.filter(a => a.status === status);
    }
    
    res.json(approvals);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get team stats
app.get('/api/stats', (req, res) => {
  try {
    const tasks = loadTasks();
    
    const stats = {
      total: tasks.tasks.length,
      byColumn: {},
      byAgent: {},
      pendingApprovals: tasks.approvals.filter(a => a.status === 'pending').length
    };
    
    tasks.columns.forEach(col => {
      stats.byColumn[col.id] = tasks.tasks.filter(t => t.column === col.id).length;
    });
    
    tasks.agents.forEach(agent => {
      stats.byAgent[agent.id] = {
        active: tasks.tasks.filter(t => t.assignee === agent.id && t.column === 'in-progress').length,
        total: tasks.tasks.filter(t => t.assignee === agent.id).length,
        completed: tasks.tasks.filter(t => t.assignee === agent.id && t.column === 'done').length
      };
    });
    
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Generate standup report
app.get('/api/standup', (req, res) => {
  try {
    const tasks = loadTasks();
    const today = new Date().toDateString();
    
    const standup = {
      date: new Date().toISOString(),
      completed: tasks.tasks.filter(t => 
        t.column === 'done' && 
        new Date(t.updated).toDateString() === today
      ),
      inProgress: tasks.tasks.filter(t => t.column === 'in-progress'),
      blocked: tasks.tasks.filter(t => 
        t.notes?.toLowerCase().includes('blocked') || 
        t.notes?.toLowerCase().includes('waiting')
      ),
      pendingApproval: tasks.tasks.filter(t => t.column === 'approval-requested'),
      highPriority: tasks.tasks.filter(t => 
        t.priority === 'high' && 
        (t.column === 'assigned' || t.column === 'in-progress')
      )
    };
    
    res.json(standup);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create new task
app.post('/api/tasks', (req, res) => {
  try {
    const tasks = loadTasks();
    const { title, description, assignee, priority, labels, due } = req.body;
    
    const newTask = {
      id: `task-${String(tasks.tasks.length + 1).padStart(3, '0')}`,
      title: title || 'New Task',
      description: description || '',
      column: 'backlog',
      assignee: assignee || 'jarvis',
      priority: priority || 'medium',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      due: due || null,
      progress: 0,
      labels: labels || [],
      approval: null,
      notes: ''
    };
    
    tasks.tasks.push(newTask);
    saveTasks(tasks);
    
    // Notify Jarvis via Telegram when new task is added
    notifyJarvis(`📋 Nieuwe taak toegevoegd door Arno:\n\n**${title}**\n${description || 'Geen beschrijving'}\n\n➡️ Toegewezen aan: ${assignee}\n🎯 Prioriteit: ${priority}\n\nBekijk op dashboard: https://dashboard.beinspiredbyus.be/`);
    
    res.json({ success: true, task: newTask });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ─── CONTENT API ──────────────────────────────────────────────────────────────

// List all content files
app.get('/api/content', async (req, res) => {
  try {
    const entries = await fsp.readdir(CONTENT_DIR, { withFileTypes: true });
    const mdFiles = entries
      .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map(e => e.name);

    const files = await Promise.all(mdFiles.map(async (filename) => {
      const absPath = safeResolveWithin(CONTENT_DIR, filename);
      if (!absPath) return null;

      const stat = await fsp.stat(absPath);
      const createdAt = stat.birthtime && stat.birthtime.getTime() > 0 ? stat.birthtime : stat.ctime;
      const modifiedAt = stat.mtime;

      const head = await readFileLimitedUtf8(absPath, 96 * 1024);
      const status = detectStatus(head);
      const preview = buildPreview(head, 8);
      const titleMatch = stripFrontMatter(head).match(/^\s*#\s+(.+)\s*$/m);
      const title = titleMatch?.[1]?.trim() || filename.replace(/\.md$/i, '');

      return {
        filename,
        title,
        status,
        preview,
        createdAt: createdAt.toISOString(),
        modifiedAt: modifiedAt.toISOString(),
        sizeBytes: stat.size
      };
    }));

    const cleaned = files.filter(Boolean);
    cleaned.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.set('Cache-Control', 'no-store');
    res.json({ contentDir: CONTENT_DIR, files: cleaned });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get single file content
app.get('/api/content/:filename', async (req, res) => {
  try {
    const filename = req.params.filename;
    if (!isSafeMdFilename(filename)) {
      return res.status(400).json({ error: 'Invalid filename' });
    }

    const absPath = safeResolveWithin(CONTENT_DIR, filename);
    if (!absPath) return res.status(400).json({ error: 'Invalid path' });

    const stat = await fsp.stat(absPath);
    const createdAt = stat.birthtime && stat.birthtime.getTime() > 0 ? stat.birthtime : stat.ctime;
    const modifiedAt = stat.mtime;

    const markdown = await fsp.readFile(absPath, 'utf8');
    const status = detectStatus(markdown);
    const titleMatch = stripFrontMatter(markdown).match(/^\s*#\s+(.+)\s*$/m);
    const title = titleMatch?.[1]?.trim() || filename.replace(/\.md$/i, '');

    res.set('Cache-Control', 'no-store');
    res.json({
      filename,
      title,
      status,
      createdAt: createdAt.toISOString(),
      modifiedAt: modifiedAt.toISOString(),
      sizeBytes: stat.size,
      markdown
    });
  } catch (error) {
    if (String(error?.code) === 'ENOENT') {
      return res.status(404).json({ error: 'File not found' });
    }
    res.status(500).json({ error: error.message });
  }
});

// Serve content assets (images/videos) referenced from markdown
app.get('/content-asset/*', async (req, res) => {
  try {
    const relPath = req.params[0] || '';
    const absPath = safeResolveWithin(CONTENT_DIR, relPath);
    if (!absPath) return res.status(400).send('Invalid path');

    const ext = extname(absPath).toLowerCase();
    const allowed = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.mp4', '.mov']);
    if (!allowed.has(ext)) return res.status(415).send('Unsupported asset type');

    res.set('Cache-Control', 'public, max-age=3600');
    res.sendFile(absPath);
  } catch (error) {
    if (String(error?.code) === 'ENOENT') {
      return res.status(404).send('Not found');
    }
    res.status(500).send('Error');
  }
});

// ─── PKB PROXY ROUTES ─────────────────────────────────────────────────────────
// Generic pass-through so frontend can call /api/pkb/* for any PKB endpoint.
app.use('/api/pkb', async (req, res) => {
  try {
    const targetUrl = `${PKB_URL}/api${req.url}`;
    const method = req.method.toUpperCase();
    const headers = { Accept: 'application/json' };
    const options = { method, headers };

    if (method !== 'GET' && method !== 'HEAD') {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(req.body || {});
    }

    const upstream = await fetch(targetUrl, options);
    const contentType = upstream.headers.get('content-type') || '';
    const raw = await upstream.text();

    res.status(upstream.status);
    if (contentType) {
      res.set('Content-Type', contentType);
    }

    if (!raw) {
      res.end();
      return;
    }

    if (contentType.includes('application/json')) {
      res.send(raw);
      return;
    }

    res.send(raw);
  } catch (e) {
    res.status(503).json({ error: 'PKB server niet bereikbaar', details: e.message });
  }
});

// Serve PKB page
app.get('/pkb', (req, res) => {
  res.sendFile(join(__dirname, 'public', 'pkb.html'));
});

// Serve Content page
app.get('/content', (req, res) => {
  res.sendFile(join(__dirname, 'public', 'content.html'));
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    port: PORT,
    version: '1.0.0'
  });
});

// Apple Health webhook - receives data from iOS Shortcuts
app.post('/health-data', (req, res) => {
  try {
    const data = req.body;
    const date = data.date || new Date().toISOString().slice(0, 10);
    const dataDir = join(__dirname, '..', 'health-data');
    
    if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
    
    const filePath = join(dataDir, `${date}.json`);
    let existing = {};
    if (existsSync(filePath)) {
      existing = JSON.parse(readFileSync(filePath, 'utf8'));
    }
    const merged = { ...existing, ...data, receivedAt: new Date().toISOString() };
    writeFileSync(filePath, JSON.stringify(merged, null, 2));
    writeFileSync(join(dataDir, 'latest.json'), JSON.stringify({ date, filePath }, null, 2));
    
    console.log(`[Apple Health] Data ontvangen voor ${date}`);
    res.json({ ok: true, date });
  } catch (e) {
    console.error('[Apple Health] Fout:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/health-data/status', (req, res) => {
  try {
    const dataDir = join(__dirname, '..', 'health-data');
    const latestFile = join(dataDir, 'latest.json');
    if (existsSync(latestFile)) {
      const latest = JSON.parse(readFileSync(latestFile, 'utf8'));
      res.json({ ok: true, lastDate: latest.date });
    } else {
      res.json({ ok: true, lastDate: null, message: 'Nog geen data ontvangen' });
    }
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

// Serve dashboard HTML
app.get('/', (req, res) => {
  res.sendFile(join(__dirname, 'public', 'index.html'));
});

// Start server
app.listen(PORT, HOST, () => {
  console.log(`
🚀 AI Agency Dashboard Server
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Server running on:
  Local:   http://localhost:${PORT}
  Network: http://192.168.0.155:${PORT}

API Endpoints:
  GET  /api/tasks           - List all tasks
  GET  /api/tasks/:id       - Get specific task
  GET  /api/approvals       - List approvals
  GET  /api/stats           - Team statistics
  GET  /api/standup         - Daily standup report
  GET  /api/health          - Health check

Actions:
  POST /api/tasks/:id/move              - Move task column
  POST /api/tasks/:id/progress          - Update progress
  POST /api/tasks/:id/request-approval  - Request approval
  POST /api/approvals/:id/approve       - Approve task
  POST /api/approvals/:id/reject        - Reject task
  POST /api/tasks                      - Create new task

Dashboard: http://192.168.0.155:${PORT}
  `);
});
