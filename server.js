import express from 'express';
import cors from 'cors';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, promises as fsp } from 'fs';
import { join, dirname, resolve, extname, basename, sep } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

// Config
const PORT = process.env.PORT || 3333;
const HOST = process.env.HOST || '0.0.0.0';
const TASKS_FILE = join(__dirname, 'tasks.json');
const CLIENTS_FILE = join(__dirname, 'clients.json');
const SALES_FILE = join(__dirname, 'sales.json');
const GOALS_FILE = join(__dirname, 'goals.json');
const HABITS_FILE = join(__dirname, 'habits.json');
const PKB_FILE = join(__dirname, 'pkb-entries.json');
const CONTENT_DIR = process.env.CONTENT_DIR || join(__dirname, '..', 'content');

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(join(__dirname, 'public')));

// Ensure directories exist
if (!existsSync(join(__dirname, 'public'))) {
  mkdirSync(join(__dirname, 'public'));
}

// ─── WORKSPACE FILE API (for Vercel dashboard) ─────────────────────────────

const WORKSPACE_ROOT = '/home/node/.openclaw/workspace';

// Allowed extensions for reading (non-md are read-only)
const READ_ONLY_EXTS = ['.ts', '.js', '.sh', '.json', '.tsx', '.jsx', '.mjs', '.cjs'];
const WRITABLE_EXTS = ['.md'];

const DASHBOARD_ORIGIN = 'https://dashboard-orpin-ten-16.vercel.app';
const workspaceCors = cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // server-to-server / curl
    if (origin === DASHBOARD_ORIGIN) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
});

function requireWorkspaceAuth(req, res, next) {
  const apiKey = process.env.WORKSPACE_API_KEY || 'jarvis-workspace-key';

  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1] || '';
  if (!token || token !== apiKey) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

function isPathSafe(filePath) {
  if (typeof filePath !== 'string') return false;
  // Reject any path with traversal
  if (filePath.includes('..')) return false;
  // Resolve the absolute path
  const resolved = resolve(WORKSPACE_ROOT, filePath);
  // Must be within workspace root
  return resolved.startsWith(WORKSPACE_ROOT + sep) || resolved === WORKSPACE_ROOT;
}

function getAbsPath(filePath) {
  return join(WORKSPACE_ROOT, filePath);
}

function getFileInfo(filePath, name, relDir) {
  try {
    const stat = statSync(filePath);
    return {
      name,
      path: join(relDir, name).replace(/\\/g, '/'),
      isDir: stat.isDirectory(),
      size: stat.isDirectory() ? 0 : stat.size,
      modified: stat.mtime.toISOString(),
    };
  } catch {
    return null;
  }
}

app.options('/api/workspace/files', workspaceCors);

app.get('/api/workspace/files', workspaceCors, requireWorkspaceAuth, (req, res) => {
  const listMode = req.query.list;
  const filePath = req.query.path;
  const dir = req.query.dir || '';
  const pinned = req.query.pinned;
  const recent = req.query.recent;

  try {
    // Return pinned files info
    if (pinned === 'true') {
      const today = new Date().toISOString().split('T')[0];
      const pinnedPaths = [
        'MEMORY.md',
        `memory/${today}.md`,
        'AGENTS.md',
        'life/tacit-knowledge.md',
      ];
      const result = pinnedPaths.map((p) => {
        const abs = getAbsPath(p);
        try {
          const stat = statSync(abs);
          return { name: basename(p), path: p, isDir: false, size: stat.size, modified: stat.mtime.toISOString(), exists: true };
        } catch {
          return { name: basename(p), path: p, isDir: false, size: 0, modified: '', exists: false };
        }
      });
      return res.json({ files: result });
    }

    // Return recent .md files
    if (recent === 'true') {
      const mdFiles = [];

      function scanForMd(dirPath, relPath, depth) {
        if (depth > 4) return;
        try {
          const entries = readdirSync(dirPath, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            const absEntry = join(dirPath, entry.name);
            const relEntry = relPath ? `${relPath}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
              scanForMd(absEntry, relEntry, depth + 1);
            } else if (entry.name.endsWith('.md')) {
              try {
                const stat = statSync(absEntry);
                mdFiles.push({ name: entry.name, path: relEntry, isDir: false, size: stat.size, modified: stat.mtime.toISOString() });
              } catch { /* skip */ }
            }
          }
        } catch { /* skip */ }
      }

      scanForMd(WORKSPACE_ROOT, '', 0);
      mdFiles.sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime());
      return res.json({ files: mdFiles.slice(0, 10) });
    }

    // List directory
    if (listMode === 'true') {
      if (!isPathSafe(dir)) {
        return res.status(400).json({ error: 'Invalid path' });
      }
      const absDir = getAbsPath(dir);
      if (!existsSync(absDir)) {
        return res.json({ files: [] });
      }
      const entries = readdirSync(absDir, { withFileTypes: true });
      const files = entries
        .filter((e) => {
          if (e.name.startsWith('.')) return false;
          if (e.name === 'node_modules') return false;
          if (e.isDirectory()) return true;
          const ext = extname(e.name).toLowerCase();
          return [...WRITABLE_EXTS, ...READ_ONLY_EXTS].includes(ext);
        })
        .map((e) => {
          const absEntry = join(absDir, e.name);
          return getFileInfo(absEntry, e.name, dir);
        })
        .filter(Boolean)
        .sort((a, b) => {
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

      return res.json({ files });
    }

    // Read file
    if (filePath) {
      if (!isPathSafe(filePath)) {
        return res.status(400).json({ error: 'Invalid path' });
      }
      const absPath = getAbsPath(filePath);
      if (!existsSync(absPath)) {
        return res.status(404).json({ error: 'File not found' });
      }
      const stat = statSync(absPath);
      if (stat.isDirectory()) {
        return res.status(400).json({ error: 'Path is a directory' });
      }
      const content = readFileSync(absPath, 'utf-8');
      return res.json({
        content,
        path: filePath,
        modified: stat.mtime.toISOString(),
        readOnly: !WRITABLE_EXTS.includes(extname(filePath).toLowerCase()),
      });
    }

    return res.status(400).json({ error: 'Missing parameters' });
  } catch (error) {
    return res.status(500).json({ error: String(error) });
  }
});

app.post('/api/workspace/files', workspaceCors, requireWorkspaceAuth, (req, res) => {
  try {
    const body = req.body || {};
    const filePath = body.path;
    const content = body.content;

    if (!filePath || content === undefined) {
      return res.status(400).json({ error: 'Missing path or content' });
    }

    if (!isPathSafe(filePath)) {
      return res.status(400).json({ error: 'Invalid path — path traversal rejected' });
    }

    const ext = extname(filePath).toLowerCase();
    if (!WRITABLE_EXTS.includes(ext)) {
      return res.status(403).json({ error: `Writing to ${ext} files is not allowed` });
    }

    const absPath = getAbsPath(filePath);
    const dir = dirname(absPath);

    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    writeFileSync(absPath, content, 'utf-8');
    const stat = statSync(absPath);

    return res.json({ success: true, path: filePath, modified: stat.mtime.toISOString() });
  } catch (error) {
    return res.status(500).json({ error: String(error) });
  }
});

// ─── GENERIC JSON FILE HELPERS ─────────────────────────────────────────────

function loadJSON(filePath, defaultValue = {}) {
  try {
    if (!existsSync(filePath)) {
      writeFileSync(filePath, JSON.stringify(defaultValue, null, 2));
      return defaultValue;
    }
    return JSON.parse(readFileSync(filePath, 'utf-8'));
  } catch (e) {
    console.error('loadJSON error:', filePath, e.message);
    return defaultValue;
  }
}

function saveJSON(filePath, data) {
  data.lastUpdated = new Date().toISOString();
  writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function genId(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// ─── CONTENT HELPERS ───────────────────────────────────────────────────────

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

// ─── TASKS HELPERS ─────────────────────────────────────────────────────────

function loadTasks() {
  const data = readFileSync(TASKS_FILE, 'utf-8');
  return JSON.parse(data);
}

function saveTasks(tasks) {
  tasks.lastUpdated = new Date().toISOString();
  writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2));
}

function notifyJarvis(message) {
  try {
    const notifFile = '/home/node/.openclaw/workspace/agency/notifications.txt';
    const timestamp = new Date().toISOString();
    const notification = `[${timestamp}] ${message}\n\n`;
    const existingContent = existsSync(notifFile) ? readFileSync(notifFile, 'utf-8') : '';
    writeFileSync(notifFile, notification + existingContent);
    console.log('📬 Notification queued for Jarvis:', message.split('\n')[0]);
  } catch (error) {
    console.error('Failed to notify Jarvis:', error.message);
  }
}

function timeAgo(date) {
  const seconds = Math.floor((new Date() - new Date(date)) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// ─── URL METADATA FETCH HELPER ─────────────────────────────────────────────

async function fetchUrlMetadata(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MakeItHappenBot/1.0)' }
    });
    clearTimeout(timeout);
    const html = await res.text();

    // Extract title
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim().replace(/&amp;/g, '&').replace(/&#39;/g, "'") : '';

    // Extract OG image
    const ogImageMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    const thumbnail = ogImageMatch ? ogImageMatch[1] : '';

    // Extract OG description
    const ogDescMatch = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
    const description = ogDescMatch ? ogDescMatch[1].trim() : '';

    // YouTube specific
    let youtubeId = null;
    const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\s]+)/);
    if (ytMatch) {
      youtubeId = ytMatch[1];
    }

    return { title, thumbnail: youtubeId ? `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg` : thumbnail, description, youtubeId };
  } catch (e) {
    return { title: '', thumbnail: '', description: '', youtubeId: null };
  }
}

// ─── GOOGLE OAUTH ───────────────────────────────────────────────────────────

app.get('/auth/google/callback', async (req, res) => {
  const code = req.query.code;
  if (!code) return res.status(400).send('No authorization code received');
  try {
    const envPath = '/home/node/.openclaw/workspace/.env.google';
    const envContent = readFileSync(envPath, 'utf-8');
    const env = {};
    envContent.split('\n').forEach(line => {
      const match = line.match(/^([^=]+)=(.*)$/);
      if (match) env[match[1]] = match[2];
    });
    const { google } = await import('googleapis');
    const oauth2Client = new google.auth.OAuth2(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REDIRECT_URI);
    const { tokens } = await oauth2Client.getToken(code);
    const tokenDir = '/home/node/.openclaw/workspace/tokens/google';
    if (!existsSync(tokenDir)) mkdirSync(tokenDir, { recursive: true });
    writeFileSync(join(tokenDir, 'token.json'), JSON.stringify(tokens, null, 2));
    res.send(`<!DOCTYPE html><html><head><title>Google Auth OK</title></head><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;background:#0a0a0a;color:#fff;"><div style="text-align:center;"><h1 style="color:#78BE20;font-size:48px;">✓ CONNECTED!</h1><p>Google Workspace gekoppeld.</p><a href="/" style="padding:12px 24px;background:#620E06;color:#fff;text-decoration:none;border-radius:8px;margin-top:20px;display:inline-block;">Terug naar Dashboard</a></div></body></html>`);
    console.log('✅ Google OAuth successful');
  } catch (error) {
    res.status(500).send(`<h1>Auth Failed</h1><p>${error.message}</p>`);
  }
});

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
    const oauth2Client = new google.auth.OAuth2(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REDIRECT_URI);
    const authUrl = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: env.GOOGLE_SCOPES?.split(',') || ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/gmail.modify', 'https://www.googleapis.com/auth/calendar'],
      prompt: 'consent',
      redirect_uri: env.GOOGLE_REDIRECT_URI
    });
    res.redirect(authUrl);
  } catch (error) {
    res.status(500).send('Error generating auth URL: ' + error.message);
  }
});

app.get('/api/google/status', (req, res) => {
  const tokenPath = '/home/node/.openclaw/workspace/tokens/google/token.json';
  res.json({ authenticated: existsSync(tokenPath), message: existsSync(tokenPath) ? 'Google Workspace connected' : 'Not connected - visit /auth/google' });
});

// ─── TASKS API ─────────────────────────────────────────────────────────────

app.get('/api/tasks', (req, res) => {
  try { res.json(loadTasks()); } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/tasks/:id', (req, res) => {
  try {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    res.json(task);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/tasks/:id/move', (req, res) => {
  try {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    const { column } = req.body;
    const validColumns = tasks.columns.map(c => c.id);
    if (!validColumns.includes(column)) return res.status(400).json({ error: `Invalid column. Valid: ${validColumns.join(', ')}` });
    task.column = column;
    task.updated = new Date().toISOString();
    saveTasks(tasks);
    res.json({ success: true, task });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/tasks/:id/progress', (req, res) => {
  try {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    task.progress = Math.min(100, Math.max(0, req.body.progress));
    task.updated = new Date().toISOString();
    saveTasks(tasks);
    res.json({ success: true, task });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/tasks/:id/request-approval', (req, res) => {
  try {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    const { notes } = req.body;
    task.column = 'approval-requested';
    task.approval = { status: 'pending', requestedAt: new Date().toISOString(), requestedBy: 'jarvis', notes: notes || 'Ready for approval' };
    task.updated = new Date().toISOString();
    const approvalId = `approval-${Date.now()}`;
    tasks.approvals.push({ id: approvalId, taskId: task.id, title: task.title, type: 'deploy', status: 'pending', requestedBy: 'jarvis', requestedAt: new Date().toISOString(), priority: task.priority, details: notes || task.description });
    saveTasks(tasks);
    res.json({ success: true, task, approvalId });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/approvals/:id/approve', (req, res) => {
  try {
    const tasks = loadTasks();
    const approval = tasks.approvals.find(a => a.id === req.params.id);
    if (!approval) return res.status(404).json({ error: 'Approval not found' });
    approval.status = 'approved';
    approval.approvedAt = new Date().toISOString();
    approval.approvedBy = 'arno';
    if (approval.taskId) {
      const task = tasks.tasks.find(t => t.id === approval.taskId);
      if (task) { task.column = 'done'; task.approval.status = 'approved'; task.updated = new Date().toISOString(); }
    }
    saveTasks(tasks);
    res.json({ success: true, approval });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/approvals/:id/reject', (req, res) => {
  try {
    const tasks = loadTasks();
    const approval = tasks.approvals.find(a => a.id === req.params.id);
    if (!approval) return res.status(404).json({ error: 'Approval not found' });
    const { reason } = req.body;
    approval.status = 'rejected';
    approval.rejectedAt = new Date().toISOString();
    approval.rejectedBy = 'arno';
    approval.rejectionReason = reason;
    if (approval.taskId) {
      const task = tasks.tasks.find(t => t.id === approval.taskId);
      if (task) { task.column = 'in-progress'; task.approval.status = 'rejected'; task.notes = `${task.notes || ''}\nChanges requested: ${reason}`.trim(); task.updated = new Date().toISOString(); }
    }
    saveTasks(tasks);
    res.json({ success: true, approval });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/approvals', (req, res) => {
  try {
    const tasks = loadTasks();
    const { status } = req.query;
    let approvals = tasks.approvals;
    if (status) approvals = approvals.filter(a => a.status === status);
    res.json(approvals);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/stats', (req, res) => {
  try {
    const tasks = loadTasks();
    const stats = { total: tasks.tasks.length, byColumn: {}, byAgent: {}, pendingApprovals: tasks.approvals.filter(a => a.status === 'pending').length };
    tasks.columns.forEach(col => { stats.byColumn[col.id] = tasks.tasks.filter(t => t.column === col.id).length; });
    tasks.agents.forEach(agent => {
      stats.byAgent[agent.id] = {
        active: tasks.tasks.filter(t => t.assignee === agent.id && t.column === 'in-progress').length,
        total: tasks.tasks.filter(t => t.assignee === agent.id).length,
        completed: tasks.tasks.filter(t => t.assignee === agent.id && t.column === 'done').length
      };
    });
    res.json(stats);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/standup', (req, res) => {
  try {
    const tasks = loadTasks();
    const today = new Date().toDateString();
    res.json({
      date: new Date().toISOString(),
      completed: tasks.tasks.filter(t => t.column === 'done' && new Date(t.updated).toDateString() === today),
      inProgress: tasks.tasks.filter(t => t.column === 'in-progress'),
      blocked: tasks.tasks.filter(t => t.notes?.toLowerCase().includes('blocked') || t.notes?.toLowerCase().includes('waiting')),
      pendingApproval: tasks.tasks.filter(t => t.column === 'approval-requested'),
      highPriority: tasks.tasks.filter(t => t.priority === 'high' && (t.column === 'assigned' || t.column === 'in-progress'))
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/tasks', (req, res) => {
  try {
    const tasks = loadTasks();
    const { title, description, assignee, priority, labels, due } = req.body;
    const newTask = {
      id: `task-${String(tasks.tasks.length + 1).padStart(3, '0')}`,
      title: title || 'New Task', description: description || '', column: 'backlog',
      assignee: assignee || 'jarvis', priority: priority || 'medium',
      created: new Date().toISOString(), updated: new Date().toISOString(),
      due: due || null, progress: 0, labels: labels || [], approval: null, notes: ''
    };
    tasks.tasks.push(newTask);
    saveTasks(tasks);
    notifyJarvis(`📋 Nieuwe taak toegevoegd door Arno:\n\n**${title}**\n${description || 'Geen beschrijving'}\n\n➡️ Toegewezen aan: ${assignee}\n🎯 Prioriteit: ${priority}`);
    res.json({ success: true, task: newTask });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── CONTENT API ───────────────────────────────────────────────────────────

app.get('/api/content', async (req, res) => {
  try {
    const entries = await fsp.readdir(CONTENT_DIR, { withFileTypes: true });
    const mdFiles = entries.filter(e => e.isFile() && e.name.toLowerCase().endsWith('.md')).map(e => e.name);
    const files = await Promise.all(mdFiles.map(async (filename) => {
      const absPath = safeResolveWithin(CONTENT_DIR, filename);
      if (!absPath) return null;
      const stat = await fsp.stat(absPath);
      const createdAt = stat.birthtime && stat.birthtime.getTime() > 0 ? stat.birthtime : stat.ctime;
      const head = await readFileLimitedUtf8(absPath, 96 * 1024);
      const status = detectStatus(head);
      const preview = buildPreview(head, 8);
      const titleMatch = stripFrontMatter(head).match(/^\s*#\s+(.+)\s*$/m);
      const title = titleMatch?.[1]?.trim() || filename.replace(/\.md$/i, '');
      return { filename, title, status, preview, createdAt: createdAt.toISOString(), modifiedAt: stat.mtime.toISOString(), sizeBytes: stat.size };
    }));
    const cleaned = files.filter(Boolean);
    cleaned.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.set('Cache-Control', 'no-store');
    res.json({ contentDir: CONTENT_DIR, files: cleaned });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/content/:filename', async (req, res) => {
  try {
    const filename = req.params.filename;
    if (!isSafeMdFilename(filename)) return res.status(400).json({ error: 'Invalid filename' });
    const absPath = safeResolveWithin(CONTENT_DIR, filename);
    if (!absPath) return res.status(400).json({ error: 'Invalid path' });
    const stat = await fsp.stat(absPath);
    const createdAt = stat.birthtime && stat.birthtime.getTime() > 0 ? stat.birthtime : stat.ctime;
    const markdown = await fsp.readFile(absPath, 'utf8');
    const status = detectStatus(markdown);
    const titleMatch = stripFrontMatter(markdown).match(/^\s*#\s+(.+)\s*$/m);
    const title = titleMatch?.[1]?.trim() || filename.replace(/\.md$/i, '');
    res.set('Cache-Control', 'no-store');
    res.json({ filename, title, status, createdAt: createdAt.toISOString(), modifiedAt: stat.mtime.toISOString(), sizeBytes: stat.size, markdown });
  } catch (e) {
    if (String(e?.code) === 'ENOENT') return res.status(404).json({ error: 'File not found' });
    res.status(500).json({ error: e.message });
  }
});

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
  } catch (e) {
    if (String(e?.code) === 'ENOENT') return res.status(404).send('Not found');
    res.status(500).send('Error');
  }
});

// ─── CLIENT CRM API ────────────────────────────────────────────────────────

// GET /api/clients/follow-ups  (must come before /api/clients/:id)
app.get('/api/clients/follow-ups', (req, res) => {
  try {
    const data = loadJSON(CLIENTS_FILE, { clients: [] });
    const now = new Date();
    const followUps = data.clients.filter(c => {
      if (c.status === 'inactive') return false;
      if (!c.lastContact) return true; // Never contacted → needs follow-up
      const daysSince = (now - new Date(c.lastContact)) / (1000 * 60 * 60 * 24);
      const threshold = c.followUpDays || 7;
      return daysSince >= threshold;
    }).map(c => ({
      ...c,
      daysSinceContact: c.lastContact ? Math.floor((now - new Date(c.lastContact)) / (1000 * 60 * 60 * 24)) : null
    })).sort((a, b) => (b.daysSinceContact || 999) - (a.daysSinceContact || 999));
    res.json(followUps);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/clients
app.get('/api/clients', (req, res) => {
  try {
    const data = loadJSON(CLIENTS_FILE, { clients: [] });
    let clients = data.clients;
    const { status, tag, search } = req.query;
    if (status) clients = clients.filter(c => c.status === status);
    if (tag) clients = clients.filter(c => c.tags?.includes(tag));
    if (search) {
      const q = search.toLowerCase();
      clients = clients.filter(c =>
        c.name?.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q) ||
        c.phone?.toLowerCase().includes(q) ||
        c.notes?.toLowerCase().includes(q)
      );
    }
    res.json(clients);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/clients
app.post('/api/clients', (req, res) => {
  try {
    const data = loadJSON(CLIENTS_FILE, { clients: [] });
    const client = {
      id: genId('client'),
      name: req.body.name || 'Onbekend',
      email: req.body.email || '',
      phone: req.body.phone || '',
      telegram: req.body.telegram || '',
      whatsapp: req.body.whatsapp || '',
      status: req.body.status || 'lead',
      tags: req.body.tags || [],
      notes: req.body.notes || '',
      source: req.body.source || '',
      followUpDays: req.body.followUpDays || 7,
      nextAction: req.body.nextAction || '',
      lastContact: null,
      interactions: [],
      created: new Date().toISOString(),
      updated: new Date().toISOString()
    };
    data.clients.push(client);
    saveJSON(CLIENTS_FILE, data);
    res.json({ success: true, client });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// PUT /api/clients/:id
app.put('/api/clients/:id', (req, res) => {
  try {
    const data = loadJSON(CLIENTS_FILE, { clients: [] });
    const idx = data.clients.findIndex(c => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Client not found' });
    data.clients[idx] = { ...data.clients[idx], ...req.body, id: req.params.id, updated: new Date().toISOString() };
    saveJSON(CLIENTS_FILE, data);
    res.json({ success: true, client: data.clients[idx] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/clients/:id
app.delete('/api/clients/:id', (req, res) => {
  try {
    const data = loadJSON(CLIENTS_FILE, { clients: [] });
    const idx = data.clients.findIndex(c => c.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Client not found' });
    data.clients.splice(idx, 1);
    saveJSON(CLIENTS_FILE, data);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/clients/:id/interactions
app.post('/api/clients/:id/interactions', (req, res) => {
  try {
    const data = loadJSON(CLIENTS_FILE, { clients: [] });
    const client = data.clients.find(c => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Client not found' });
    const interaction = {
      id: genId('int'),
      type: req.body.type || 'note', // call, message, meeting, email, note
      note: req.body.note || '',
      date: new Date().toISOString(),
      outcome: req.body.outcome || '',
      nextAction: req.body.nextAction || ''
    };
    if (!client.interactions) client.interactions = [];
    client.interactions.unshift(interaction);
    client.lastContact = interaction.date;
    if (interaction.nextAction) client.nextAction = interaction.nextAction;
    client.updated = new Date().toISOString();
    saveJSON(CLIENTS_FILE, data);
    res.json({ success: true, interaction });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/clients/:id/interactions
app.get('/api/clients/:id/interactions', (req, res) => {
  try {
    const data = loadJSON(CLIENTS_FILE, { clients: [] });
    const client = data.clients.find(c => c.id === req.params.id);
    if (!client) return res.status(404).json({ error: 'Client not found' });
    res.json(client.interactions || []);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── SALES API ─────────────────────────────────────────────────────────────

// GET /api/sales/stats  (before /api/sales/:id)
app.get('/api/sales/stats', (req, res) => {
  try {
    const data = loadJSON(SALES_FILE, { sales: [] });
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const lastMonth = (() => {
      const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    })();

    const thisMonthSales = data.sales.filter(s => s.date?.startsWith(thisMonth));
    const lastMonthSales = data.sales.filter(s => s.date?.startsWith(lastMonth));
    const thisMonthRevenue = thisMonthSales.reduce((sum, s) => sum + (s.amount || 0), 0);
    const lastMonthRevenue = lastMonthSales.reduce((sum, s) => sum + (s.amount || 0), 0);
    const totalRevenue = data.sales.reduce((sum, s) => sum + (s.amount || 0), 0);
    const growth = lastMonthRevenue > 0 ? ((thisMonthRevenue - lastMonthRevenue) / lastMonthRevenue * 100).toFixed(1) : null;

    res.json({
      thisMonth: { revenue: thisMonthRevenue, count: thisMonthSales.length },
      lastMonth: { revenue: lastMonthRevenue, count: lastMonthSales.length },
      total: { revenue: totalRevenue, count: data.sales.length },
      growth: growth ? parseFloat(growth) : null
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/sales/chart
app.get('/api/sales/chart', (req, res) => {
  try {
    const data = loadJSON(SALES_FILE, { sales: [] });
    const now = new Date();
    const months = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('nl-BE', { month: 'short', year: '2-digit' });
      const sales = data.sales.filter(s => s.date?.startsWith(key));
      months.push({ key, label, revenue: sales.reduce((sum, s) => sum + (s.amount || 0), 0), count: sales.length });
    }
    res.json(months);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// GET /api/sales
app.get('/api/sales', (req, res) => {
  try {
    const data = loadJSON(SALES_FILE, { sales: [] });
    let sales = [...data.sales].sort((a, b) => new Date(b.date) - new Date(a.date));
    const { month, clientId } = req.query;
    if (month) sales = sales.filter(s => s.date?.startsWith(month));
    if (clientId) sales = sales.filter(s => s.clientId === clientId);
    res.json(sales);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// POST /api/sales
app.post('/api/sales', (req, res) => {
  try {
    const data = loadJSON(SALES_FILE, { sales: [] });
    const sale = {
      id: genId('sale'),
      clientId: req.body.clientId || null,
      clientName: req.body.clientName || '',
      product: req.body.product || '',
      amount: parseFloat(req.body.amount) || 0,
      type: req.body.type || 'product', // product, challenge, team, other
      date: req.body.date || new Date().toISOString().slice(0, 10),
      notes: req.body.notes || '',
      created: new Date().toISOString()
    };
    data.sales.push(sale);
    saveJSON(SALES_FILE, data);
    res.json({ success: true, sale });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// DELETE /api/sales/:id
app.delete('/api/sales/:id', (req, res) => {
  try {
    const data = loadJSON(SALES_FILE, { sales: [] });
    const idx = data.sales.findIndex(s => s.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Sale not found' });
    data.sales.splice(idx, 1);
    saveJSON(SALES_FILE, data);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── GOALS API ─────────────────────────────────────────────────────────────

app.get('/api/goals', (req, res) => {
  try {
    const data = loadJSON(GOALS_FILE, { goals: [] });
    res.json(data.goals);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/goals', (req, res) => {
  try {
    const data = loadJSON(GOALS_FILE, { goals: [] });
    const goal = {
      id: genId('goal'),
      title: req.body.title || 'Doel',
      description: req.body.description || '',
      category: req.body.category || 'business', // business, fitness, personal
      target: parseFloat(req.body.target) || 100,
      current: parseFloat(req.body.current) || 0,
      unit: req.body.unit || '',
      deadline: req.body.deadline || null,
      status: 'active',
      created: new Date().toISOString(),
      updated: new Date().toISOString()
    };
    data.goals.push(goal);
    saveJSON(GOALS_FILE, data);
    res.json({ success: true, goal });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/goals/:id', (req, res) => {
  try {
    const data = loadJSON(GOALS_FILE, { goals: [] });
    const idx = data.goals.findIndex(g => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Goal not found' });
    data.goals[idx] = { ...data.goals[idx], ...req.body, id: req.params.id, updated: new Date().toISOString() };
    saveJSON(GOALS_FILE, data);
    res.json({ success: true, goal: data.goals[idx] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/goals/:id', (req, res) => {
  try {
    const data = loadJSON(GOALS_FILE, { goals: [] });
    const idx = data.goals.findIndex(g => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Goal not found' });
    data.goals.splice(idx, 1);
    saveJSON(GOALS_FILE, data);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── HABITS API ────────────────────────────────────────────────────────────

app.get('/api/habits', (req, res) => {
  try {
    const data = loadJSON(HABITS_FILE, { habits: [] });
    const today = new Date().toISOString().slice(0, 10);
    const habits = data.habits.map(h => ({
      ...h,
      checkedToday: (h.checks || []).includes(today),
      streak: calculateStreak(h.checks || [])
    }));
    res.json(habits);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

function calculateStreak(checks) {
  if (!checks.length) return 0;
  const sorted = [...checks].sort().reverse();
  const today = new Date().toISOString().slice(0, 10);
  let streak = 0;
  let checkDate = new Date(today);
  for (let i = 0; i < 365; i++) {
    const dateStr = checkDate.toISOString().slice(0, 10);
    if (sorted.includes(dateStr)) {
      streak++;
      checkDate.setDate(checkDate.getDate() - 1);
    } else if (i === 0) {
      // Today not checked yet, check from yesterday
      checkDate.setDate(checkDate.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

app.post('/api/habits/:id/check', (req, res) => {
  try {
    const data = loadJSON(HABITS_FILE, { habits: [] });
    const habit = data.habits.find(h => h.id === req.params.id);
    if (!habit) return res.status(404).json({ error: 'Habit not found' });
    const today = new Date().toISOString().slice(0, 10);
    if (!habit.checks) habit.checks = [];
    if (habit.checks.includes(today)) {
      // Uncheck
      habit.checks = habit.checks.filter(d => d !== today);
    } else {
      habit.checks.push(today);
    }
    habit.streak = calculateStreak(habit.checks);
    saveJSON(HABITS_FILE, data);
    res.json({ success: true, habit: { ...habit, checkedToday: habit.checks.includes(today) } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/habits', (req, res) => {
  try {
    const data = loadJSON(HABITS_FILE, { habits: [] });
    const habit = {
      id: genId('habit'),
      name: req.body.name || 'Nieuwe habit',
      icon: req.body.icon || '⭐',
      streak: 0,
      checks: []
    };
    data.habits.push(habit);
    saveJSON(HABITS_FILE, data);
    res.json({ success: true, habit });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/habits/:id', (req, res) => {
  try {
    const data = loadJSON(HABITS_FILE, { habits: [] });
    const idx = data.habits.findIndex(h => h.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Habit not found' });
    data.habits.splice(idx, 1);
    saveJSON(HABITS_FILE, data);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── PKB API (LOCAL JSON) ──────────────────────────────────────────────────

app.get('/api/pkb', (req, res) => {
  try {
    const data = loadJSON(PKB_FILE, { entries: [] });
    let entries = [...data.entries].sort((a, b) => new Date(b.created) - new Date(a.created));
    const { category, type, search } = req.query;
    if (category) entries = entries.filter(e => e.category === category);
    if (type) entries = entries.filter(e => e.type === type);
    if (search) {
      const q = search.toLowerCase();
      entries = entries.filter(e =>
        e.title?.toLowerCase().includes(q) ||
        e.content?.toLowerCase().includes(q) ||
        e.tags?.some(t => t.toLowerCase().includes(q)) ||
        e.url?.toLowerCase().includes(q)
      );
    }
    res.json(entries);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/pkb', async (req, res) => {
  try {
    const data = loadJSON(PKB_FILE, { entries: [] });
    let { title, content, url, category, tags, type } = req.body;

    // Auto-fetch metadata from URL
    let thumbnail = '';
    let youtubeId = null;
    let autoDesc = '';
    if (url) {
      const meta = await fetchUrlMetadata(url);
      if (!title && meta.title) title = meta.title;
      if (!content && meta.description) autoDesc = meta.description;
      thumbnail = meta.thumbnail;
      youtubeId = meta.youtubeId;
      if (!type) type = youtubeId ? 'youtube' : 'link';
    }

    const entry = {
      id: genId('pkb'),
      title: title || 'Naamloos',
      content: content || autoDesc,
      url: url || '',
      thumbnail,
      youtubeId,
      category: category || 'general',
      tags: Array.isArray(tags) ? tags : (tags ? tags.split(',').map(t => t.trim()).filter(Boolean) : []),
      type: type || 'note', // note, link, youtube, article
      created: new Date().toISOString(),
      updated: new Date().toISOString()
    };
    data.entries.unshift(entry);
    saveJSON(PKB_FILE, data);
    res.json({ success: true, entry });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/pkb/:id', (req, res) => {
  try {
    const data = loadJSON(PKB_FILE, { entries: [] });
    const idx = data.entries.findIndex(e => e.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Entry not found' });
    data.entries[idx] = { ...data.entries[idx], ...req.body, id: req.params.id, updated: new Date().toISOString() };
    saveJSON(PKB_FILE, data);
    res.json({ success: true, entry: data.entries[idx] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/pkb/:id', (req, res) => {
  try {
    const data = loadJSON(PKB_FILE, { entries: [] });
    const idx = data.entries.findIndex(e => e.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Entry not found' });
    data.entries.splice(idx, 1);
    saveJSON(PKB_FILE, data);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── HEALTH & APPLE DATA ───────────────────────────────────────────────────

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), port: PORT, version: '2.0.0' });
});

app.post('/health-data', (req, res) => {
  try {
    const data = req.body;
    const date = data.date || new Date().toISOString().slice(0, 10);
    const dataDir = join(__dirname, '..', 'health-data');
    if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
    const filePath = join(dataDir, `${date}.json`);
    let existing = {};
    if (existsSync(filePath)) existing = JSON.parse(readFileSync(filePath, 'utf8'));
    const merged = { ...existing, ...data, receivedAt: new Date().toISOString() };
    writeFileSync(filePath, JSON.stringify(merged, null, 2));
    writeFileSync(join(dataDir, 'latest.json'), JSON.stringify({ date, filePath }, null, 2));
    console.log(`[Apple Health] Data ontvangen voor ${date}`);
    res.json({ ok: true, date });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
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
  } catch (e) { res.json({ ok: false, error: e.message }); }
});

// ─── DASHBOARD SUMMARY API ─────────────────────────────────────────────────
// Provides aggregated data for the home dashboard widgets

app.get('/api/dashboard/summary', async (req, res) => {
  try {
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const clientsData = loadJSON(CLIENTS_FILE, { clients: [] });
    const salesData = loadJSON(SALES_FILE, { sales: [] });
    const goalsData = loadJSON(GOALS_FILE, { goals: [] });
    const habitsData = loadJSON(HABITS_FILE, { habits: [] });
    const pkbData = loadJSON(PKB_FILE, { entries: [] });

    // Follow-ups needed
    const followUps = clientsData.clients.filter(c => {
      if (c.status === 'inactive') return false;
      if (!c.lastContact) return true;
      const daysSince = (now - new Date(c.lastContact)) / (1000 * 60 * 60 * 24);
      return daysSince >= (c.followUpDays || 7);
    });

    // This month revenue
    const thisMonthSales = salesData.sales.filter(s => s.date?.startsWith(thisMonth));
    const monthRevenue = thisMonthSales.reduce((sum, s) => sum + (s.amount || 0), 0);

    // Goals overview
    const activeGoals = goalsData.goals.filter(g => g.status === 'active');
    const avgGoalProgress = activeGoals.length > 0
      ? Math.round(activeGoals.reduce((sum, g) => sum + Math.min(100, (g.current / g.target) * 100), 0) / activeGoals.length)
      : 0;

    // Habits today
    const today = now.toISOString().slice(0, 10);
    const habitsChecked = habitsData.habits.filter(h => (h.checks || []).includes(today)).length;

    // Recent PKB
    const recentPkb = pkbData.entries.slice(0, 3);

    res.json({
      followUps: { count: followUps.length, items: followUps.slice(0, 3) },
      revenue: { thisMonth: monthRevenue, count: thisMonthSales.length },
      goals: { active: activeGoals.length, avgProgress: avgGoalProgress },
      habits: { total: habitsData.habits.length, checkedToday: habitsChecked },
      recentPkb,
      clients: { total: clientsData.clients.length, active: clientsData.clients.filter(c => c.status !== 'inactive').length }
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── PAGE ROUTES ───────────────────────────────────────────────────────────

app.get('/pkb', (req, res) => res.sendFile(join(__dirname, 'public', 'pkb.html')));
app.get('/content', (req, res) => res.sendFile(join(__dirname, 'public', 'content.html')));
app.get('/crm', (req, res) => res.sendFile(join(__dirname, 'public', 'crm.html')));
app.get('/sales', (req, res) => res.sendFile(join(__dirname, 'public', 'sales.html')));
app.get('/goals', (req, res) => res.sendFile(join(__dirname, 'public', 'goals.html')));

app.get('/', (req, res) => res.sendFile(join(__dirname, 'public', 'index.html')));

// ─── GOOGLE OAUTH CALLBACK (via Cloudflare tunnel) ────────────────────────

app.get('/oauth2/callback', async (req, res) => {
  const code = req.query.code;
  if (!code) {
    return res.status(400).send('Geen autorisatiecode ontvangen.');
  }
  try {
    const { google } = await import('googleapis');
    const credPath = join(__dirname, '..', 'tokens/google/client_secret.json');
    const tokenPath = join(__dirname, '..', 'tokens/google/token.json');
    const creds = JSON.parse(readFileSync(credPath, 'utf8'));
    const { client_id, client_secret } = creds.installed || creds.web || {};
    const REDIRECT_URI = 'https://dashboard.beinspiredbyus.be/oauth2/callback';
    const oauth2Client = new google.auth.OAuth2(client_id, client_secret, REDIRECT_URI);
    const { tokens } = await oauth2Client.getToken(String(code));
    const tokenDir = join(__dirname, '..', 'tokens/google');
    if (!existsSync(tokenDir)) mkdirSync(tokenDir, { recursive: true });
    writeFileSync(tokenPath, JSON.stringify(tokens, null, 2));
    console.log('✅ Google OAuth tokens opgeslagen:', tokenPath);
    res.send(`
      <html><body style="font-family:system-ui;text-align:center;padding:60px;background:#0a0a0a;color:#fff;">
        <h1>✅ Google Account Gekoppeld!</h1>
        <p style="color:#ccc;">Token opgeslagen. Email triage werkt weer.</p>
        <p style="color:#620E06;font-weight:bold;margin-top:20px;">Je kunt dit venster sluiten.</p>
      </body></html>
    `);
  } catch (err) {
    console.error('❌ Google OAuth error:', err.message);
    res.status(500).send(`<html><body style="font-family:system-ui;text-align:center;padding:60px;background:#0a0a0a;color:#fff;">
      <h1>❌ Autorisatie mislukt</h1><p style="color:#f44;">${err.message}</p>
    </body></html>`);
  }
});

// ─── START SERVER ──────────────────────────────────────────────────────────

app.listen(PORT, HOST, () => {
  console.log(`
🚀 Make It Happen Dashboard Server v2.0
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Server: http://localhost:${PORT}

Pages:   / | /crm | /sales | /pkb | /goals | /content

API:
  Tasks:   GET|POST /api/tasks
  CRM:     GET|POST /api/clients  •  GET /api/clients/follow-ups
  Sales:   GET|POST /api/sales    •  GET /api/sales/stats
  Goals:   GET|POST /api/goals
  Habits:  GET /api/habits  •  POST /api/habits/:id/check
  PKB:     GET|POST /api/pkb
  Summary: GET /api/dashboard/summary
  `);
});
