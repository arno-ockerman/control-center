#!/bin/bash

# AI Agency Dashboard Server Startup Script
# Usage: ./start.sh [start|stop|restart|status]

PORT=3333
PIDFILE=/tmp/agency-dashboard.pid
LOGFILE=/home/node/.openclaw/workspace/agency/server.log

case "$1" in
  start)
    if [ -f $PIDFILE ] && kill -0 $(cat $PIDFILE) 2>/dev/null; then
      echo "✓ Server already running (PID: $(cat $PIDFILE))"
      echo "  Dashboard: http://192.168.0.155:$PORT"
      exit 0
    fi
    
    echo "🚀 Starting AI Agency Dashboard Server..."
    echo "   Port: $PORT"
    echo "   Logs: $LOGFILE"
    
    nohup node server.js > $LOGFILE 2>&1 &
    echo $! > $PIDFILE
    
    sleep 2
    
    if kill -0 $(cat $PIDFILE) 2>/dev/null; then
      echo ""
      echo "✅ Server started successfully!"
      echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
      echo "Dashboard: http://192.168.0.155:$PORT"
      echo "Local:     http://localhost:$PORT"
      echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
    else
      echo "❌ Failed to start server"
      exit 1
    fi
    ;;
    
  stop)
    if [ -f $PIDFILE ] && kill -0 $(cat $PIDFILE) 2>/dev/null; then
      echo "🛑 Stopping server (PID: $(cat $PIDFILE))..."
      kill $(cat $PIDFILE)
      rm -f $PIDFILE
      echo "✅ Server stopped"
    else
      echo "✗ Server not running"
    fi
    ;;
    
  restart)
    $0 stop
    sleep 1
    $0 start
    ;;
    
  status)
    if [ -f $PIDFILE ] && kill -0 $(cat $PIDFILE) 2>/dev/null; then
      echo "✅ Server is running (PID: $(cat $PIDFILE))"
      echo "   Dashboard: http://192.168.0.155:$PORT"
      echo "   Logs:      tail -f $LOGFILE"
    else
      echo "✗ Server not running"
    fi
    ;;
    
  logs)
    echo "📋 Showing logs (Ctrl+C to exit)..."
    tail -f $LOGFILE
    ;;
    
  *)
    echo "Usage: $0 {start|stop|restart|status|logs}"
    echo ""
    echo "Commands:"
    echo "  start    - Start the dashboard server"
    echo "  stop     - Stop the server"
    echo "  restart  - Restart the server"
    echo "  status   - Check if server is running"
    echo "  logs     - View server logs"
    exit 1
    ;;
esac
