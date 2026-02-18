# 🤖 AI Agency Operating System

Welcome to your AI-powered agency dashboard. You manage Mike (Coding) and Kate (Content). Jarvis coordinates everything and reports to you.

---

## 📊 Dashboard

Open the visual dashboard in your browser:

```bash
open /home/node/.openclaw/workspace/agency/dashboard.html
```

Or access it via file manager and double-click.

### Dashboard Sections

1. **Team Status** - See what each agent is working on
2. **Task Board** - Kanban view of all tasks by status
3. **Approval Queue** - Your decision items (REQUIRES ACTION)
4. **Activity Feed** - Recent updates from the team

---

## 💻 CLI Commands

Navigate to the agency folder and run commands:

```bash
cd /home/node/.openclaw/workspace/agency

# View task board
npx tsx agency-cli.ts board

# View specific agent's tasks
npx tsx agency-cli.ts board --agent mike

# Show task details
npx tsx agency-cli.ts task task-001

# Show pending approvals
npx tsx agency-cli.ts approvals

# Generate standup report
npx tsx agency-cli.ts standup

# Show team status
npx tsx agency-cli.ts team

# Add new task
npx tsx agency-cli.ts add "Task title" --agent mike --priority high

# Move task to different column
npx tsx agency-cli.ts move task-001 in-progress
```

---

## 🔄 Daily Workflow

### Morning (8:00 AM - Standup)

**Jarvis initiates:**
```
📅 Daily Standup - Feb 11, 2026

Yesterday:
• Mike completed nutrition analyzer CLI
• Kate created 3 Instagram posts

Today:
• Mike: Build Challenge Admin Bot (60% done)
• Kate: Create Telegram announcement
• Jarvis: Review content, report to Arno

Blockers:
• GitHub CLI setup - waiting for Arno's docker command

🎯 REQUIRES APPROVAL:
1. Deploy Auto-Content Generator
2. Purchase OpenRouter credits ($50)
```

**You review and:**
- ✅ Approve items that look good
- 📝 Request changes if needed
- ⏸️ Defer low priority items

### Throughout the Day

**Agents work on assigned tasks:**
- Mike codes with Codex 5.2 (xHigh thinking)
- Kate writes content with Grok-3 via OpenRouter
- Jarvis coordinates and reviews

**When tasks complete:**
- Agent marks as "Review" → Jarvis reviews
- Jarvis moves to "Approval Requested" → You get notified
- You approve → Jarvis executes/deploys

### End of Day (Optional)

**Jarvis sends summary:**
```
📊 EOD Summary - Feb 11

✅ Completed:
• Auto-Content Generator MVP (deployed)
• 3 Instagram posts created

⚡ In Progress:
• Challenge Admin Bot (80% → ETA tomorrow)

🎯 Pending Approval:
• None

📦 Tomorrow's Priority:
• Connect Content Generator to website data
```

---

## ✅ Approval Workflow

### How It Works

```
Agent Completes → Jarvis Reviews → Approval Requested → You Approve → Deployed
                                      ↓
                                Request Changes → Back to Agent
```

### Approval Types

1. **Deploy** - Code/content going live
   - Mike: "Challenge Bot ready for Telegram"
   - Kate: "Instagram batch ready to post"

2. **Purchase** - Spending money
   - "OpenRouter credits running low"
   - "Need Canva Pro subscription"

3. **Strategic** - Business decisions
   - "Launch 30-day challenge instead of 21?"
   - "Hire additional agent for video editing?"

### How to Approve

**Via Dashboard:**
- Click "Approve" button on approval queue items
- Or click "Request Changes" with feedback

**Via Message:**
- Reply: "✅ Approve task-003"
- Reply: "📝 Changes: use different headline"
- Reply: "❌ Deny approval-003 - not priority now"

---

## 🎯 Task Board Columns

| Column | Description | Who Can Move |
|--------|-------------|--------------|
| 📦 Backlog | Ideas and future work | Jarvis only |
| 👤 Assigned | Ready to start | Jarvis → Agent |
| ⚡ In Progress | Agent working | Agent only |
| 👀 Review | Completed, Jarvis checking | Agent → Jarvis |
| 🎯 Approval Requested | Waiting for Arno | Jarvis only |
| ✅ Done | Completed & deployed | Arno approval |

---

## 👥 Team Roles

### Mike - Senior Coding Master
- **Model:** Codex GPT 5.2 (xHigh thinking)
- **Best for:** React Native, TypeScript, CLI tools, APIs
- **Work style:** Deep technical focus, asks clarifying questions
- **Reports to:** Jarvis

**Typical tasks:**
- Build Telegram bot
- Create API integrations
- Fix bugs
- Architecture decisions

### Kate - Content Manager
- **Model:** Grok-3 via OpenRouter
- **Best for:** Instagram, Facebook, WhatsApp, X/Twitter
- **Work style:** Creative, brand-conscious, asks about tone
- **Reports to:** Jarvis

**Typical tasks:**
- Write social media posts
- Plan content calendars
- Create engagement copy
- Hashtag research

### Jarvis - Agency Manager
- **Role:** Your right hand
- **Responsibilities:**
  - Task assignment
  - Quality review
  - Cross-agent coordination
  - Daily standups
  - Your approval gatekeeper

**Never does:**
- Coding (that's Mike's job)
- Content writing (that's Kate's job)
- Approvals without your OK

---

## 🚀 Getting Started

### Step 1: Review Dashboard
Open `dashboard.html` and familiarize yourself with the layout.

### Step 2: Check Approvals
Look at "Requires Your Approval" section. These need decisions now.

### Step 3: Set Priorities
Tell Jarvis what matters most this week:
- "Focus on the Challenge Bot"
- "Content is priority for next challenge"
- "Backlog everything else"

### Step 4: Daily Habit
Each morning, check the standup report and approve what's ready.

---

## 📱 Quick Reference

**Approve something:**
```
Approve task-003
```

**Request changes:**
```
On task-003: Change the headline to be more energetic
```

**Add new task:**
```
New task for Mike: Add dark mode to dashboard
```

**Check status:**
```
What's the team working on?
```

**Daily standup:**
```
Run standup
```

---

## 🎨 Customization

### Change Brand Colors
Edit `agency/dashboard.html` CSS variables:
```css
--herbalife-green: #78BE20;
--accent-orange: #FF6B35;
--dark-bg: #1a1a1a;
```

### Add New Agent
Edit `tasks.json` agents array, then add avatar to dashboard.

### Modify Workflows
Edit `TEAM_STRUCTURE.md` for process changes.

---

## 🆘 Troubleshooting

**Dashboard not loading:**
- Check file path: `file:///home/node/.openclaw/workspace/agency/dashboard.html`
- Try different browser

**CLI not working:**
```bash
cd /home/node/.openclaw/workspace/agency
npm install
```

**Task not showing:**
```bash
npx tsx agency-cli.ts board
# Check if column filter is active
```

---

## 📈 Success Metrics

We track:
- Tasks completed per week
- Approval rate (% approved vs changes requested)
- Time from assignment → completion
- Blockers (how often, how long)

Ask Jarvis: "Show me team performance this week"

---

**Questions?** Ask Jarvis anything about the system!
