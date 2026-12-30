import { AnimeParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createAnimegg } from './create-animegg';

export const Animegg = providerClass(AnimeParser, createAnimegg);
export type Animegg = InstanceType<typeof Animegg>;
