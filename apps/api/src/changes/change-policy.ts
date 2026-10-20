import { createHash } from 'node:crypto';
import type { Request } from 'express';

const documentation = /^\/api\/(?:sites|buildings|floors|rooms|racks|rackdevices|rack-devices|rack-device-categories|vlans|switches|ports|patchpanels|outlets|devices|equipment|equipment-types|subnets|ipam|ip-reservations|patchplans|resources|documentation|walkthroughs|floor-plans|import|topology|integrations)(?:\/|$)/;
export const isDocumentationPath = (path: string) => documentation.test(new URL(path, 'http://localhost').pathname);
export function isReadOnlyOperation(method: string, path: string, body?: Record<string, unknown>) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  if (method === 'POST' && /^\/api\/(?:topology\/scan|switches\/\d+\/(?:snmp-test|poll-status|link-status)|import\/switches\/\d+\/(?:configuration\/preview|ssh\/(?:fetch|preview))|resources\/integrations\/\d+\/preview|integrations\/(?:\d+\/(?:fetch|preview)|address-preview)|patchplans\/\d+\/check)$/.test(path)) return true;
  return body?.dryRun === true && /^(?:POST|PATCH)$/.test(method) && /^\/api\/(?:import\/(?:devices|outlets|connections)|switches\/\d+\/ports|patchpanels\/\d+\/(?:bulk-patch|assign-outlets))$/.test(path);
}
export function requiresApproval(method: string, path: string, body?: Record<string, unknown>) {
  return isDocumentationPath(path) && !isReadOnlyOperation(method, new URL(path, 'http://localhost').pathname, body);
}
export type StagedFile = { fieldname: string; originalname: string; mimetype: string; content: string };
type UploadedFileData = { fieldname: string; originalname: string; mimetype: string; buffer: Buffer };
export type ChangePayload = { body: Record<string, unknown>; files: StagedFile[] };
export function reviewFiles(payload: ChangePayload): StagedFile[] {
  const body = payload.body;
  return [...payload.files, ...(body.category === 'ATTACHMENT' && typeof body.content === 'string' && typeof body.contentType === 'string' ? [{ fieldname: 'content', originalname: String(body.name ?? 'anhang').slice(0, 255), mimetype: body.contentType, content: body.content }] : [])];
}
export function requestPayload(request: Request): ChangePayload {
  const files = (request as Request & { file?: UploadedFileData; files?: UploadedFileData[] | Record<string, UploadedFileData[]> });
  const all = files.file ? [files.file] : Array.isArray(files.files) ? files.files : Object.values(files.files ?? {}).flat();
  return { body: request.body ?? {}, files: all.map(file => ({ fieldname: file.fieldname, originalname: file.originalname, mimetype: file.mimetype, content: file.buffer.toString('base64') })) };
}
function canonical(value: unknown): string {
  if (value === undefined) return 'null';
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  return JSON.stringify(value);
}
export function changeHash(method: string, path: string, payload: ChangePayload) {
  const url = new URL(path, 'http://localhost'); url.searchParams.sort();
  return createHash('sha256').update(canonical({ method, path: url.pathname + url.search, payload })).digest('hex');
}
