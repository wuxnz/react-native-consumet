import { AnimeParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createYenime } from './create-yenime';

export const Yenime = providerClass(AnimeParser, createYenime);
export type Yenime = InstanceType<typeof Yenime>;
