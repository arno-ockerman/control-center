#!/usr/bin/env node
import { program } from 'commander';
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TASKS_FILE = join(__dirname, 'tasks.json');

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

// Format relative time
function timeAgo(date) {
  const seconds = Math.floor((new Date() - new Date(date)) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// Get color for agent
function agentColor(agentId) {
  const colors = {
    jarvis: chalk.hex('#FF6B35'),
    mike: chalk.hex('#3B82F6'),
    kate: chalk.hex('#EC4899')
  };
  return colors[agentId] || chalk.white;
}

// Get priority color
function priorityColor(priority) {
  const colors = {
    high: chalk.red,
    medium: chalk.yellow,
    low: chalk.gray
  };
  return colors[priority] || chalk.white;
}

program
  .name('agency')
  .description('AI Agency Task Management')
  .version('1.0.0');

// List all tasks
program
  .command('board')
  .alias('b')
  .description('Show task board')
  .option('-a, --agent <agent>', 'Filter by agent (jarvis|mike|kate)')
  .option('-c, --column <column>', 'Filter by column')
  .action((options) => {
    const tasks = loadTasks();
    
    console.log(chalk.green('\n📋 AI Agency Task Board\n'));
    console.log(chalk.gray(`Last updated: ${timeAgo(tasks.lastUpdated)}\n`));

    // Filter tasks
    let filtered = tasks.tasks;
    if (options.agent) {
      filtered = filtered.filter(t => t.assignee === options.agent);
    }
    if (options.column) {
      filtered = filtered.filter(t => t.column === options.column);
    }

    // Group by column
    const byColumn = {};
    tasks.columns.forEach(col => {
      byColumn[col.id] = {
        ...col,
        tasks: filtered.filter(t => t.column === col.id)
      };
    });

    // Display columns
    tasks.columns.forEach(col => {
      const column = byColumn[col.id];
      const color = col.id === 'done' ? chalk.green : 
                    col.id === 'approval-requested' ? chalk.magenta :
                    col.id === 'in-progress' ? chalk.yellow : chalk.white;
      
      console.log(color.bold(`${column.name} (${column.tasks.length})`));
      console.log(color('─'.repeat(40)));

      if (column.tasks.length === 0) {
        console.log(chalk.gray('  No tasks\n'));
        return;
      }

      column.tasks.forEach(task => {
        const agent = tasks.agents.find(a => a.id === task.assignee);
        const priority = priorityColor(task.priority)(`[${task.priority.toUpperCase()}]`);
        const assignee = agentColor(task.assignee)(`@${agent.name}`);
        const progress = task.progress > 0 ? chalk.gray(` ${task.progress}%`) : '';
        
        console.log(`  ${priority} ${chalk.white.bold(task.title)}${progress}`);
        console.log(`     ${assignee} ${chalk.gray('•')} ${chalk.gray(timeAgo(task.updated))}`);
        if (task.notes) {
          console.log(`     ${chalk.gray('💡 ' + task.notes.slice(0, 50))}${task.notes.length > 50 ? '...' : ''}`);
        }
        console.log();
      });
    });
  });

// Show task details
program
  .command('task <id>')
  .alias('t')
  .description('Show task details')
  .action((id) => {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === id);
    
    if (!task) {
      console.log(chalk.red(`Task ${id} not found`));
      return;
    }

    const agent = tasks.agents.find(a => a.id === task.assignee);
    const column = tasks.columns.find(c => c.id === task.column);

    console.log(chalk.green(`\n📝 ${task.title}\n`));
    console.log(chalk.gray(`ID: ${task.id}`));
    console.log(`Status: ${column.name}`);
    console.log(`Assignee: ${agentColor(task.assignee)(agent.name)}`);
    console.log(`Priority: ${priorityColor(task.priority)(task.priority.toUpperCase())}`);
    console.log(`Progress: ${task.progress}%`);
    console.log(`\n${chalk.white(task.description)}\n`);
    
    if (task.labels.length > 0) {
      console.log(`Labels: ${task.labels.map(l => chalk.cyan(`#${l}`)).join(' ')}`);
    }
    
    console.log(`\nCreated: ${new Date(task.created).toLocaleDateString()}`);
    console.log(`Updated: ${timeAgo(task.updated)}`);
    
    if (task.due) {
      const due = new Date(task.due);
      const isOverdue = due < new Date();
      console.log(`Due: ${isOverdue ? chalk.red(due.toLocaleDateString()) : chalk.yellow(due.toLocaleDateString())}`);
    }

    if (task.notes) {
      console.log(`\n${chalk.yellow('Notes:')}`);
      console.log(task.notes);
    }

    if (task.approval) {
      console.log(`\n${chalk.magenta('Approval Requested:')}`);
      console.log(`Status: ${task.approval.status}`);
      console.log(`Notes: ${task.approval.notes}`);
    }
    console.log();
  });

// List approvals
program
  .command('approvals')
  .alias('a')
  .description('Show pending approvals')
  .action(() => {
    const tasks = loadTasks();
    
    console.log(chalk.magenta('\n🎯 Pending Approvals\n'));

    if (tasks.approvals.length === 0) {
      console.log(chalk.gray('No approvals pending\n'));
      return;
    }

    tasks.approvals.forEach((approval, i) => {
      const color = approval.priority === 'high' ? chalk.red : chalk.yellow;
      console.log(color(`${i + 1}. ${approval.title}`));
      console.log(chalk.gray(`   Type: ${approval.type} • Requested: ${timeAgo(approval.requestedAt)}`));
      console.log(chalk.white(`   ${approval.details.slice(0, 80)}${approval.details.length > 80 ? '...' : ''}`));
      
      if (approval.taskId) {
        const task = tasks.tasks.find(t => t.id === approval.taskId);
        if (task) {
          console.log(chalk.gray(`   Task: ${task.id}`));
        }
      }
      console.log();
    });
  });

// Daily standup
program
  .command('standup')
  .alias('s')
  .description('Generate daily standup report')
  .action(() => {
    const tasks = loadTasks();
    const today = new Date().toDateString();

    console.log(chalk.green(`\n📅 Daily Standup - ${today}\n`));

    // Yesterday's completions
    const yesterdayDone = tasks.tasks.filter(t => 
      t.column === 'done' && 
      new Date(t.updated).toDateString() === today
    );

    console.log(chalk.bold('✅ Yesterday\'s Completions:'));
    if (yesterdayDone.length === 0) {
      console.log(chalk.gray('  No tasks completed yesterday\n'));
    } else {
      yesterdayDone.forEach(t => {
        const agent = tasks.agents.find(a => a.id === t.assignee);
        console.log(`  • ${t.title} ${chalk.gray(`by ${agent.name}`)}`);
      });
      console.log();
    }

    // In progress
    const inProgress = tasks.tasks.filter(t => t.column === 'in-progress');
    console.log(chalk.bold('⚡ In Progress:'));
    inProgress.forEach(t => {
      const agent = tasks.agents.find(a => a.id === t.assignee);
      console.log(`  • ${t.title} ${chalk.gray(`(${t.progress}%) by ${agent.name}`)}`);
    });
    console.log();

    // Blocked
    const blocked = tasks.tasks.filter(t => 
      t.notes?.toLowerCase().includes('blocked') || 
      t.notes?.toLowerCase().includes('waiting')
    );
    if (blocked.length > 0) {
      console.log(chalk.bold('🚧 Blocked:'));
      blocked.forEach(t => {
        const agent = tasks.agents.find(a => a.id === t.assignee);
        console.log(chalk.yellow(`  • ${t.title} ${chalk.gray(`by ${agent.name}`)}`));
        console.log(chalk.gray(`    ${t.notes}`));
      });
      console.log();
    }

    // Need approval
    const needApproval = tasks.tasks.filter(t => t.column === 'approval-requested');
    if (needApproval.length > 0) {
      console.log(chalk.bold('🎯 Requires Approval:'));
      needApproval.forEach(t => {
        console.log(chalk.magenta(`  • ${t.title}`));
      });
      console.log();
    }

    // Today's priorities
    const highPriority = tasks.tasks.filter(t => 
      t.priority === 'high' && 
      (t.column === 'assigned' || t.column === 'in-progress')
    );
    
    console.log(chalk.bold('📌 Today\'s Priorities:'));
    highPriority.slice(0, 3).forEach((t, i) => {
      const agent = tasks.agents.find(a => a.id === t.assignee);
      console.log(`  ${i + 1}. ${t.title} ${chalk.gray(`[${agent.name}]`)}`);
    });
    console.log();
  });

// Team status
program
  .command('team')
  .description('Show team status')
  .action(() => {
    const tasks = loadTasks();
    
    console.log(chalk.green('\n👥 Team Status\n'));

    tasks.agents.forEach(agent => {
      const agentTasks = tasks.tasks.filter(t => t.assignee === agent.id);
      const inProgress = agentTasks.filter(t => t.column === 'in-progress').length;
      const assigned = agentTasks.filter(t => t.column === 'assigned').length;
      const review = agentTasks.filter(t => t.column === 'review').length;
      const done = agentTasks.filter(t => t.column === 'done').length;

      const color = agentColor(agent.id);
      console.log(color.bold(`${agent.name} - ${agent.role}`));
      console.log(`  Model: ${chalk.gray(agent.model)}`);
      console.log(`  Active: ${inProgress} in-progress, ${assigned} assigned, ${review} in review`);
      console.log(`  Completed: ${chalk.green(done)} tasks`);
      console.log();
    });
  });

// Add new task
program
  .command('add <title>')
  .description('Add new task')
  .requiredOption('-a, --agent <agent>', 'Assignee (jarvis|mike|kate)')
  .option('-p, --priority <priority>', 'Priority (high|medium|low)', 'medium')
  .option('-d, --description <desc>', 'Description')
  .option('-l, --labels <labels>', 'Comma-separated labels')
  .action((title, options) => {
    const tasks = loadTasks();
    
    const newTask = {
      id: `task-${String(tasks.tasks.length + 1).padStart(3, '0')}`,
      title,
      description: options.description || '',
      column: 'backlog',
      assignee: options.agent,
      priority: options.priority,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      due: null,
      progress: 0,
      labels: options.labels ? options.labels.split(',').map(l => l.trim()) : [],
      approval: null,
      notes: ''
    };

    tasks.tasks.push(newTask);
    saveTasks(tasks);

    console.log(chalk.green(`\n✅ Task created: ${newTask.id}`));
    console.log(`Title: ${title}`);
    console.log(`Assignee: ${agentColor(options.agent)(options.agent)}\n`);
  });

// Move task
program
  .command('move <id> <column>')
  .description('Move task to different column')
  .action((id, column) => {
    const tasks = loadTasks();
    const task = tasks.tasks.find(t => t.id === id);
    
    if (!task) {
      console.log(chalk.red(`Task ${id} not found`));
      return;
    }

    const validColumns = tasks.columns.map(c => c.id);
    if (!validColumns.includes(column)) {
      console.log(chalk.red(`Invalid column: ${column}`));
      console.log(`Valid: ${validColumns.join(', ')}`);
      return;
    }

    const oldColumn = task.column;
    task.column = column;
    task.updated = new Date().toISOString();
    
    saveTasks(tasks);

    console.log(chalk.green(`\n✅ Moved ${id}`));
    console.log(`${chalk.gray(oldColumn)} → ${chalk.white(column)}\n`);
  });

program.parse();
