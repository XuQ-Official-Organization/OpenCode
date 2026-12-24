export interface AuditExportEvent {
  created_at: string;
  action: string;
  target_type: string;
  target_id: string;
  provider_key: string | null;
  result: string;
  correlation_id: string | null;
}

const safeCsvCell = (value: unknown): string => {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
};

export function serializeAuditEventsCsv(events: AuditExportEvent[]): string {
  const columns: Array<keyof AuditExportEvent> = [
    "created_at", "action", "target_type", "target_id", "provider_key", "result", "correlation_id"
  ];
  const header = columns.map((column) => safeCsvCell(column)).join(",");
  const rows = events.map((event) => columns.map((column) => safeCsvCell(event[column])).join(","));
  return [header, ...rows].join("\r\n") + "\r\n";
}
