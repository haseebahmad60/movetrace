import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { z } from 'zod';
import { LINE_LENGTH } from '@movetrace/core';

/** The engine's score and its line, as `packPosition` in core writes them. */
export const packedPosition = z.tuple([
  z.union([z.number().int().min(-100_000).max(100_000), z.string().regex(/^#-?\d{1,3}$/)]),
  z
    .string()
    .max(LINE_LENGTH * 6)
    .regex(/^([a-h][1-8][a-h][1-8][qrbn]?( [a-h][1-8][a-h][1-8][qrbn]?)*)?$/),
  z.enum(['repetition', 'fifty_moves']).optional(),
]);

export const analysisSchema = z.object({
  depth: z.number().int().min(1).max(100),
  /** The engine knew the moves before each position (D-274). */
  history: z.literal(true).optional(),
  positions: z.array(packedPosition).min(1).max(1200),
});
export type PackedAnalysis = z.infer<typeof analysisSchema>;

/**
 * Packed here and not in the browser, so the server knows what it stores: it checked every
 * move, and it never unpacks bytes that somebody else made.
 */
export const pack = (a: PackedAnalysis): Buffer => deflateRawSync(JSON.stringify(a));

export const unpack = (data: Buffer) =>
  JSON.parse(inflateRawSync(data).toString('utf8')) as PackedAnalysis;
