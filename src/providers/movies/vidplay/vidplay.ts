import { MovieParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createVidplay } from './create-vidplay';

export const VidPlay = providerClass(MovieParser, createVidplay);
export type VidPlay = InstanceType<typeof VidPlay>;
