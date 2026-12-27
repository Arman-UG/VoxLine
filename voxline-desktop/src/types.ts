export type IndicatorKind =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'error'
  | 'fallback_copy';

export interface IndicatorPayload {
  kind: IndicatorKind;
  label: string;
}
