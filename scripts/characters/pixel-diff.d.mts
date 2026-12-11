import type { DecodedPng } from './png.mjs';

export const CHANNEL_THRESHOLD: number;
export const THRESHOLDS: {
  room: { maxRatio: number; maxCluster: number };
  sheet: { maxRatio: number; minIou: number };
};

export interface PanelMetrics {
  sizeMismatch: boolean;
  ratio: number;
  cluster: number;
  iou: number;
  diffPixels: number;
  bboxArea: number;
  mask: Uint8Array | null;
  silA: Uint8Array | null;
  silB: Uint8Array | null;
}

export interface Waiver {
  pattern: string;
  reason: string;
  ticked: boolean;
}

export function comparePanel(
  a: DecodedPng,
  b: DecodedPng,
  background: [number, number, number]
): PanelMetrics;
export function judge(cls: 'room' | 'sheet', metrics: PanelMetrics): string[];
export function parseWaivers(text: string): Waiver[];
export function waiverFor(id: string, waivers: Waiver[]): Waiver | null;
