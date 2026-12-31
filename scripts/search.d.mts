export function rank<T extends { name: string }>(list: T[], query: string, limit?: number): (T & { score: number })[]
