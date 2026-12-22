import { waterHeight, WATER_START } from '@deadair/shared';

/** Height of the flood as drawn this frame; the player controller wades in it. */
export const waterSurface = { y: waterHeight(WATER_START) };
