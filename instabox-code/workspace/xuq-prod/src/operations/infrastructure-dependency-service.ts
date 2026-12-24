import type { Env } from "../types";

export type InfrastructureDependencyType = "depends_on" | "binds" | "serves" | "routes_to";

export const INFRASTRUCTURE_DEPENDENCY_TYPES: ReadonlySet<InfrastructureDependencyType> =
  new Set(["depends_on", "binds", "serves", "routes_to"]);

interface DependencyEdge {
  id: string;
  source_resource_id: string;
  target_resource_id: string;
  dependency_type: string;
  note: string;
  created_by: string;
  created_at: string;
}

export interface InfrastructureDependencyGraph {
  nodes: Array<Record<string, unknown>>;
  edges: Array<Record<string, unknown>>;
  counts: { nodes: number; edges: number };
  truncated: boolean;
}

const NODE_LIMIT = 500;
const EDGE_LIMIT = 2000;

export async function addInfrastructureDependency(
  env: Env,
  ownerId: string,
  actorId: string,
  input: { sourceResourceId: string; targetResourceId: string; dependencyType?: InfrastructureDependencyType; note?: string }
): Promise<Record<string, unknown>> {
  const note = (input.note ?? "").trim();
  const dependencyType = input.dependencyType ?? "depends_on";
  if (!input.sourceResourceId || input.sourceResourceId.length > 128) throw new Error("infra_dependency_source_invalid");
  if (!input.targetResourceId || input.targetResourceId.length > 128) throw new Error("infra_dependency_target_invalid");
  if (input.sourceResourceId === input.targetResourceId) throw new Error("infra_dependency_self_reference");
  if (note.length > 500) throw new Error("infra_dependency_note_invalid");
  if (!INFRASTRUCTURE_DEPENDENCY_TYPES.has(dependencyType)) throw new Error("infra_dependency_type_invalid");

  const resources = await env.DB.prepare(
    "SELECT id FROM resource_inventory WHERE owner_id = ? AND id IN (?, ?)"
  ).bind(ownerId, input.sourceResourceId, input.targetResourceId).all<{ id: string }>();
  if (resources.results.length !== 2) throw new Error("infra_dependency_resource_not_found");

  // Cycle guard: refuse an edge that would make the source reachable from its
  // own target (a depends_on cycle among inventory resources).
  const edges = await env.DB.prepare(
    "SELECT id, source_resource_id, target_resource_id FROM infrastructure_dependencies WHERE owner_id = ? LIMIT ?"
  ).bind(ownerId, EDGE_LIMIT).all<DependencyEdge>();
  if (edges.results.length >= EDGE_LIMIT) throw new Error("infra_dependency_graph_too_large");
  const adjacency = new Map<string, string[]>();
  for (const edge of edges.results) {
    const list = adjacency.get(edge.source_resource_id) ?? [];
    list.push(edge.target_resource_id);
    adjacency.set(edge.source_resource_id, list);
  }
  const seen = new Set<string>([input.targetResourceId]);
  const queue = [input.targetResourceId];
  while (queue.length) {
    const current = queue.shift()!;
    if (current === input.sourceResourceId) throw new Error("infra_dependency_cycle");
    for (const next of adjacency.get(current) ?? []) {
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }

  const existing = await env.DB.prepare(
    "SELECT id FROM infrastructure_dependencies WHERE owner_id = ? AND source_resource_id = ? AND target_resource_id = ? AND dependency_type = ?"
  ).bind(ownerId, input.sourceResourceId, input.targetResourceId, dependencyType).first<{ id: string }>();
  if (existing) throw new Error("infra_dependency_duplicate");

  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      "INSERT INTO infrastructure_dependencies (id, owner_id, source_resource_id, target_resource_id, dependency_type, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, ownerId, input.sourceResourceId, input.targetResourceId, dependencyType, note, actorId),
    env.DB.prepare(
      "INSERT INTO infrastructure_dependency_events (id, owner_id, dependency_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'infrastructure_dependency.created', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, id, actorId,
      JSON.stringify({ source_resource_id: input.sourceResourceId, target_resource_id: input.targetResourceId, dependency_type: dependencyType, note }))
  ];
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta?.changes ?? 0) !== 1) throw new Error("infra_dependency_create_failed");
  const dependency = await env.DB.prepare("SELECT * FROM infrastructure_dependencies WHERE id = ? AND owner_id = ?")
    .bind(id, ownerId).first<Record<string, unknown>>();
  if (!dependency) throw new Error("infra_dependency_create_failed");
  return dependency;
}

export async function removeInfrastructureDependency(
  env: Env,
  ownerId: string,
  actorId: string,
  dependencyId: string
): Promise<boolean> {
  const current = await env.DB.prepare("SELECT id FROM infrastructure_dependencies WHERE id = ? AND owner_id = ?")
    .bind(dependencyId, ownerId).first<{ id: string }>();
  if (!current) return false;
  const statements = [
    env.DB.prepare("DELETE FROM infrastructure_dependencies WHERE id = ? AND owner_id = ?")
      .bind(dependencyId, ownerId),
    env.DB.prepare(
      "INSERT INTO infrastructure_dependency_events (id, owner_id, dependency_id, actor_id, event_type, details_json) SELECT ?, ?, ?, ?, 'infrastructure_dependency.removed', ? WHERE changes() = 1"
    ).bind(crypto.randomUUID(), ownerId, dependencyId, actorId, JSON.stringify({ dependency_id: dependencyId }))
  ];
  const results = await env.DB.batch(statements);
  return (results[0]?.meta?.changes ?? 0) === 1;
}

export async function getInfrastructureDependencyGraph(env: Env, ownerId: string): Promise<InfrastructureDependencyGraph> {
  const [nodes, edges] = await Promise.all([
    env.DB.prepare(
      "SELECT id, provider_key, resource_type, external_resource_id, display_name, status FROM resource_inventory WHERE owner_id = ? ORDER BY provider_key, display_name LIMIT ?"
    ).bind(ownerId, NODE_LIMIT).all<Record<string, unknown>>(),
    env.DB.prepare(
      "SELECT d.id, d.source_resource_id, d.target_resource_id, d.dependency_type, d.note, d.created_by, d.created_at, s.display_name AS source_name, s.resource_type AS source_type, t.display_name AS target_name, t.resource_type AS target_type FROM infrastructure_dependencies d JOIN resource_inventory s ON s.id = d.source_resource_id AND s.owner_id = d.owner_id JOIN resource_inventory t ON t.id = d.target_resource_id AND t.owner_id = d.owner_id WHERE d.owner_id = ? ORDER BY d.created_at DESC, d.id DESC LIMIT ?"
    ).bind(ownerId, EDGE_LIMIT).all<Record<string, unknown>>()
  ]);
  return {
    nodes: nodes.results,
    edges: edges.results,
    counts: { nodes: nodes.results.length, edges: edges.results.length },
    truncated: nodes.results.length >= NODE_LIMIT || edges.results.length >= EDGE_LIMIT
  };
}

export async function listInfrastructureDependencyEvents(
  env: Env,
  ownerId: string,
  dependencyId: string,
  limit = 50
): Promise<Array<Record<string, unknown>>> {
  const bounded = Number.isSafeInteger(limit) ? Math.min(Math.max(Number(limit), 1), 200) : 50;
  const result = await env.DB.prepare(
    "SELECT id, dependency_id, actor_id, event_type, details_json, created_at FROM infrastructure_dependency_events WHERE owner_id = ? AND dependency_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, dependencyId, bounded).all<Record<string, unknown>>();
  return result.results;
}