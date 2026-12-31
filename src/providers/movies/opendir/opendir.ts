import { MovieParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createOpenDir } from './create-opendir';

export const OpenDir = providerClass(MovieParser, createOpenDir);
export type OpenDir = InstanceType<typeof OpenDir>;
