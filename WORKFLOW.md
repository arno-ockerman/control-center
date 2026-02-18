# Agency Workflow

## Taak Format

Elke taak MOET bevatten:

```json
{
  "id": "task-XXX",
  "title": "Korte beschrijving",
  "description": "Gedetailleerde uitleg",
  "deliverable": {
    "type": "code|document|content|automation",
    "output": "Wat wordt er opgeleverd",
    "location": "Waar staat het resultaat (file path, URL, etc.)"
  },
  "assignee": "mike|kate|jarvis",
  "status": "backlog|assigned|in-progress|review|approval-requested|approved|done",
  "priority": "high|medium|low",
  "estimate": "X hours"
}
```

## Deliverable Types

### Code
- Output: Werkende code, getest
- Location: `/workspace/...` pad naar files
- Artifacts: Git commit hash, PR link

### Document
- Output: Markdown, PDF, of andere format
- Location: `/workspace/docs/...` of Google Drive link
- Artifacts: Document file

### Content
- Output: Instagram post, video script, email template
- Location: `/workspace/content/...`
- Artifacts: Canva link, media files

### Automation
- Output: Werkende workflow, script, cron job
- Location: Script pad + cron job ID
- Artifacts: Test results, logs

## Status Flow

1. **Backlog** - Idee, nog niet uitgewerkt
2. **Assigned** - Toegewezen aan agent
3. **Approval Requested** - Wacht op Arno's goedkeuring
4. **Approved** - Goedgekeurd, mag starten
5. **In Progress** - Agent werkt eraan
6. **Review** - Klaar voor review
7. **Done** - Voltooid, deliverable opgeleverd

## Agents

### Jarvis (Manager)
- Model: kimi-k2.5
- Taken: Planning, coördinatie, kleine taken, automation
- Spawnt sub-agents voor grote taken

### Mike (Coder)
- Model: codex/gpt-5.3 (xHigh thinking)
- Taken: React Native, TypeScript, Supabase, APIs
- Output: Werkende code met tests

### Kate (Content)
- Model: grok-3
- Taken: Instagram, social media, copywriting
- Output: Posts, captions, content calendars

## Approval Workflow

1. Agent maakt taak aan of pikt op
2. Als budget/resources nodig → Approval Request
3. Arno reviewed in dashboard
4. Na approval → Agent voert uit
5. Na voltooiing → Deliverable in dashboard met link
