interface Shape<T> { safeParse(v: unknown): { success: true; data: T } | { success: false } }
export const CARD: Shape<import('../scripts/share.mjs').Card>
export const PLAZA: Shape<{ name: string; scenes: unknown[] }>
