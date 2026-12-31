import { MovieParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createLookMovie } from './create-lookmovie';

export const LookMovie = providerClass(MovieParser, createLookMovie);
export type LookMovie = InstanceType<typeof LookMovie>;
