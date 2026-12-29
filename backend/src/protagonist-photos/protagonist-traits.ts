export const ASSISTIVE_DEVICES = [
  'wheelchair',
  'walker',
  'eyeglasses',
  'hearingAid',
  'other',
] as const;

export type AssistiveDevice = (typeof ASSISTIVE_DEVICES)[number];

export interface ProtagonistTraits {
  hairColor?: string;
  hairStyle?: string;
  skinTone?: string;
  eyeColor?: string;
  glasses?: string;
  freckles?: string;
  assistiveDevices?: AssistiveDevice[];
  clothingHints?: string;
  distinguishingFeatures?: string;
}
