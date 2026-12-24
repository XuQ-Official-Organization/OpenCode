import type { Env, Project, Shortcut } from "./types";

export async function listProjects(env: Env, ownerId: string): Promise<Project[]> {
  const projects = await env.DB.prepare(
    "SELECT id, name, description, notes, icon, color, kind, parent_id, status, sort_order, created_at, updated_at FROM projects WHERE owner_id = ? ORDER BY sort_order, name"
  ).bind(ownerId).all<Project>();
  const shortcuts = await env.DB.prepare(
    "SELECT s.id, s.project_id, s.title, s.url, s.category, s.description, s.environment, s.provider, s.favorite, s.sort_order, s.created_at, s.updated_at FROM shortcuts s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ? ORDER BY s.sort_order, s.title"
  ).bind(ownerId).all<Shortcut>();
  const byProject = new Map<string, Shortcut[]>();
  for (const shortcut of shortcuts.results) {
    const items = byProject.get(shortcut.project_id) ?? [];
    items.push(shortcut);
    byProject.set(shortcut.project_id, items);
  }
  return projects.results.map((project) => ({ ...project, shortcuts: byProject.get(project.id) ?? [] }));
}

export async function ownsProject(env: Env, ownerId: string, projectId: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT id FROM projects WHERE id = ? AND owner_id = ?")
    .bind(projectId, ownerId).first<{ id: string }>();
  return Boolean(row);
}
