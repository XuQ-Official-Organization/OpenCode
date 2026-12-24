/**
 * Task Scheduler
 * 
 * Manages task scheduling, prioritization, and execution coordination.
 * Provides bounded concurrency, queuing, timeouts, and retry policies.
 */

import { TaskLedger } from './ledger.mjs';
import { z } from 'zod';

const ScheduleConfigSchema = z.object({
  maxConcurrent: z.number().int().min(1).max(1000).default(10),
  defaultTimeout: z.number().int().min(1000).max(3600000).default(300000),
  maxRetries: z.number().int().min(0).max(10).default(3),
  retryBackoff: z.enum(['fixed', 'exponential', 'linear']).default('exponential'),
  queueMaxSize: z.number().int().min(1).max(10000).default(1000)
});

export class TaskScheduler {
  constructor(options = {}) {
    this.config = ScheduleConfigSchema.parse(options);
    this.ledger = new TaskLedger();
    this.running = false;
    this.workers = new Map();
    this.queues = new Map();
  }

  async start() {
    if (this.running) return;
    this.running = true;
    await this.runScheduler();
  }

  async stop() {
    this.running = false;
  }

  async schedule(type, payload, options = {}) {
    const taskId = crypto.randomUUID();
    
    const task = {
      id: taskId,
      ownerId: options.ownerId || 'system',
      type,
      status: 'pending',
      priority: options.priority || 50,
      payload,
      maxRetries: options.maxRetries !== undefined ? options.maxRetries : this.config.maxRetries,
      createdAt: new Date(),
      fenceEpoch: 0
    };
    
    this.ledger.createTask(task);
    return taskId;
  }

  async runScheduler() {
    while (this.running) {
      try {
        // Get pending tasks
        const pending = this.ledger.listTasks({ status: 'pending' }, 100, 0);
        
        for (const task of pending) {
          if (!this.running) break;
          
          // Check if we can run more workers
          if (this.workers.size < this.config.maxConcurrent) {
            this.spawnWorker(task);
          } else {
            // Queue the task
            await this.enqueueTask(task);
          }
        }
        
        await this.sleep(1000);
      } catch (error) {
        console.error('Scheduler error:', error);
        await this.sleep(5000);
      }
    }
  }

  spawnWorker(task) {
    const workerId = crypto.randomUUID();
    
    const worker = {
      id: workerId,
      taskId: task.id,
      startedAt: Date.now(),
      status: 'running'
    };
    
    this.workers.set(workerId, worker);
    
    // Try to acquire lease
    const leaseId = crypto.randomUUID();
    const acquired = this.ledger.acquireLease(task.id, leaseId);
    
    if (!acquired) {
      this.workers.delete(workerId);
      return;
    }
    
    // Set timeout
    const timeout = task.maxRetries > 0 ? this.config.defaultTimeout * task.retries : this.config.defaultTimeout;
    
    setTimeout(() => {
      this.handleWorkerTimeout(workerId, task.id);
    }, timeout);
    
    // Emit task started
    this.ledger.updateTask(task.id, { 
      status: 'running',
      casLease: leaseId,
      startedAt: new Date()
    });
    
    return workerId;
  }

  async handleWorkerTimeout(workerId, taskId) {
    const worker = this.workers.get(workerId);
    if (!worker || worker.taskId !== taskId) return;
    
    // Mark as failed and retry if possible
    const task = this.ledger.getTask(taskId);
    if (task && task.retries < task.maxRetries) {
      await this.ledger.updateTask(taskId, {
        error: 'timeout',
        retries: task.retries + 1,
        status: 'pending'
      });
    } else {
      await this.ledger.updateTask(taskId, {
        error: 'timeout',
        status: 'failed'
      });
    }
    
    this.workers.delete(workerId);
  }

  async completeTask(taskId, result) {
    await this.ledger.updateTask(taskId, {
      result,
      status: 'completed',
      completedAt: new Date()
    });
  }

  async failTask(taskId, error) {
    const task = this.ledger.getTask(taskId);
    if (!task) return false;
    
    if (task.retries < task.maxRetries) {
      await this.ledger.updateTask(taskId, {
        error,
        retries: task.retries + 1,
        status: 'pending'
      });
    } else {
      await this.ledger.updateTask(taskId, {
        error,
        status: 'failed'
      });
    }
    
    return true;
  }

  async enqueueTask(task) {
    const queueName = task.type;
    if (!this.queues.has(queueName)) {
      this.queues.set(queueName, []);
    }
    
    const queue = this.queues.get(queueName);
    if (queue.length < this.config.queueMaxSize) {
      queue.push(task);
      return true;
    }
    
    return false; // Queue full
  }

  async dequeueTask(type) {
    const queue = this.queues.get(type);
    if (queue && queue.length > 0) {
      return queue.shift();
    }
    return null;
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  getMetrics() {
    return {
      running: this.running,
      workers: this.workers.size,
      maxWorkers: this.config.maxConcurrent,
      queues: Array.from(this.queues.entries()).map(([type, queue]) => ({
        type,
        size: queue.length
      }))
    };
  }

  close() {
    this.running = false;
    this.workers.clear();
    this.queues.clear();
    this.ledger.close();
  }
}

export default TaskScheduler;