export const PROTAGONIST_PHOTO_CASCADE = Symbol('PROTAGONIST_PHOTO_CASCADE');

export interface ProtagonistPhotoCascade {
  deleteByProfile(userId: string, profileId: string): Promise<void>;
}
