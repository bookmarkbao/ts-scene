import type { Mission, ObjectDef, SceneDef } from '../src/types'
export function listLines(packs: [string, SceneDef & { objects: Record<string, ObjectDef>; missions?: Mission[] }][]): { lines: { key: string; en: string; zh: string; kind: string }[] }
