import { AnimeParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createJustAnime } from './create-justanime';

export const JustAnime = providerClass(AnimeParser, createJustAnime);
export type JustAnime = InstanceType<typeof JustAnime>;
