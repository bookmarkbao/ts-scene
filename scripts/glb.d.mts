import type { Move, Vec3 } from '../src/types'
export function readGlb(buf: Uint8Array): { size: Vec3; triangles: number; bytes: number; doors: Move[]; nodes: string[] }
