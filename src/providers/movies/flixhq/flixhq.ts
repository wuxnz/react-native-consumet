import { MovieParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createFlixHQ } from './create-flixhq';

export const FlixHQ = providerClass(MovieParser, createFlixHQ);
export type FlixHQ = InstanceType<typeof FlixHQ>;
