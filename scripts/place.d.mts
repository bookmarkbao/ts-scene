import type { Move, ObjectDef, Part, SceneDef, SceneItem, Vec3 } from '../src/types'
export type Scene = SceneDef & { objects: Record<string, ObjectDef> }
export function toId(word: string): string
export function sizeOf(scene: Scene, it: SceneItem): Vec3
export function findSpot(scene: Scene, def: ObjectDef): { at: Vec3; ry?: number; on: string } | null
export function reshape(scene: Scene, id: string, next: { parts: Part[]; credit?: string; rigid?: boolean; doors?: Move[] }): { def: ObjectDef; plan: { it: SceneItem; at: Vec3; ry: number }[] }
export function modelPart(src: string, size: Vec3, target: Vec3): Part
export function newWord(o: { word: string; zh: string; ipa?: string; credit?: string; size: Vec3 }, src: string): ObjectDef
