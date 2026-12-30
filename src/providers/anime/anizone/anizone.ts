import { AnimeParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createAniZone } from './create-anizone';

export const AniZone = providerClass(AnimeParser, createAniZone);
export type AniZone = InstanceType<typeof AniZone>;
