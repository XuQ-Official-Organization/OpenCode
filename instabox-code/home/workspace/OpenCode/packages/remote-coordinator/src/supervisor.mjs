/**
 * Runtime Supervisor
 * 
 * Monitors and manages component execution lifecycle.
 * Provides health checks, restart policies, and failure recovery.
 */

import { Fencing } from './fencing.mjs';
import { TaskScheduler } from './scheduler.mjs';
import { z } from 'zod';

const HealthCheckSchema = z.object({
  resourceId: z.string(),
  status: z.enum(['healthy', 'degraded', 'unhealthy']),
  timestamp: z.date(),
  message: z.string().optional(),
  metrics: z.record(z.any()).optional()
});

export class RuntimeSupervisor {
  constructor(options = {}) {
    this.options = {
      healthCheckInterval: options.healthCheckInterval || 30000,
      maxRestarts: options.maxRestarts || 3,
      restartDelay: options.restartDelay || 5000,
      healthCheckTimeout: options.healthCheckTimeout || 10000,
      ...options
    };
    
    this.healthChecks = new Map();
    this.restartCounts = new Map();
    this.fencing = new Fencing();
    this.scheduler = new TaskScheduler();
    this.running = false;
  }

  async start() {
    if (this.running) return;
    this.running = true;
    await this.runHealthChecks();
  }

  async stop() {
    this.running = false;
  }

  registerHealthCheck(resourceId, checkFn) {
    this.healthChecks.set(resourceId, checkFn);
    this.restartCounts.set(resourceId, 0);
  }

  unregisterHealthCheck(resourceId) {
    this.healthChecks.delete(resourceId);
    this.restartCounts.delete(resourceId);
  }

  async runHealthChecks() {
    while (this.running) {
      try {
        for (const [resourceId, checkFn] of this.healthChecks) {
          await this.checkResource(resourceId, checkFn);
        }
        await this.sleep(this.options.healthCheckInterval);
      } catch (error) {
        console.error('Supervisor health check error:', error);
        await this.sleep(this.options.healthCheckInterval * 2);
      }
    }
  }

  async checkResource(resourceId, checkFn) {
    try {
      const result = await Promise.race([
        checkFn(),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Health check timeout')), this.options.healthCheckTimeout)
        )
      ]);
      
      const health = {
        resourceId,
        status: result.status || 'healthy',
        timestamp: new Date(),
        message: result.message,
        metrics: result.metrics
      };
      
      if (health.status === 'unhealthy') {
        await this.handleUnhealthyResource(resourceId, health);
      }
      
      return health;
    } catch (error) {
      const health = {
        resourceId,
        status: 'unhealthy',
        timestamp: new Date(),
        message: error.message
      };
      
      await this.handleUnhealthyResource(resourceId, health);
      return health;
    }
  }

  async handleUnhealthyResource(resourceId, health) {
    const restarts = this.restartCounts.get(resourceId) || 0;
    
    if (restarts < this.options.maxRestarts) {
      console.warn(`Resource ${resourceId} unhealthy, attempting restart (${restarts + 1}/${this.options.maxRestarts})`);
      
      try {
        await this.restartResource(resourceId);
        this.restartCounts.set(resourceId, restarts + 1);
      } catch (error) {
        console.error(`Failed to restart ${resourceId}:`, error);
      }
    } else {
      console.error(`Resource ${resourceId} exceeded max restarts, marking as failed`);
      await this.markResourceFailed(resourceId, health);
    }
  }

  async restartResource(resourceId) {
    // Use fencing to ensure only one restart happens at a time
    const leaseId = crypto.randomUUID();
    const fenceResult = await this.fencing.acquireLock(resourceId, 'supervisor', leaseId, 60);
    
    if (!fenceResult.success) {
      throw new Error('Could not acquire fence lock for restart');
    }
    
    try {
      // Emit restart event
      await this.emitEvent(resourceId, 'restart_initiated');
      
      // Wait a bit before restart
      await this.sleep(this.options.restartDelay);
      
      // Emit restart completed
      await this.emitEvent(resourceId, 'restart_completed');
      
    } finally {
      this.fencing.releaseLock(resourceId, leaseId);
    }
  }

  async markResourceFailed(resourceId, health) {
    await this.emitEvent(resourceId, 'resource_failed', { 
      reason: health.message,
      timestamp: health.timestamp
    });
  }

  async emitEvent(resourceId, eventType, details = null) {
    // This would typically log to an audit trail
    console.log(`[Supervisor] ${eventType} for ${resourceId}`, details);
  }

  getMetrics() {
    return {
      running: this.running,
      healthChecks: this.healthChecks.size,
      restartCounts: Object.fromEntries(this.restartCounts),
      healthCheckInterval: this.options.healthCheckInterval
    };
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  close() {
    this.running = false;
    this.healthChecks.clear();
    this.restartCounts.clear();
    this.fencing.close();
    this.scheduler.close();
  }
}

export default RuntimeSupervisor;