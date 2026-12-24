/**
 * OpenCode Remote Coordinator
 * 
 * Main entry point for the distributed component intelligence platform.
 * Provides unified management of Skills, Tools, and Subagents across
 * multiple nodes.
 */

import { TaskLedger } from './ledger.mjs';
import { ComponentRegistry } from './registry.mjs';
import { TaskScheduler } from './scheduler.mjs';
import { Fencing } from './fencing.mjs';
import { QuotaManager } from './quota.mjs';
import { RuntimeSupervisor } from './supervisor.mjs';
import { Monitor } from './monitor.mjs';
import { CredentialBroker } from './broker.mjs';

export {
  TaskLedger,
  ComponentRegistry,
  TaskScheduler,
  Fencing,
  QuotaManager,
  RuntimeSupervisor,
  Monitor,
  CredentialBroker
};

export class RemoteCoordinator {
  constructor(options = {}) {
    this.options = {
      dbPath: ':memory:',
      healthCheckInterval: 30000,
      maxWorkers: 50,
      defaultTimeout: 300000,
      ...options
    };
    
    this.initialized = false;
  }

  async initialize() {
    if (this.initialized) return;
    
    this.ledger = new TaskLedger(this.options.dbPath);
    this.registry = new ComponentRegistry(this.options.dbPath);
    this.scheduler = new TaskScheduler({
      maxConcurrent: this.options.maxWorkers,
      defaultTimeout: this.options.defaultTimeout
    });
    this.fencing = new Fencing(this.options.dbPath);
    this.quota = new QuotaManager(this.options.dbPath);
    this.supervisor = new RuntimeSupervisor({
      healthCheckInterval: this.options.healthCheckInterval
    });
    this.monitor = new Monitor(this.options.dbPath);
    this.broker = new CredentialBroker(this.options.dbPath);
    
    this.initialized = true;
    console.log('Remote Coordinator initialized');
  }

  async shutdown() {
    if (!this.initialized) return;
    
    this.ledger?.close();
    this.registry?.close();
    this.scheduler?.close();
    this.fencing?.close();
    this.quota?.close();
    this.supervisor?.close();
    this.monitor?.close();
    this.broker?.close();
    
    this.initialized = false;
    console.log('Remote Coordinator shut down');
  }

  // Component Registry methods
  registerComponent(component) {
    return this.registry.register(component);
  }

  getComponent(id) {
    return this.registry.get(id);
  }

  searchComponents(query, filters, limit, offset) {
    return this.registry.search(query, filters, limit, offset);
  }

  // Task Management methods
  scheduleTask(type, payload, options) {
    return this.scheduler.schedule(type, payload, options);
  }

  getTask(id) {
    return this.ledger.getTask(id);
  }

  // Credential Management methods
  storeCredential(credential) {
    return this.broker.store(credential);
  }

  getCredential(id, decrypt) {
    return this.broker.get(id, decrypt);
  }

  // Monitoring methods
  getMetrics() {
    return {
      scheduler: this.scheduler.getMetrics(),
      supervisor: this.supervisor.getMetrics(),
      health: this.monitor.getHealthSummary()
    };
  }

  async start() {
    await this.initialize();
    await this.scheduler.start();
    await this.supervisor.start();
  }

  async stop() {
    await this.scheduler.stop();
    await this.supervisor.stop();
    await this.shutdown();
  }
}

export default RemoteCoordinator;