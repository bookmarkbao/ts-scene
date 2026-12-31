import type { Mission, ObjectDef, SceneDef } from '../src/types'
type Bytes = Uint8Array
export interface About { zh: string; en: string }
export interface From { title: string; zh: string; author: string }
export interface Opened { base: string; scene: SceneDef; objects: Record<string, ObjectDef>; missions: Mission[]; files: Map<string, Bytes>; about: About; author: string; from: From | null; shots: Bytes[]; voice: { name: string; clips: Map<string, Bytes> } | null }
/** 广场上的一条。shots 和 url 是相对清单的地址 */
export interface Card { id: string; title: string; zh: string; about: About; author: string; from: From | null; words: { w: string; zh: string; r?: string }[]; rooms: { id: string; title: string; zh: string }[]; missions: { title: string; zh: string }[]; acts: number; lessons: number; credits: string[]; voice: { name: string; count: number } | null; shots: string[]; url?: string; bytes: number; v: string; at: number; builtin?: boolean; mine?: boolean }
export type Summary = Omit<Card, 'id' | 'shots' | 'url' | 'bytes' | 'v' | 'at' | 'builtin' | 'mine'>
export function used(o: ObjectDef): string[]
export function photo(b: Bytes): '' | 'jpg' | 'png' | 'webp'
export function openPack(names: string[], get: (name: string) => Bytes | null): Opened
export function assemble(s: SceneDef & { objects: Record<string, ObjectDef> }, missions: Mission[] | undefined, binOf: (id: string) => Bytes): { scene: SceneDef & { objects: Record<string, ObjectDef>; missions?: Mission[] }; bin: Uint8Array<ArrayBuffer> | null }
export function describe(o: Partial<Opened> & Pick<Opened, 'scene' | 'objects'>): Summary
