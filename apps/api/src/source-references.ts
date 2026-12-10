import { documentAccess } from "./document-access.js";

// Both predicates use the same request principal ($1) and workspace ($2).
export const policySourceAccess = `${documentAccess} AND NOT d.legal_only`;

export const legalSourceAccess = `${documentAccess} AND d.legal_only
 AND s.rights='permitted'
 AND EXISTS (SELECT 1 FROM legal_curators curator
   WHERE (curator.workspace_id,curator.user_id)=(d.workspace_id,$1))`;

export const legalSourceJoins = `FROM legal_instruments i JOIN documents d ON
 (i.workspace_id,i.document_id)=(d.workspace_id,d.id)
 JOIN legal_sources s ON (i.workspace_id,i.source_id)=(s.workspace_id,s.id)`;

export function passageText(text: string, start: number, end: number) {
  const splitsPair = (offset: number) =>
    text.charCodeAt(offset - 1) >= 0xd800 &&
    text.charCodeAt(offset - 1) <= 0xdbff &&
    text.charCodeAt(offset) >= 0xdc00 &&
    text.charCodeAt(offset) <= 0xdfff;
  if (end > text.length || splitsPair(start) || splitsPair(end)) return;
  const value = text.slice(start, end);
  return value.trim() && !value.includes("\0") ? value : undefined;
}
