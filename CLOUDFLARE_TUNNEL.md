# 🌐 Cloudflare Tunnel Setup Guide

Access your AI Agency Dashboard from anywhere in the world securely.

## Overview

Your dashboard runs locally on TrueNAS at `192.168.0.155:3333`.

Cloudflare Tunnel creates a secure connection to your dashboard without:
- Opening ports on your router
- Having a static IP
- Configuring firewall rules

---

## Step 1: Install cloudflared on TrueNAS

### Option A: Via Docker (Recommended)

Create a new container in TrueNAS Scale:

```yaml
# docker-compose.yml for cloudflared
version: '3'
services:
  cloudflared:
    image: cloudflare/cloudflared:latest
    container_name: cloudflared-agency
    restart: unless-stopped
    command: tunnel --no-autoupdate run --token YOUR_TOKEN_HERE
    networks:
      - default

networks:
  default:
    external: true
    name: openclaw_default  # Connect to OpenClaw network
```

### Option B: Manual Install

SSH into your TrueNAS:

```bash
# Download cloudflared
curl -L --output cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb

# Install
dpkg -i cloudflared.deb

# Or if dpkg fails:
# Copy binary directly
cp cloudflared /usr/local/bin/
chmod +x /usr/local/bin/cloudflared
```

---

## Step 2: Create Cloudflare Tunnel

1. **Log in to Cloudflare Dashboard:**
   https://dash.cloudflare.com

2. **Go to:** Zero Trust → Networks → Tunnels

3. **Click:** "Create a tunnel"

4. **Select:** Cloudflared

5. **Name your tunnel:**
   ```
   ai-agency-dashboard
   ```

6. **Copy the token** (looks like):
   ```
   eyJhIjoiZjk0Z...
   ```

---

## Step 3: Configure Tunnel

### In Cloudflare Dashboard:

**Add Public Hostname:**

| Setting | Value |
|---------|-------|
| Subdomain | `agency` (or your choice) |
| Domain | `yourdomain.com` |
| Path | (leave blank) |
| Type | HTTP |
| URL | `192.168.0.155:3333` |

**Example:**
```
agency.yourdomain.com → http://192.168.0.155:3333
```

---

## Step 4: Start the Tunnel

### If using Docker:

Update the docker-compose with your token:

```yaml
command: tunnel --no-autoupdate run --token eyJhIjoiZjk0Z...
```

Start container:
```bash
docker-compose up -d
```

### If using binary:

```bash
# Authenticate (one time)
cloudflared tunnel login

# Create tunnel config
cloudflared tunnel create ai-agency-dashboard

# Route traffic
cloudflared tunnel route dns ai-agency-dashboard agency.yourdomain.com

# Start tunnel
cloudflared tunnel run ai-agency-dashboard
```

---

## Step 5: Verify

Your dashboard is now accessible at:
```
https://agency.yourdomain.com
```

✅ **SSL certificate included**
✅ **DDoS protection**
✅ **No port forwarding needed**
✅ **Works from anywhere**

---

## Quick Reference

### Start Everything

```bash
# Terminal 1: Start dashboard
cd /home/node/.openclaw/workspace/agency
./start.sh start

# Terminal 2: Start tunnel (if not using Docker)
cloudflared tunnel run ai-agency-dashboard
```

### Check Status

```bash
# Dashboard
./start.sh status

# Cloudflare tunnel
cloudflared tunnel info ai-agency-dashboard
```

### Update Tunnel

```bash
# Docker
kubectl rollout restart deployment cloudflared-agency

# Binary
cloudflared update
```

---

## Security Notes

- Tunnel uses encrypted connection (TLS)
- No inbound ports opened on your network
- Cloudflare provides DDoS protection
- You can add Access policies (require login)

### Optional: Add Authentication

In Cloudflare Zero Trust:
1. Go to Access → Applications
2. Create new application
3. Add your domain `agency.yourdomain.com`
4. Configure login methods (Google, GitHub, etc.)

---

## Troubleshooting

### Dashboard not loading
```bash
# Check if running
curl http://192.168.0.155:3333/api/health

# Check logs
tail -f /home/node/.openclaw/workspace/agency/server.log
```

### Tunnel not connecting
```bash
# Test tunnel
cloudflared tunnel info ai-agency-dashboard

# Check DNS
nslookup agency.yourdomain.com
```

### Permission denied
```bash
# Fix permissions
chmod +x /home/node/.openclaw/workspace/agency/start.sh
```

---

## Alternative: Local Network Only

If you don't want Cloudflare, just use local access:

```
http://192.168.0.155:3333
```

Works from any device on your home network.

---

## Need Help?

1. **Cloudflare docs:** https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/
2. **Jarvis:** Ask me to troubleshoot any issues
3. **TrueNAS forums:** For Docker/container issues

---

## Summary

| Component | Local URL | Public URL (after setup) |
|-----------|-----------|--------------------------|
| Dashboard | http://192.168.0.155:3333 | https://agency.yourdomain.com |
| API | http://192.168.0.155:3333/api | https://agency.yourdomain.com/api |

**You're now managing your AI team from anywhere! 🌍**
